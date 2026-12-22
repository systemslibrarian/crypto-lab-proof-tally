/**
 * Challenge game: find one person's value from totals alone.
 *
 * Every game invents twelve new salaries and names one person, the target. The student asks for
 * totals over all twelve people, and for the same totals with one person's slot replaced by zero.
 * In the first exercise the totals are exact and come from the lab's real Prio3Sum run. In the
 * second one they carry the lab's own client noise. The noisy totals leave out the shares and the
 * proofs, which do not change a total; the tests compare them with the lab's full release.
 */

import {
  createBudgetedGame,
  type KitJudgement,
  type KitMethod,
  type StudentGame,
  type WireValue,
} from 'crypto-lab-hidden-bit/experiments'

import { runExactReplacementDisclosure } from '../distributed/exact'
import { sampleActivatedNoise, uniformBelow, webCryptoRandomSource, type RandomSource } from '../distributed/noise'
import {
  ADVERTISED_MINIMUM_HONEST_PARTICIPANTS,
  MAX_QUANTIZED_UNITS,
  QUANTIZATION_STEP_DOLLARS,
  SALARY_CEILING_DOLLARS,
  clampAndQuantizeSalary,
  decodeShiftedAggregate,
} from '../distributed/parameters'
import { shiftedContribution, type ParticipantSalary } from '../distributed/report'

export type TallyExercise = 'exact-totals' | 'noisy-totals'

/** The names of the lab's payroll. Only the names are reused: every game invents new salaries. */
export const PEOPLE: readonly string[] = [
  'Avery', 'Blair', 'Cameron', 'Devon', 'Ellis', 'Frankie',
  'Gray', 'Harper', 'Indigo', 'Jordan', 'Kai', 'Lane',
]
/** `oracle.info()` is free and always returns the same values within one game. */
export const INFO_LIMIT = 8
export const EXACT_LIMIT = 2
export const NOISY_LIMIT = 400
/** The first six people add noise: the smallest number that the lab's release policy accepts. */
export const NOISY_PEOPLE = ADVERTISED_MINIMUM_HONEST_PARTICIPANTS
/** One step above the ceiling, so that each of the 51 values is equally likely. */
const SALARY_CHOICES = SALARY_CEILING_DOLLARS + QUANTIZATION_STEP_DOLLARS
const LARGEST_UNITS = Number(MAX_QUANTIZED_UNITS)

/** The values that the target can have, in units of $5,000. */
export const POSSIBLE_UNITS: Readonly<Record<TallyExercise, readonly number[]>> = {
  'exact-totals': Array.from({ length: LARGEST_UNITS + 1 }, (_, units) => units),
  'noisy-totals': [0, LARGEST_UNITS],
}

/** What the service knows in one game. The student's program sees the names and never a salary. */
export interface TallyCase {
  readonly people: readonly ParticipantSalary[]
  readonly target: string
}

export interface TallyEvaluation {
  readonly units: number
  readonly answer: number
  /** The answer is one of the values that the target can have. */
  readonly possible: boolean
  /** The answer is the target's value. */
  readonly won: boolean
}

/** Twelve new salaries and a new target. */
export function drawCase(exercise: TallyExercise, random: RandomSource = webCryptoRandomSource): TallyCase {
  const target = PEOPLE[Number(uniformBelow(BigInt(PEOPLE.length), random))]
  const people = PEOPLE.map((participantId) => {
    // Under noise, only the largest change that one person can make is within reach.
    const salaryDollars = exercise === 'noisy-totals' && participantId === target
      ? uniformBelow(2n, random) * SALARY_CEILING_DOLLARS
      : uniformBelow(SALARY_CHOICES, random)
    return { participantId, salaryDollars }
  })
  return { people, target }
}

/** Each person's value in units. A replaced slot stays in the total, with the value zero. */
export function unitsOf(people: readonly ParticipantSalary[], replaced?: string): bigint[] {
  return people.map(({ participantId, salaryDollars }) =>
    participantId === replaced ? 0n : clampAndQuantizeSalary(salaryDollars).units)
}

/** One noisy total, as the collector of the lab's distributed release sees it. */
export function noisyTotal(units: readonly bigint[], random: RandomSource): number {
  let shiftedTotal = 0n
  units.forEach((value, index) => {
    let noise = 0n
    if (index < NOISY_PEOPLE) {
      const draw = sampleActivatedNoise(random)
      if (draw.status === 'aborted') throw new Error('One person’s noise was above the lab’s cap, so this release was stopped. Run your program again.')
      noise = draw.value
    }
    shiftedTotal += shiftedContribution(value, noise)
  })
  return Number(decodeShiftedAggregate(shiftedTotal, units.length))
}

export function evaluateAnswer(answer: number, game: TallyCase, exercise: TallyExercise): TallyEvaluation {
  const { salaryDollars } = game.people.find(({ participantId }) => participantId === game.target)!
  const units = Number(clampAndQuantizeSalary(salaryDollars).units)
  return { units, answer, possible: POSSIBLE_UNITS[exercise].includes(answer), won: answer === units }
}

