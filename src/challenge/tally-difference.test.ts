import { readFileSync } from 'node:fs'
import type { StudentGame } from 'crypto-lab-hidden-bit/experiments'
import { describe, expect, it } from 'vitest'

import { sampleActivatedNoise, type RandomSource } from '../distributed/noise'
import {
  ACTIVATION_DENOMINATOR,
  ACTIVATION_NUMERATOR,
  LAPLACE_SCALE_DENOMINATOR,
  LAPLACE_SCALE_NUMERATOR,
  clampAndQuantizeSalary,
} from '../distributed/parameters'
import { OneReleaseLedger, completeDelivery, releaseCommittedBatch } from '../distributed/release'
import {
  createCorruptFixedZeroReport,
  createDistributedContextBinding,
  createHonestParticipantReport,
  type BuiltParticipantReport,
} from '../distributed/report'
import {
  EXACT_LIMIT,
  INFO_LIMIT,
  NOISY_LIMIT,
  NOISY_PEOPLE,
  PEOPLE,
  POSSIBLE_UNITS,
  createTallyChallenge,
  drawCase,
  evaluateAnswer,
  explainAnswer,
  noisyTotal,
  unitsOf,
  type TallyCase,
  type TallyExercise,
} from './tally-difference'

/** Totals, random bytes and success rates that were worked out without the lab's code. */
const fixture = JSON.parse(
  readFileSync(new URL('../../python/fixtures/tally-difference.json', import.meta.url), 'utf8'),
) as {
  target: string
  people: { name: string; salary_dollars: number; units: number }[]
  salary_steps: { salary_dollars: number; units: number }[]
  exact_total_full: number
  exact_total_without_target: number
  noisy_totals: { replaced: string | null; random_bytes_hex: string; noise: number[]; total: number }[]
  above_the_cap_bytes_hex: string
  noise_of_one_person: Record<'probability_of_0' | 'probability_of_1' | 'probability_of_minus_50' | 'variance', number>
  averaging_attack: { pairs: number; success: number }[]
  full_totals_only: { totals: number; compare_with: number; success: number }
}
const payroll: TallyCase = {
  target: fixture.target,
  people: fixture.people.map(({ name, salary_dollars }) => ({ participantId: name, salaryDollars: BigInt(salary_dollars) })),
}
const EXERCISES: readonly TallyExercise[] = ['exact-totals', 'noisy-totals']

/** Hands out the given bytes, and fails when there are too few. */
function bytes(...hex: string[]): RandomSource & { left: () => number } {
  const queue = [...Buffer.from(hex.join(''), 'hex')]
  return {
    fill(target) {
      if (queue.length < target.length) throw new Error('no random bytes left')
      target.set(queue.splice(0, target.length))
    },
    left: () => queue.length,
  }
}

/** The same random-looking bytes in every test run (xorshift32), so that no test depends on luck. */
function seeded(seed: number): RandomSource {
  let state = seed
  return {
    fill(target) {
      for (let index = 0; index < target.length; index += 1) {
        state ^= state << 13
        state ^= state >>> 17
        state ^= state << 5
        target[index] = state >>> 24
      }
    },
  }
}

type Info = { people: string[]; target: string; possible_units: number[] }
const info = async (game: StudentGame<number>): Promise<Info> => await game.oracles.info([]) as unknown as Info
const noisy = async (game: StudentGame<number>, argument: unknown): Promise<number[]> =>
  await game.oracles.noisy_totals(argument) as unknown as number[]
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)
const answer = async (game: StudentGame<number>, value: number) => game.finish(game.parseResult(value))

/** The worked attack of the second exercise: subtract two averages. */
async function average(game: StudentGame<number>, pairs: number) {
  const { target } = await info(game)
  const estimate = (sum(await noisy(game, pairs)) - sum(await noisy(game, [pairs, target]))) / pairs
  return answer(game, estimate > 25 ? 50 : 0)
}

