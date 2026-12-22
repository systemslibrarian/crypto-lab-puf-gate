import 'crypto-lab-hidden-bit/experiments/style.css';
import {
  mountStudentWorkspace,
  type StudentExercise,
  type StudentWorkspace,
} from 'crypto-lab-hidden-bit/experiments';

import solution from '../python/solutions/arbiter.py?raw';
import starter from '../python/starters/arbiter.py?raw';
import {
  CRP_COUNT,
  FRESH_COUNT,
  INFO_LIMIT,
  REQUIRED,
  STAGES,
  createPufPredictionChallenge,
} from './challenge/puf-prediction';

/** The shared panel can also run JavaScript. This lab offers Python only, so this is never shown. */
const UNUSED_JAVASCRIPT = 'async function attack() { return new Uint8Array(0); }';

const n = (value: number): string => value.toLocaleString('en-US');

const PREDICTION_SUCCESS = `Success is the share of fresh games you won. A game counts as won only when at least ${n(REQUIRED)} of your ${n(FRESH_COUNT)} answers match this lab's simulated chip, and when that is more than always giving the more common response gets. The result is about this simulated ${STAGES}-stage chip. It says nothing about a real chip.`;

const READING = [
  {
    href: 'https://doi.org/10.1145/1866307.1866335',
    label: 'Rührmair et al., Modeling Attacks on Physical Unclonable Functions (ACM CCS 2010)',
  },
];

const INPUT_HINT = `Return bytes with exactly ${n(FRESH_COUNT)} values, one for each fresh challenge, in the order given. Each value is the number 0 or 1, for example bytes([1, 0, 0, 1]).`;

const API_HINT = `def predict(oracle) -> bytes. Call oracle.info() with nothing between the parentheses. It returns a dictionary with "stages" (${STAGES}), "challenges" (a list of ${n(CRP_COUNT)} challenges), "responses" (a list of the chip's responses to them, each 0 or 1) and "fresh" (a list of ${n(FRESH_COUNT)} fresh challenges). Each challenge is a whole number from 0 to 65535.`;

/** The shared quick reference speaks about other return types. This line says what predict returns here. */
const QUICK_REFERENCE = `In this lab, <code>predict(oracle)</code> returns bytes with ${n(FRESH_COUNT)} values, each the number <code>0</code> or <code>1</code>, in the order of the fresh challenges: for example <code>return bytes(answers)</code>, where <code>answers</code> is a list of 0s and 1s.`;

const GAME = `You receive ${n(CRP_COUNT)} challenges with the chip's responses, and ${n(FRESH_COUNT)} fresh challenges that the chip was never asked. Return your answer to each fresh challenge. Each challenge is a whole number from 0 to 65535, and bit i of that number is c_i, as in the lab.`;

const BUDGET = `Reading the data is free, and you may do it up to ${INFO_LIMIT} times. You get one answer per game, and your program has 4 seconds.`;

export const arbiter: StudentExercise<Uint8Array> = {
  id: 'puf-arbiter',
  label: 'Predict an arbiter PUF',
  description: `An arbiter PUF answers each challenge with one bit. Learn that bit from ${n(CRP_COUNT)} challenge–response pairs, and predict it for ${n(FRESH_COUNT)} fresh challenges.`,
  inputHint: INPUT_HINT,
  apiHint: API_HINT,
  metric: { kind: 'prediction', explanation: PREDICTION_SUCCESS },
  card: {
    construction: `A simulated arbiter PUF with ${STAGES} stages, as in the tab "The delay model", with new random delays in every game. Its delay difference is Δ = w · Φ(c), where Φ_i(c) = (1 − 2c_i)(1 − 2c_(i+1)) … (1 − 2c_15) and Φ_16 = 1. The chip's response is 1 when Δ < 0, and 0 otherwise. You never see w.`,
    game: GAME,
    budget: BUDGET,
    predict: `Before you run anything, decide: after ${n(CRP_COUNT)} challenge–response pairs, how many of the ${n(FRESH_COUNT)} fresh challenges can a program answer correctly? About half, about 95%, or almost all?`,
    notes: [
      `This chip has ${STAGES} stages, not 64 as in the other tabs, so that a learner in plain Python finishes quickly in your browser. The idea is the same.`,
      'The chip has no noise: it always gives the same response to the same challenge.',
    ],
    links: READING,
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter, apiHint: API_HINT },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: solution,
    title: 'Learn w with a perceptron on Φ(c)',
    prediction: 'Every fresh game is won: about 98% to 99% of the answers are right.',
    explanation:
      'The program turns every challenge into Φ(c). The chip\'s response is set by the sign of w · Φ(c), so it follows a straight-line rule (a linear threshold function) on these 17 numbers. The perceptron looks for such a rule: each time its weights give a pair the wrong sign, it adds or subtracts that pair\'s Φ(c). After 5 passes, the average of its weights answers almost every fresh challenge as the chip does. The Modeling attack tab finds the same kind of rule with logistic regression. With the raw challenge bits instead of Φ(c), the same program usually gets only about 60% right. Nothing physical was copied: what failed is that the chip\'s responses can be predicted.',
  },
  createGame: () => createPufPredictionChallenge('arbiter'),
};

