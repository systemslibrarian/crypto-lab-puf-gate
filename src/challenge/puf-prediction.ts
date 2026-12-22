/**
 * Challenge game: learn a simulated arbiter PUF from the CRPs it gave, then answer fresh
 * challenges for it.
 *
 * Every game builds a new chip with the lab's own Device and Gaussian delays, draws new
 * challenges with the lab's splitExperiment (so no fresh challenge is among the CRPs), and
 * asks the chip itself for every response. The student receives only challenges and
 * response bits, as the attacker in the Modeling attack tab does. Nothing here
 * re-implements the delay model: the truth comes from Device.query.
 */

import {
  createBudgetedGame,
  type KitJudgement,
  type StudentGame,
  type WireValue,
} from 'crypto-lab-hidden-bit/experiments';

import { collect, splitExperiment, type ByteSource } from '../attack/trials';
import { cryptoBytes } from '../group-bytes';
import { Device, randomWeights } from '../puf/device';
import type { Challenge } from '../puf/model';
import { cryptoRng } from '../rng';

/** The two exercises: one arbiter chain, and the lab's XOR version with two chains. */
export type PufExercise = 'arbiter' | 'xor-arbiter';

/** Challenge bits of the chip in this game. Small, so that a model trains in plain Python. */
export const STAGES = 16;
/** Challenge–response pairs the student may learn from. */
export const CRP_COUNT = 1500;
/** Fresh challenges the student must answer. None of them is among the CRPs. */
export const FRESH_COUNT = 1000;
/** Right answers needed: the lab's clone threshold of 95%. */
export const REQUIRED = 950;
/** `oracle.info()` is free and returns the same values every time, at most this often. */
export const INFO_LIMIT = 8;
/** Arbiter chains whose responses the chip XORs. */
export const CHAINS: Readonly<Record<PufExercise, number>> = { arbiter: 1, 'xor-arbiter': 2 };

const CHIP_NAMES: Readonly<Record<PufExercise, string>> = {
  arbiter: 'this arbiter PUF',
  'xor-arbiter': 'this 2-XOR arbiter PUF',
};

/** A challenge as one whole number, in the lab's LSB-first order: bit i of the number is c_i. */
export function challengeNumber(challenge: Challenge): number {
  let value = 0;
  for (let bit = STAGES - 1; bit >= 0; bit -= 1) value = value * 2 + challenge[bit];
  return value;
}

/** One game's chip data: what the student sees, and the responses that only the judge sees. */
export interface PufGameData {
  readonly crpChallenges: readonly number[];
  readonly crpResponses: Uint8Array;
  readonly freshChallenges: readonly number[];
  readonly freshResponses: Uint8Array;
}

export interface PufGameOptions {
  /** Fixed delay vectors for tests. Real games always draw new Gaussian delays. */
  readonly weights?: readonly Float64Array[];
  /** A fixed byte source for the challenges in tests. Real games use crypto.getRandomValues. */
  readonly bytes?: ByteSource;
}

/** A new chip and new challenges, answered by the chip itself. */
export function createPufGameData(exercise: PufExercise, options: PufGameOptions = {}): PufGameData {
  const weights = options.weights ?? Array.from({ length: CHAINS[exercise] }, () => randomWeights(STAGES, cryptoRng));
  const device = new Device({ weights, noise: 0, rng: cryptoRng });
  const { trainC, testC } = splitExperiment(CRP_COUNT, FRESH_COUNT, STAGES, options.bytes ?? cryptoBytes);
  return {
    crpChallenges: trainC.map(challengeNumber),
    crpResponses: collect(device.oracle(), trainC),
    freshChallenges: testC.map(challengeNumber),
    freshResponses: collect(device.oracle(), testC),
  };
}

export interface PredictionEvaluation {
  /** Predictions that equal the chip's response. */
  readonly correct: number;
  /** What always giving the more common response would score on these fresh challenges. */
  readonly constant: number;
  /** At least REQUIRED of the FRESH_COUNT predictions are right. */
  readonly enoughRight: boolean;
  /** More are right than one constant answer would get. */
  readonly beatsConstant: boolean;
  readonly won: boolean;
}