/**
 * How often such an attack is right, from the lab's noise constants (Fourier sum for the exact distribution).
 * The program averages `totals` totals of each kind, and `draws` is the number of noise values in all of them together.
 * Without replaced totals, every total also contains the eleven other values, each from 0 to 50 and equally likely.
 */
function predictedSuccess(draws: number, totals: number, othersUnknown = false): number {
  const size = othersUnknown ? 1 << 19 : 1 << 16
  const q = Math.exp(-Number(LAPLACE_SCALE_DENOMINATOR) / Number(LAPLACE_SCALE_NUMERATOR))
  const active = Number(ACTIVATION_NUMERATOR) / Number(ACTIVATION_DENOMINATOR)
  const within = (limit: number): number => {
    let total = 0
    for (let step = 0; step < size; step += 1) {
      const one = 1 - active + active * (1 - q) ** 2 / (1 - 2 * q * Math.cos(2 * Math.PI * step / size) + q * q)
      const kernel = step === 0 ? 2 * limit + 1 : Math.sin((2 * limit + 1) * Math.PI * step / size) / Math.sin(Math.PI * step / size)
      const turn = totals * step % size
      const other = !othersUnknown || turn === 0 ? 1 : Math.sin(51 * Math.PI * turn / size) / (51 * Math.sin(Math.PI * turn / size))
      total += one ** draws * other ** 11 * kernel
    }
    return total / size
  }
  // Everything here is symmetric. One of the two values also wins when the estimate is exactly in the middle.
  return 0.5 + (within(25 * totals) + within(25 * totals - 1)) / 4
}