/** Say what happened in plain words. */
export function explainAnswer(
  { units, answer, possible, won }: TallyEvaluation,
  target: string,
  exercise: TallyExercise,
): { readonly title: string; readonly detail: string } {
  if (won) {
    const dollars = (BigInt(units) * QUANTIZATION_STEP_DOLLARS).toLocaleString('en-US')
    return { title: 'Right value', detail: `${target}’s value is ${units} units ($${dollars}), and you returned ${answer}.` }
  }
  if (!possible) {
    const allowed = exercise === 'exact-totals' ? `a whole number from 0 to ${LARGEST_UNITS}` : `0 or ${LARGEST_UNITS}`
    return { title: 'Not a possible value', detail: `${target}’s value is ${allowed}, in units of $${QUANTIZATION_STEP_DOLLARS.toLocaleString('en-US')}. You returned ${answer}.` }
  }
  return { title: 'Wrong value', detail: `${target}’s value is ${units} units, and you returned ${answer}.` }
}

function readAnswer(raw: unknown, exercise: TallyExercise): number {
  if (typeof raw === 'number' && Number.isSafeInteger(raw)) return raw
  // Rounding helps only where every whole number from 0 to 50 is possible.
  const values = exercise === 'noisy-totals' ? `0 or ${LARGEST_UNITS}.`
    : typeof raw === 'number' ? 'for example 23. Use round(...) to turn 22.8 into 23.' : 'for example 23.'
  throw new Error(`recover(oracle) must return one whole number (int): the target’s value in units, ${values}`)
}

const isEmpty = (raw: unknown): boolean => raw === null || raw === undefined || (Array.isArray(raw) && raw.length === 0)

/** No name, None and nothing between the parentheses all mean: replace nobody. */
function readName(raw: unknown): string | undefined {
  if (isEmpty(raw)) return undefined
  if (typeof raw === 'string' && PEOPLE.includes(raw)) return raw
  throw new Error('The person to replace must be one of the names in oracle.info()["people"], written as text.')
}

function readNoisyRequest(raw: unknown): { readonly count: number; readonly replaced: string | undefined } {
  const [count, name, ...more]: unknown[] = Array.isArray(raw) ? raw : [raw]
  if (more.length > 0) throw new Error('oracle.noisy_totals(count, name) takes a count and at most one name.')
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > NOISY_LIMIT) {
    throw new Error(`The count in oracle.noisy_totals(count, name) must be a whole number from 1 to ${NOISY_LIMIT}.`)
  }
  return { count, replaced: readName(name) }
}

export interface TallyOptions {
  /** Fixed salaries and target for tests. Real games always draw new ones. */
  readonly game?: TallyCase
  /** Fixed random bytes for tests. Real games use Web Crypto. */
  readonly random?: RandomSource
}

/** One fresh game for the browser Challenge. */
export function createTallyChallenge(exercise: TallyExercise, options: TallyOptions = {}): StudentGame<number> {
  const random = options.random ?? webCryptoRandomSource
  const game = options.game ?? drawCase(exercise, random)
  const { people, target } = game

  const info: KitMethod = {
    counted: false,
    run(argument: unknown): WireValue {
      if (!isEmpty(argument)) throw new Error('Call oracle.info() with nothing between the parentheses.')
      return { people: [...PEOPLE], target, possible_units: [...POSSIBLE_UNITS[exercise]] }
    },
  }
  const exactTotal: KitMethod = {
    counted: true,
    run(argument: unknown): WireValue {
      const replaced = readName(argument)
      const totals = runExactReplacementDisclosure(people, replaced ?? target)
      return Number(replaced === undefined ? totals.fullAggregateUnits : totals.replacementAggregateUnits)
    },
  }
  const noisyTotals: KitMethod = {
    counted: true,
    cost: (argument: unknown) => readNoisyRequest(argument).count,
    run(argument: unknown): WireValue {
      const { count, replaced } = readNoisyRequest(argument)
      const units = unitsOf(people, replaced)
      return Array.from({ length: count }, () => noisyTotal(units, random))
    },
  }

  const exact = exercise === 'exact-totals'
  return createBudgetedGame<number>({
    budget: exact ? EXACT_LIMIT : NOISY_LIMIT,
    publicLimit: INFO_LIMIT,
    methods: exact ? { info, exact_total: exactTotal } : { info, noisy_totals: noisyTotals },
    parseResult: (raw: unknown) => readAnswer(raw, exercise),
    judge(answer: number): KitJudgement {
      const result = evaluateAnswer(answer, game, exercise)
      return {
        won: result.won,
        ...explainAnswer(result, target, exercise),
        record: { exercise, target, target_units: result.units, returned_units: answer, possible_value: result.possible },
      }
    },
  })
}