/** Compare the predictions with the chip's real responses and state each win condition separately. */
export function evaluatePrediction(predicted: Uint8Array, truth: Uint8Array): PredictionEvaluation {
  let correct = 0;
  let ones = 0;
  for (let index = 0; index < truth.length; index += 1) {
    if (predicted[index] === truth[index]) correct += 1;
    if (truth[index] === 1) ones += 1;
  }
  const constant = Math.max(ones, truth.length - ones);
  const enoughRight = correct >= REQUIRED;
  const beatsConstant = correct > constant;
  return { correct, constant, enoughRight, beatsConstant, won: enoughRight && beatsConstant };
}

const percent = (count: number): string => `${((100 * count) / FRESH_COUNT).toFixed(1)}%`;
const many = (count: number): string => count.toLocaleString('en-US');

/** Say what happened in plain words, naming the first condition that failed. */
export function explainPrediction(
  result: PredictionEvaluation,
  exercise: PufExercise,
): { readonly title: string; readonly detail: string } {
  const scored = `Your program answered ${many(result.correct)} of the ${many(FRESH_COUNT)} fresh challenges as ${CHIP_NAMES[exercise]} does (${percent(result.correct)}).`;
  if (result.won) {
    return {
      title: 'Responses predicted',
      detail: `${scored} A win needs at least ${many(REQUIRED)}. The chip never answered these challenges for you, so your model predicted them.`,
    };
  }
  if (!result.enoughRight) {
    return {
      title: 'Too few responses predicted',
      detail: `${scored} A win needs at least ${many(REQUIRED)} (95%). Guessing gets about half of them right.`,
    };
  }
  return {
    title: 'No better than one constant answer',
    detail: `${scored} Always giving the more common response would also get ${many(result.constant)} right. A win needs more than that.`,
  };
}

function readPrediction(raw: unknown): Uint8Array {
  if (Array.isArray(raw)) {
    throw new Error(`predict(oracle) must return bytes, not a list. Turn your list of 0s and 1s into bytes with bytes(your_list).`);
  }
  if (typeof raw === 'string') {
    throw new Error(`predict(oracle) must return bytes, not text. Use bytes(your_list) with a list of the numbers 0 and 1.`);
  }
  if (!(raw instanceof Uint8Array)) {
    throw new Error(`predict(oracle) must return bytes: one byte, 0 or 1, for each of the ${many(FRESH_COUNT)} fresh challenges.`);
  }
  if (raw.length !== FRESH_COUNT) {
    throw new Error(`predict(oracle) must return exactly ${many(FRESH_COUNT)} bytes, one for each fresh challenge, but it returned ${many(raw.length)}.`);
  }
  const wrong = raw.findIndex((value) => value > 1);
  if (wrong >= 0) {
    const value = raw[wrong];
    const hint = value === 48 || value === 49
      ? ` That is the character "${value - 48}". Use the number ${value - 48} instead, for example bytes([1, 0, 1]).`
      : '';
    throw new Error(`Each byte must be the number 0 or 1, but byte ${wrong} is ${value}.${hint}`);
  }
  return raw;
}

/** One fresh game for the browser Challenge. */
export function createPufPredictionChallenge(
  exercise: PufExercise,
  options: PufGameOptions = {},
): StudentGame<Uint8Array> {
  const data = createPufGameData(exercise, options);
  const info: WireValue = {
    stages: STAGES,
    challenges: [...data.crpChallenges],
    responses: Array.from(data.crpResponses),
    fresh: [...data.freshChallenges],
  };

  return createBudgetedGame<Uint8Array>({
    budget: 0,
    publicLimit: INFO_LIMIT,
    methods: {
      info: {
        counted: false,
        run(argument: unknown): WireValue {
          const empty = argument === null || argument === undefined || (Array.isArray(argument) && argument.length === 0);
          if (!empty) throw new Error('Call oracle.info() with nothing between the parentheses.');
          return info;
        },
      },
    },
    parseResult: readPrediction,
    judge(answer: Uint8Array): KitJudgement {
      const result = evaluatePrediction(answer, data.freshResponses);
      return {
        won: result.won,
        ...explainPrediction(result, exercise),
        record: {
          exercise,
          chains: CHAINS[exercise],
          fresh_challenges: FRESH_COUNT,
          right: result.correct,
          needed: REQUIRED,
          constant_answer_right: result.constant,
          enough_right: result.enoughRight,
          beats_constant_answer: result.beatsConstant,
        },
      };
    },
  });
}
