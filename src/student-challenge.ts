import 'crypto-lab-hidden-bit/experiments/style.css'
import {
  mountStudentWorkspace,
  type StudentExercise,
  type StudentWorkspace,
} from 'crypto-lab-hidden-bit/experiments'

import exactSolution from '../python/solutions/exact_totals.py?raw'
import noisySolution from '../python/solutions/noisy_totals.py?raw'
import exactStarter from '../python/starters/exact_totals.py?raw'
import noisyStarter from '../python/starters/noisy_totals.py?raw'
import { EXACT_LIMIT, INFO_LIMIT, NOISY_LIMIT, NOISY_PEOPLE, createTallyChallenge } from './challenge/tally-difference'

/** The shared panel can also run JavaScript. This lab offers Python only, so this is never shown. */
const UNUSED_JAVASCRIPT = 'async function attack() { return 0; }'

const SUCCESS = 'Success is the share of fresh games you won. The result is about the invented people and the totals of this lab. It says nothing about a real service.'
const RETURN = 'Return one whole number: the target’s value in units of $5,000. For example, return 23 for a salary from $115,000 to $119,999.'

const VDAF_LEAK = {
  href: 'https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-vdaf-22#section-9',
  label: 'VDAF draft 22, section 9: the total itself can still leak a lot about one measurement',
}

const EXACT_API =
  'def recover(oracle) -> int. oracle.info()["target"] is the name of the target. oracle.exact_total() returns the full total: the exact total of all twelve values. oracle.exact_total("Avery") returns a replaced total: the same total with Avery’s value replaced by zero. Both are whole numbers of units.'

export const exactTotals: StudentExercise<number> = {
  id: 'proof-tally-exact-totals',
  label: 'Exact totals',
  description:
    'A service gives out exact totals of twelve salaries. It never shows the salary of one person. Find the value of one person anyway.',
  inputHint: RETURN,
  apiHint: EXACT_API,
  metric: { kind: 'recovery', explanation: SUCCESS },
  card: {
    construction:
      'This is the exact release from the Distributed DP tab. A salary above $250,000 counts as $250,000. Then every salary is rounded down to steps of $5,000, so a value is a whole number from 0 to 50 units. Each total comes from twelve real Prio3Sum reports. The two aggregators see only shares, and every proof is checked.',
    game:
      'Each game invents twelve new salaries and names one person, the target. You may ask for the full total, which is the total of all twelve people. You may also ask for a replaced total. This is the same total with one person’s value replaced by zero, and you choose the person. You win when you return the target’s value.',
    budget: `You may call oracle.exact_total() up to ${EXACT_LIMIT} times in each game. oracle.info() is free, up to ${INFO_LIMIT} times. You return one answer per game.`,
    predict:
      'Before you run anything: every value from 0 to 50 is equally likely. How often does a program win that always answers 25?',
    links: [VDAF_LEAK],
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter: exactStarter, apiHint: EXACT_API },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: exactSolution,
    title: 'Subtract two exact totals',
    prediction: 'Every fresh game is won: 100% success. A guess wins only 1 of 51 games, about 2%.',
    explanation:
      'The full total and the replaced total contain the same eleven other values. The subtraction removes them, and only the target’s value is left. Prio3 did its work: no aggregator saw a salary, and every report had a correct proof. But Prio3 protects the reports and not the total, because the total is what the service wants to publish. A stronger proof cannot help here. The total itself has to change. This is what the noise in the second exercise is for.',
  },
  createGame: () => createTallyChallenge('exact-totals'),
}

const NOISY_API =
  'def recover(oracle) -> int. oracle.info()["possible_units"] is [0, 50]. oracle.noisy_totals(5) returns a list of five full totals, each with new noise. oracle.noisy_totals(5, "Avery") returns five replaced totals, in which Avery’s value is zero, each with new noise. A noisy total is a whole number of units and can be below zero.'

