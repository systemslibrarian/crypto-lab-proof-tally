/**
 * One deliberate mistake per entry, in the code that decides who wins the Challenge.
 * check-challenge-mutations.mjs applies them one at a time and requires the named test to fail.
 */
export const sourceFile = 'src/challenge/tally-difference.ts';
export const testFile = 'src/challenge/tally-difference.test.ts';

const contract = 'pins the limits, the people and the values that info() discloses';
const exact = 'gives the exact totals that were worked out by hand';
const noisy = 'gives the noisy totals that were worked out by hand from the random bytes';
const release = 'gives the same noisy total as the lab’s full release with shares and proofs';
const attack = 'is won by subtracting two exact totals and lost without the subtraction';
const rate = 'predicts how often averaging noisy totals works, and measures the same';
const fresh = 'invents new salaries, a new target and new noise';
const answers = 'accepts only the value of the target, and explains every other answer';
const errors = 'stops the game on a wrong answer type, a wrong argument or too many totals';
const record = 'records the target’s value and the answer after the game';

export const mutations = [
  // The win condition.
  { name: 'every possible value wins', owner: answers,
    before: 'won: answer === units }',
    after: 'won: POSSIBLE_UNITS[exercise].includes(answer) }' },
  { name: 'a close answer wins', owner: answers,
    before: 'won: answer === units }',
    after: 'won: Math.abs(answer - units) <= 1 }' },
  { name: 'the answer is compared with another person', owner: answers,
    before: 'participantId === game.target)!',
    after: 'participantId === PEOPLE[11])!' },
  { name: 'the answer is compared with a salary above the limit', owner: answers,
    before: 'const units = Number(clampAndQuantizeSalary(salaryDollars).units)',
    after: 'const units = Number(salaryDollars / QUANTIZATION_STEP_DOLLARS)' },
  { name: 'an impossible value is not named', owner: answers,
    before: 'possible: POSSIBLE_UNITS[exercise].includes(answer), won',
    after: 'possible: true, won' },

  { name: 'the explanation of a wrong value repeats the answer', owner: answers,
    before: "title: 'Wrong value', detail: `${target}’s value is ${units} units,",
    after: "title: 'Wrong value', detail: `${target}’s value is ${answer} units," },

  // The totals.
  { name: 'exact_total ignores the name', owner: attack,
    before: 'Number(replaced === undefined ? totals.fullAggregateUnits : totals.replacementAggregateUnits)',
    after: 'Number(totals.fullAggregateUnits)' },
  { name: 'exact_total always replaces the target', owner: exact,
    before: 'runExactReplacementDisclosure(people, replaced ?? target)',
    after: 'runExactReplacementDisclosure(people, target)' },
  { name: 'noisy_totals ignores the name', owner: noisy,
    before: 'const units = unitsOf(people, replaced)',
    after: 'const units = unitsOf(people)' },
  { name: 'a replaced value counts as one unit', owner: noisy,
    before: '? 0n : clampAndQuantizeSalary(salaryDollars).units)',
    after: '? 1n : clampAndQuantizeSalary(salaryDollars).units)' },
  { name: 'a salary above the limit counts in full in a noisy total', owner: exact,
    before: '? 0n : clampAndQuantizeSalary(salaryDollars).units)',
    after: '? 0n : salaryDollars / QUANTIZATION_STEP_DOLLARS)' },
  { name: 'a noisy total has no noise', owner: noisy,
    before: '      noise = draw.value',
    after: '      noise = 0n' },
  { name: 'noise has the wrong size', owner: rate,
    before: '      noise = draw.value',
    after: '      noise = draw.value * 4n' },
  { name: 'seven people add noise', owner: noisy,
    before: 'if (index < NOISY_PEOPLE) {',
    after: 'if (index <= NOISY_PEOPLE) {' },
  { name: 'noise above the cap is released', owner: noisy,
    before: "if (draw.status === 'aborted') throw",
    after: "if (draw.status === 'aborted') return 0; if (false) throw" },
  { name: 'a noisy total leaves out the shift of the lab', owner: release,
    before: 'shiftedTotal += shiftedContribution(value, noise)',
    after: 'shiftedTotal += value + noise' },

  // What is new in every game.
  { name: 'every game has the same target', owner: fresh,
    before: 'const target = PEOPLE[Number(uniformBelow(BigInt(PEOPLE.length), random))]',
    after: 'const target = PEOPLE[0]' },
  { name: 'every game has the same salaries', owner: fresh,
    before: ': uniformBelow(SALARY_CHOICES, random)',
    after: ': 84_200n' },
  { name: 'the highest value is almost never drawn', owner: fresh,
    before: 'const SALARY_CHOICES = SALARY_CEILING_DOLLARS + QUANTIZATION_STEP_DOLLARS',
    after: 'const SALARY_CHOICES = SALARY_CEILING_DOLLARS + 1n' },
  { name: 'the noisy target always has the highest salary', owner: fresh,
    before: 'uniformBelow(2n, random) * SALARY_CEILING_DOLLARS',
    after: 'SALARY_CEILING_DOLLARS' },
  { name: 'the noisy target can have any salary', owner: fresh,
    before: "exercise === 'noisy-totals' && participantId === target",
    after: 'participantId === undefined' },
  { name: 'every noisy total has the same noise', owner: fresh,
    before: 'return Array.from({ length: count }, () => noisyTotal(units, random))',
    after: 'return new Array<number>(count).fill(noisyTotal(units, random))' },

  // What info() discloses, and which methods an exercise has.
  { name: 'info gives away a salary', owner: contract,
    before: 'return { people: [...PEOPLE], target,',
    after: 'return { people: [...PEOPLE], salary: Number(people[0].salaryDollars), target,' },
  { name: 'info withholds the target', owner: contract,
    before: 'return { people: [...PEOPLE], target,',
    after: "return { people: [...PEOPLE], target: ''," },
  { name: 'info leaves out a person', owner: contract,
    before: 'return { people: [...PEOPLE], target,',
    after: 'return { people: PEOPLE.slice(1), target,' },
  { name: 'the highest value is missing from the list', owner: contract,
    before: '{ length: LARGEST_UNITS + 1 }',
    after: '{ length: LARGEST_UNITS }' },
  { name: 'the noisy exercise lists a third value', owner: contract,
    before: "'noisy-totals': [0, LARGEST_UNITS],",
    after: "'noisy-totals': [0, 25, LARGEST_UNITS]," },
  { name: 'the noisy exercise also offers exact totals', owner: contract,
    before: ': { info, noisy_totals: noisyTotals }',
    after: ': { info, noisy_totals: noisyTotals, exact_total: exactTotal }' },

  // The limits.
  { name: 'more free calls than the page says', owner: contract,
    before: 'export const INFO_LIMIT = 8',
    after: 'export const INFO_LIMIT = 9' },
  { name: 'three exact totals', owner: contract,
    before: 'export const EXACT_LIMIT = 2',
    after: 'export const EXACT_LIMIT = 3' },
  { name: 'more noisy totals than the page says', owner: contract,
    before: 'export const NOISY_LIMIT = 400',
    after: 'export const NOISY_LIMIT = 800' },
  { name: 'five people add noise', owner: contract,
    before: 'export const NOISY_PEOPLE = ADVERTISED_MINIMUM_HONEST_PARTICIPANTS',
    after: 'export const NOISY_PEOPLE = 5' },
  { name: 'the limit of free calls is not enforced', owner: errors,
    before: 'publicLimit: INFO_LIMIT,',
    after: 'publicLimit: 256,' },
  { name: 'exact totals use the limit of the noisy ones', owner: errors,
    before: 'budget: exact ? EXACT_LIMIT : NOISY_LIMIT,',
    after: 'budget: NOISY_LIMIT,' },
  { name: 'a long list of noisy totals counts as one', owner: errors,
    before: 'cost: (argument: unknown) => readNoisyRequest(argument).count,',
    after: 'cost: () => 1,' },

  // What a program may send and return.
  { name: 'an answer may have a fraction', owner: errors,
    before: 'Number.isSafeInteger(raw)) return raw',
    after: 'Number.isFinite(raw)) return raw' },
  { name: 'an answer may be too large to be exact', owner: errors,
    before: 'Number.isSafeInteger(raw)) return raw',
    after: 'Number.isInteger(raw)) return raw' },
  { name: 'an answer may be True', owner: errors,
    before: "if (typeof raw === 'number' && Number.isSafeInteger(raw)) return raw",
    after: 'if (Number.isSafeInteger(Number(raw))) return Number(raw)' },
  { name: 'the help for the second exercise suggests rounding', owner: errors,
    before: "const values = exercise === 'noisy-totals' ?",
    after: "const values = exercise === undefined ?" },
  { name: 'an unknown name replaces nobody', owner: errors,
    before: "typeof raw === 'string' && PEOPLE.includes(raw)",
    after: "typeof raw === 'string'" },
  { name: 'a count of zero is allowed', owner: errors,
    before: 'count < 1 ||',
    after: 'count < 0 ||' },
  { name: 'a count above the limit is allowed', owner: errors,
    before: ' || count > NOISY_LIMIT',
    after: '' },
  { name: 'a count may have a fraction', owner: errors,
    before: '!Number.isInteger(count) || ',
    after: '' },
  { name: 'a third value is ignored', owner: errors,
    before: 'if (more.length > 0) throw',
    after: 'if (more.length > 99) throw' },
  { name: 'info accepts a value', owner: errors,
    before: 'if (!isEmpty(argument)) throw',
    after: 'if (argument === 0) throw' },

  // The table shown after the game.
  { name: 'the table shows the wrong value', owner: record,
    before: 'target_units: result.units,',
    after: 'target_units: result.answer,' },
];