describe('Tally difference Challenge', () => {
  it('pins the limits, the people and the values that info() discloses', async () => {
    expect([INFO_LIMIT, EXACT_LIMIT, NOISY_LIMIT, NOISY_PEOPLE]).toEqual([8, 2, 400, 6])
    expect(PEOPLE).toEqual(fixture.people.map(({ name }) => name))
    expect(POSSIBLE_UNITS['exact-totals']).toEqual(Array.from({ length: 51 }, (_, units) => units))
    expect(POSSIBLE_UNITS['noisy-totals']).toEqual([0, 50])
    for (const exercise of EXERCISES) {
      const game = createTallyChallenge(exercise, { game: payroll })
      expect(await info(game)).toEqual({ people: PEOPLE, target: 'Lane', possible_units: POSSIBLE_UNITS[exercise] })
      expect(Object.keys(game.oracles)).toEqual(['info', exercise === 'exact-totals' ? 'exact_total' : 'noisy_totals'])
    }
  })

  it('gives the exact totals that were worked out by hand', async () => {
    expect(unitsOf(payroll.people)).toEqual(fixture.people.map(({ units }) => BigInt(units)))
    for (const { salary_dollars, units } of fixture.salary_steps) {
      expect(clampAndQuantizeSalary(BigInt(salary_dollars)).units).toBe(BigInt(units))
    }
    for (const nobody of [[], null]) {
      const game = createTallyChallenge('exact-totals', { game: payroll })
      expect(await game.oracles.exact_total(nobody)).toBe(fixture.exact_total_full)
      expect(await game.oracles.exact_total('Lane')).toBe(fixture.exact_total_without_target)
    }
    const other = createTallyChallenge('exact-totals', { game: payroll })
    expect(await other.oracles.exact_total('Avery')).toBe(fixture.exact_total_full - fixture.people[0].units)
  })

  it('gives the noisy totals that were worked out by hand from the random bytes', async () => {
    for (const { replaced, random_bytes_hex, total } of fixture.noisy_totals) {
      const random = bytes(random_bytes_hex)
      const game = createTallyChallenge('noisy-totals', { game: payroll, random })
      expect(await noisy(game, replaced === null ? 1 : [1, replaced])).toEqual([total])
      expect(random.left()).toBe(0)
    }
    const [first, second] = fixture.noisy_totals
    const both = createTallyChallenge('noisy-totals', { game: payroll, random: bytes(first.random_bytes_hex, second.random_bytes_hex) })
    expect(await noisy(both, [2, null])).toEqual([first.total, second.total + 50])

    const stopped = createTallyChallenge('noisy-totals', { game: payroll, random: bytes(fixture.above_the_cap_bytes_hex) })
    await expect(noisy(stopped, 1)).rejects.toThrow(/above the lab’s cap/)
  })

  it('gives the same noisy total as the lab’s full release with shares and proofs', () => {
    const ledger = new OneReleaseLedger()
    const release = (batchId: string, random: RandomSource) => {
      const binding = createDistributedContextBinding(batchId, PEOPLE)
      const built = payroll.people.map((person, index): BuiltParticipantReport => {
        if (index >= NOISY_PEOPLE) return createCorruptFixedZeroReport(binding, person)
        const report = createHonestParticipantReport(binding, person, random)
        if (report.status !== 'built') throw new Error('unexpected cap')
        return report.value
      })
      return releaseCommittedBatch({
        batchId,
        cohort: built.map(({ submission, teachingTrace }) => ({ participantId: submission.participantId, integrity: teachingTrace.integrity })),
        submissions: built.map(({ submission }) => completeDelivery(submission)),
        aggregatorTrust: 'non-colluding',
      }, ledger)
    }
    const [{ random_bytes_hex, total }] = fixture.noisy_totals
    expect(release('batch-1', bytes(random_bytes_hex))).toMatchObject({ collector: { noisyQuantizedUnits: BigInt(total) } })
    expect(noisyTotal(unitsOf(payroll.people), bytes(random_bytes_hex))).toBe(total)
    // The ledger knows batch names, not people: the same twelve people pass again under a new name.
    expect(release('batch-1', bytes(random_bytes_hex))).toMatchObject({ status: 'aborted', reason: 'already-attempted' })
    expect(release('batch-2', bytes(random_bytes_hex))).toMatchObject({ status: 'released' })
  })

  it('is won by subtracting two exact totals and lost without the subtraction', async () => {
    for (let trial = 0; trial < 3; trial += 1) {
      const game = createTallyChallenge('exact-totals')
      const { target } = await info(game)
      const [full, replaced] = [await game.oracles.exact_total([]), await game.oracles.exact_total(target)] as number[]
      expect(await answer(game, full - replaced)).toMatchObject({ won: true, title: 'Right value' })

      const control = createTallyChallenge('exact-totals')
      expect(await answer(control, await control.oracles.exact_total((await info(control)).target) as number)).toMatchObject({ won: false })
    }
  })

  it('predicts how often averaging noisy totals works, and measures the same', async () => {
    // One person's noise, from the constants of the lab's sampler.
    const q = Math.exp(-1 / 50)
    const active = 0.9 * (1 - q) / (1 + q)
    expect(0.1 + active).toBeCloseTo(fixture.noise_of_one_person.probability_of_0, 11)
    expect(active * q).toBeCloseTo(fixture.noise_of_one_person.probability_of_1, 11)
    expect(active * q ** 50).toBeCloseTo(fixture.noise_of_one_person.probability_of_minus_50, 11)
    const random = seeded(2026)
    const squares = Array.from({ length: 20_000 }, () => {
      const draw = sampleActivatedNoise(random)
      return draw.status === 'sampled' ? Number(draw.value) ** 2 : Number.NaN
    })
    // The variance of one draw is 4,499.85. An estimate from 20,000 draws has a standard error of about 1.7%.
    expect(Math.abs(sum(squares) / squares.length / fixture.noise_of_one_person.variance - 1)).toBeLessThan(0.08)

    for (const { pairs, success } of fixture.averaging_attack) expect(predictedSuccess(2 * NOISY_PEOPLE * pairs, pairs)).toBeCloseTo(success, 7)
    expect(fixture.averaging_attack.at(-1)).toMatchObject({ pairs: NOISY_LIMIT / 2 })

    let single = 0
    for (let trial = 0; trial < 1_000; trial += 1) single += Number((await average(createTallyChallenge('noisy-totals', { random }), 1)).won)
    let many = 0
    for (let trial = 0; trial < 12; trial += 1) many += Number((await average(createTallyChallenge('noisy-totals', { random }), 200)).won)
    // Expected: 545 of 1,000 (standard deviation 16) and 11.2 of 12.
    expect(Math.abs(single - 545)).toBeLessThan(64)
    expect(many).toBeGreaterThanOrEqual(9)
  }, 30_000)

  it('is won less often by a program that asks only for full totals', async () => {
    // Such a program guesses 50 when the average is above 300: the eleven other values add up to 275 on average.
    const { totals, compare_with, success } = fixture.full_totals_only
    expect([totals, compare_with]).toEqual([NOISY_LIMIT, 11 * 25 + 25])
    expect(predictedSuccess(NOISY_PEOPLE * totals, totals, true)).toBeCloseTo(success, 7)
    const random = seeded(2027)
    let won = 0
    for (let trial = 0; trial < 100; trial += 1) {
      const game = createTallyChallenge('noisy-totals', { random })
      won += Number((await answer(game, sum(await noisy(game, totals)) / totals > compare_with ? 50 : 0)).won)
    }
    // Expected: 69 of 100 (standard deviation 4.6). The bytes are fixed, so this never depends on luck.
    expect(Math.abs(won - 69)).toBeLessThan(14)
  }, 30_000)

  it('invents new salaries, a new target and new noise', async () => {
    for (const exercise of EXERCISES) {
      const games = Array.from({ length: 200 }, () => drawCase(exercise))
      // Two hundred draws miss one of the twelve names in fewer than 1 of a million runs.
      expect(new Set(games.map(({ target }) => target)).size).toBe(PEOPLE.length)
      expect(new Set(games.map(({ people }) => people.map(({ salaryDollars }) => salaryDollars).join())).size).toBe(200)
      const targets = games.map((game) => evaluateAnswer(0, game, exercise).units)
      expect(targets.every((units) => POSSIBLE_UNITS[exercise].includes(units))).toBe(true)
      if (exercise === 'noisy-totals') expect(new Set(targets)).toEqual(new Set([0, 50]))
      // 2,400 values from 0 to 50 units: each of the 51 values appears.
      expect(new Set(games.flatMap(({ people }) => unitsOf(people))).size).toBe(51)
    }
    expect(drawCase('exact-totals', bytes('05', '03e417'.repeat(12))).people[0].salaryDollars).toBe(254_999n)

    const game = createTallyChallenge('noisy-totals', { game: payroll })
    expect(new Set(await noisy(game, 50)).size).toBeGreaterThan(10)
  })

  it('accepts only the value of the target, and explains every other answer', () => {
    const explain = (value: number, exercise: TallyExercise): string => {
      const { title, detail } = explainAnswer(evaluateAnswer(value, payroll, exercise), 'Lane', exercise)
      return `${title}: ${detail}`
    }
    for (const exercise of EXERCISES) {
      expect(evaluateAnswer(50, payroll, exercise)).toEqual({ units: 50, answer: 50, possible: true, won: true })
      expect(evaluateAnswer(0, payroll, exercise)).toEqual({ units: 50, answer: 0, possible: true, won: false })
      expect(evaluateAnswer(250_000, payroll, exercise)).toEqual({ units: 50, answer: 250_000, possible: false, won: false })
      expect(explain(50, exercise)).toBe('Right value: Lane’s value is 50 units ($250,000), and you returned 50.')
      expect(explain(0, exercise)).toBe('Wrong value: Lane’s value is 50 units, and you returned 0.')
    }
    // A close answer is not enough.
    expect(evaluateAnswer(49, payroll, 'exact-totals')).toMatchObject({ possible: true, won: false })
    expect(evaluateAnswer(49, payroll, 'noisy-totals').possible).toBe(false)
    // Avery has another value than Lane, so the name of the target matters.
    expect(evaluateAnswer(16, { ...payroll, target: 'Avery' }, 'exact-totals').won).toBe(true)
    expect(explain(248, 'exact-totals')).toBe('Not a possible value: Lane’s value is a whole number from 0 to 50, in units of $5,000. You returned 248.')
    expect(explain(-3, 'noisy-totals')).toBe('Not a possible value: Lane’s value is 0 or 50, in units of $5,000. You returned -3.')
  })

  it('stops the game on a wrong answer type, a wrong argument or too many totals', async () => {
    const game = createTallyChallenge('exact-totals', { game: payroll })
    expect(game.parseResult(23)).toBe(23)
    expect(() => game.parseResult(22.8)).toThrow(/one whole number.*round\(/)
    expect(() => game.parseResult(2 ** 53)).toThrow(/one whole number/)
    for (const wrong of ['23', true, null, [23], new Uint8Array([23]), { value: 23 }]) {
      expect(() => game.parseResult(wrong)).toThrow(/one whole number \(int\): the target’s value in units, for example 23\.$/)
    }

    // In the second exercise the help names the two possible values. Rounding an estimate would not give one of them.
    const second = createTallyChallenge('noisy-totals', { game: payroll })
    for (const wrong of [48.6, '50', false]) {
      expect(() => second.parseResult(wrong)).toThrow(/one whole number \(int\): the target’s value in units, 0 or 50\.$/)
    }

    const fails = async (exercise: TallyExercise, method: string, argument: unknown, says: RegExp): Promise<void> => {
      const fresh = createTallyChallenge(exercise, { game: payroll })
      await expect(fresh.oracles[method](argument)).rejects.toThrow(says)
      await expect(fresh.oracles.info([])).rejects.toThrow(/ended/)
    }
    await fails('exact-totals', 'info', 'Lane', /nothing between the parentheses/)
    for (const name of ['lane', '', 11, ['Lane'], [[]], new Uint8Array()]) await fails('exact-totals', 'exact_total', name, /one of the names/)
    await fails('noisy-totals', 'noisy_totals', [1, 'Nobody'], /one of the names/)
    await fails('noisy-totals', 'noisy_totals', [1, 'Lane', 'Kai'], /at most one name/)
    for (const count of [0, 401, 1.5, '5', true, null, [], [null, 'Lane'], new Uint8Array([5])]) {
      await fails('noisy-totals', 'noisy_totals', count, /whole number from 1 to 400/)
    }

    const exact = createTallyChallenge('exact-totals', { game: payroll })
    for (let call = 0; call < 2; call += 1) await exact.oracles.exact_total([])
    await expect(exact.oracles.exact_total([])).rejects.toThrow(/allows 2 oracle calls/)
    const many = createTallyChallenge('noisy-totals', { game: payroll })
    expect(await noisy(many, 399)).toHaveLength(399)
    expect(await noisy(many, [1])).toHaveLength(1)
    await expect(noisy(many, 1)).rejects.toThrow(/allows 400 queries in total/)
    const asking = createTallyChallenge('exact-totals', { game: payroll })
    for (let call = 0; call < 8; call += 1) await info(asking)
    await expect(info(asking)).rejects.toThrow(/at most 8 calls/)
  })

  it('records the target’s value and the answer after the game', async () => {
    const game = createTallyChallenge('noisy-totals', { game: payroll })
    expect((await answer(game, 7)).record).toEqual({
      exercise: 'noisy-totals', target: 'Lane', target_units: 50, returned_units: 7, possible_value: false,
    })
    const right = createTallyChallenge('exact-totals', { game: payroll })
    expect((await answer(right, 50)).record).toEqual({
      exercise: 'exact-totals', target: 'Lane', target_units: 50, returned_units: 50, possible_value: true,
    })
  })
})