export const noisyTotals: StudentExercise<number> = {
  id: 'proof-tally-noisy-totals',
  label: 'Noisy totals',
  description:
    'Now some of the people add random noise to their own value before the service adds all values. The service answers many times, with new noise each time. Find out whether the target’s value is 0 or 50 units.',
  inputHint: 'Return one whole number, 0 or 50: the target’s value in units of $5,000.',
  apiHint: NOISY_API,
  metric: { kind: 'recovery', explanation: SUCCESS },
  card: {
    construction:
      `This is the noise from the Distributed DP tab. In this game, ${NOISY_PEOPLE} of the twelve people are honest, the smallest number that the lab accepts. Each of them adds a random number, the noise, to their own value. The other six add nothing. With probability 9/10 the noise comes from the lab’s discrete Laplace distribution with scale 50: whole numbers around zero, where a large number is rare. Otherwise the noise is 0. It is above zero as often as below zero. The game leaves out the shares and the proofs, because they do not change a total.`,
    game:
      'Each game invents twelve new salaries and names one person, the target. The target’s salary is $0 or $250,000, with equal chances. This is the largest difference that one person can make. You win when you return the target’s value, 0 or 50.',
    budget: `You may ask for ${NOISY_LIMIT} noisy totals in each game. You choose how many of them are full totals (all twelve people) and how many are replaced totals (one person’s value is replaced by zero). oracle.info() is free, up to ${INFO_LIMIT} times. You return one answer per game.`,
    predict:
      'The noise in one total has a standard deviation (its typical size) of about 164 units. The target changes a total by at most 50 units. Before you run anything, predict how often the subtraction from the first exercise is right here, with only one full total and one replaced total.',
    notes: [
      'A guess wins half of the games here, and a good program loses a few. Set the number of games to 100 when you compare your program with a prediction.',
    ],
    links: [
      VDAF_LEAK,
      {
        href: 'https://doi.org/10.1007/11681878_14',
        label: 'Dwork, McSherry, Nissim and Smith (2006): noise that fits the largest change one person can make',
      },
    ],
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter: noisyStarter, apiHint: NOISY_API },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: noisySolution,
    title: 'Subtract two averages',
    prediction:
      'About 94 of 100 fresh games are won (exact value: 93.6%). With only one total of each kind, the same subtraction wins 54.5%, and a guess wins 50%. Your own result changes a little from run to run.',
    explanation:
      'The difference of one full total and one replaced total has noise of about 232 units. This hides 50 units well, so one pair of totals is little better than a guess. But every total has new noise. The noise in an average of n totals is √n times smaller. With 200 totals of each kind, about 16 units of noise are left. The target moves the estimate by 50 units, so comparing it with 25 is right in 93.6% of the games.\n\nThe full totals alone are not enough. They are higher when the target has 50 units, but the other eleven values are unknown and new in every game. A program that only asks whether the average of 400 full totals is above 300, the middle between a typical total with 0 and a typical total with 50, wins 69% of the games. The replaced totals remove the eleven other values.\n\nThe lab’s setting ε = 1 is a promise about one release: with one noisy total of all twelve people, no program can be right in more than about 73 of 100 games. Every further release about the same people weakens this promise. That is why the lab releases a batch only once. Its list remembers the name of a batch and not the people in it. A real service must also count every release about the same people.',
  },
  createGame: () => createTallyChallenge('noisy-totals'),
}

const QUICK_REFERENCE =
  'In this lab, <code>recover(oracle)</code> returns one whole number, for example <code>return 23</code> in the first exercise and <code>return 50</code> in the second. For a list of totals, <code>sum(totals)</code> adds them and <code>len(totals)</code> counts them.'

export function mountTallyChallenge(panel: HTMLElement): StudentWorkspace {
  panel.classList.add('student-workspace')
  return mountStudentWorkspace(panel, {
    exercises: [exactTotals, noisyTotals],
    kind: 'Recover',
    level: 'Advanced',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Find the value of one person from totals alone.',
    intro:
      'In the Distributed DP tab, the page subtracts two exact totals for you. Now you write this attack yourself in Python and measure how often it works. In the first exercise the totals are exact. In the second one every total carries noise, but you may ask many times. The attack uses only the totals that the service gives out. It never breaks a share or a proof.',
    rules:
      'Every game makes new salaries and picks a new target. The answer must be exactly the target’s value. A close answer does not count. Asking for too many totals, an exception, a wrong return type or a timeout stops the run as an error. An error is never counted as a win.',
    runtimeHint:
      'Every game starts your program again from the beginning, with new salaries. Your Python runs inside this page, in a separate worker. A program that needs more than 4 seconds for one game is stopped, and the next run starts clean.',
    traceHint:
      'This shows the target’s value and your answer after the last game. Your program never sees the salaries.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Work out how often a guess wins the first exercise. Then write the attack and compare.',
        'Explain why Prio3’s shares and proofs did not stop the first attack.',
        'Write a program for the second exercise that uses one full total and one replaced total. Run 100 games and write down the result.',
        'Use more totals and measure again. What happens to the noise when you use four times as many totals?',
        'The lab releases a batch only once. Name one more thing that a service must remember when the same people come back in a batch with a new name.',
      ],
      handIn: 'Hand in your two programs, the exported results and your answers to steps 2, 4 and 5.',
    },
    defaultTrials: 10,
    maxTrials: 100,
    pythonKit: { href: 'proof-tally-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'proof-tally-challenge.json',
    onMount: (mounted) => {
      // The shared quick reference says that recover() returns bytes. In this lab it returns a number.
      for (const item of mounted.querySelectorAll('#student-python-reference li')) {
        const text = item.textContent ?? ''
        if (text.includes('returns bytes')) item.innerHTML = QUICK_REFERENCE
        else if (text.includes('byte format on the card')) item.remove()
      }
    },
  })
}