export const xorArbiter: StudentExercise<Uint8Array> = {
  id: 'puf-xor-arbiter',
  label: 'Run the same program on a 2-XOR arbiter PUF',
  description: 'This chip has two arbiter chains, and its response is the XOR of their two bits, as in the XOR hardening tab. Run your program from the first exercise here, with the same amount of data.',
  inputHint: INPUT_HINT,
  apiHint: API_HINT,
  metric: { kind: 'prediction', explanation: PREDICTION_SUCCESS },
  card: {
    construction: `Two ${STAGES}-stage arbiter chains with new random delays get the same challenge. The chip's response is the XOR of the two chains' responses. Each chain alone is like the chip in the first exercise.`,
    game: GAME,
    budget: BUDGET,
    predict: 'Before you run your program from the first exercise here, decide: will it still get 95% right? If not, about how many?',
    notes: [
      'A program that wins the first exercise is expected to lose here. That is not evidence of security: the XOR hardening tab learns this kind of chip with a different model.',
    ],
    links: READING,
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter, apiHint: API_HINT },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: solution,
    title: 'The same perceptron, on two XORed chains',
    prediction: 'No game is won. Usually 50% to 75% of the answers are right, a little more than always giving the more common response gets.',
    explanation:
      'The XOR of two linear threshold functions is usually not a linear threshold function of Φ(c). Written as signs, the XOR is the product of the two chains\' signs, and that product hardly rises or falls with any single Φ_i. So the perceptron finds almost nothing to follow, and its answers stay close to the more common response. The XOR hardening tab learns this kind of chip with a model of that product. That takes a different model, not just more data.',
  },
  createGame: () => createPufPredictionChallenge('xor-arbiter'),
};

export function mountPufGateChallenge(panel: HTMLElement): StudentWorkspace {
  panel.classList.add('student-workspace');
  return mountStudentWorkspace(panel, {
    exercises: [arbiter, xorArbiter],
    kind: 'Predict',
    level: 'Intermediate',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Learn a chip from the responses it gave, then answer fresh challenges the way the chip would.',
    intro: `The Modeling attack tab trains a clone for you. Now you write the learner yourself in Python and measure how often it works. Your program receives ${n(CRP_COUNT)} challenge–response pairs (CRPs) that the chip gave, and ${n(FRESH_COUNT)} fresh challenges that it was never asked. It must answer the fresh challenges as the chip would, without ever touching the chip.`,
    rules: `Every game makes a new chip with new random delays, and new challenges. The chip has ${STAGES} stages and no noise, and no fresh challenge is among its ${n(CRP_COUNT)} CRPs. You win a game when at least ${n(REQUIRED)} of your ${n(FRESH_COUNT)} answers are right (95%), and when that is more than always giving the more common response would get. An exception, a wrong return type or a timeout stops the run as an error. It is never counted as a win.`,
    runtimeHint:
      'Every game starts your program again from the beginning, with a new chip. Your Python runs inside this page, in a separate worker. A program that needs more than 4 seconds is stopped, and the next run starts clean.',
    traceHint:
      'This shows the calls your program made and what they returned. The chip\'s delays and its responses to the fresh challenges are never shown to your program.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        `Write down how many of the ${n(FRESH_COUNT)} fresh challenges you think a program can answer correctly after ${n(CRP_COUNT)} CRPs.`,
        'Run the starter without changing it. Explain why it gets about half of the answers right.',
        'Write a learner that works on Φ(c) and measure it. Then run it once on the raw challenge bits instead, and compare.',
        'Switch to the second exercise and run the same program. Compare the result with your prediction.',
        'Explain in one sentence why a chip that is physically one of a kind did not stop the first attack.',
      ],
      handIn: 'Hand in your program, the exported results of your runs and your sentence from the last step.',
    },
    defaultTrials: 10,
    maxTrials: 20,
    pythonKit: { href: 'puf-gate-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'puf-gate-challenge.json',
    onMount: (mounted) => {
      for (const item of mounted.querySelectorAll('#student-python-reference li')) {
        const text = item.textContent ?? '';
        if (text.includes('serialized bytes')) item.innerHTML = QUICK_REFERENCE;
        else if (text.includes('byte format on the card')) item.remove();
      }
    },
  });
}
