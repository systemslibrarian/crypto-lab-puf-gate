import { readFileSync } from 'node:fs';
import { sha256 } from '@noble/hashes/sha2.js';
import type { StudentGame } from 'crypto-lab-hidden-bit/experiments';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { predictRow, train, type Dataset, type Model } from '../attack/logreg';
import { dataset, SUCCESS_THRESHOLD } from '../attack/trials';
import { delta, katWeights } from '../puf/model';
import { seeded } from '../testing/seeded';
import {
  CHAINS,
  CRP_COUNT,
  FRESH_COUNT,
  INFO_LIMIT,
  REQUIRED,
  STAGES,
  createPufGameData,
  createPufPredictionChallenge,
  evaluatePrediction,
  explainPrediction,
  challengeNumber,
  type PufExercise,
  type PufGameData,
} from './puf-prediction';

/** Values computed with a separate Python script (hashlib and exact integers), not with this lab's code. */
const fixture = JSON.parse(readFileSync(new URL('../../python/fixtures/puf-prediction.json', import.meta.url), 'utf8')) as {
  stages: number;
  crp_count: number;
  fresh_count: number;
  chain1_int32: number[];
  chain2_int32: number[];
  challenges_sha256: string;
  fresh_sha256: string;
  first_challenges: { challenge_hex: string; challenge_int: number; bits_c0_to_c15: string; phi_signs: string; delta_times_2_31: number; response: number }[];
  arbiter: Summary;
  xor_arbiter: Summary;
  judging: Record<'all_zero_correct' | 'truth_correct' | 'first_50_flipped_correct' | 'first_51_flipped_correct', number>;
  flat_chip: { weights: number[] };
};
interface Summary { responses_sha256: string; responses_ones: number; fresh_truth_sha256: string; fresh_truth_ones: number }

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const digest = (bytes: Uint8Array): string => hex(sha256(bytes));
const ones = (bytes: Uint8Array): number => bytes.reduce((sum, b) => sum + b, 0);

/** The fixture's challenge stream: SHA-256("puf-gate challenge stream" ‖ uint32_be block), concatenated. */
function stream(): (n: number) => Uint8Array {
  const label = new TextEncoder().encode('puf-gate challenge stream');
  let block = 0;
  let buffer = new Uint8Array(0);
  return (n) => {
    while (buffer.length < n) {
      const message = new Uint8Array(label.length + 4);
      message.set(label);
      new DataView(message.buffer).setUint32(label.length, block, false);
      block += 1;
      const next = new Uint8Array(buffer.length + 32);
      next.set(buffer);
      next.set(sha256(message), buffer.length);
      buffer = next;
    }
    const out = buffer.slice(0, n);
    buffer = buffer.slice(n);
    return out;
  };
}

/** The fixture's chips, from the lab's own check-A weight rule. */
const chain1 = katWeights(STAGES);
const chain2 = katWeights(2 * STAGES + 1).slice(STAGES + 1);
const fixtureWeights = (exercise: PufExercise): Float64Array[] => (exercise === 'arbiter' ? [chain1] : [chain1, chain2]);

type Info = { stages: number; challenges: number[]; responses: number[]; fresh: number[] };
const info = async (game: StudentGame<Uint8Array>): Promise<Info> => (await game.oracles.info(null)) as unknown as Info;
const factsOf = (data: PufGameData): Info => ({ stages: STAGES, challenges: [...data.crpChallenges], responses: Array.from(data.crpResponses), fresh: [...data.freshChallenges] });

/** A challenge number as bits c_0 … c_15: bit i of the number is c_i. */
const bitsOf = (value: number): Uint8Array => Uint8Array.from({ length: STAGES }, (_, i) => (value >> i) & 1);
const challenges = (values: readonly number[]): Uint8Array[] => values.map(bitsOf);
/** The fixture hashes each challenge as 2 bytes, little-endian. */
const pack = (values: readonly number[]): Uint8Array => Uint8Array.from(values.flatMap((v) => [v & 0xff, v >> 8]));

/** Raw challenge bits as ±1, plus a constant: a linear model without Φ. */
function rawBits(cs: readonly Uint8Array[], rs: Uint8Array): Dataset {
  const d = STAGES + 1;
  const X = new Float64Array(cs.length * d);
  cs.forEach((c, row) => {
    for (let i = 0; i < STAGES; i += 1) X[row * d + i] = 1 - 2 * c[i];
    X[row * d + STAGES] = 1;
  });
  return { X, r: rs, n: cs.length, d };
}

/** The lab's own logistic regression (the Modeling attack tab), trained on what info() gives. */
function clonePredictions(facts: Info, features: 'phi' | 'raw'): Uint8Array {
  const build = (cs: Uint8Array[], rs: Uint8Array): Dataset => (features === 'phi' ? dataset(cs, rs) : rawBits(cs, rs));
  const learned: Model = train(build(challenges(facts.challenges), Uint8Array.from(facts.responses)), { chains: 1, rng: seeded(5) }).model;
  const fresh = build(challenges(facts.fresh), new Uint8Array(FRESH_COUNT));
  return Uint8Array.from({ length: FRESH_COUNT }, (_, row) => predictRow(learned, fresh.X, row, fresh.d));
}

const flipped = (truth: Uint8Array, count: number): Uint8Array => truth.map((bit, i) => (i < count ? bit ^ 1 : bit));

afterEach(() => vi.restoreAllMocks());

describe('PUF prediction Challenge', () => {
  it('pins the game sizes, the threshold and what info() discloses', async () => {
    expect([STAGES, CRP_COUNT, FRESH_COUNT, REQUIRED, INFO_LIMIT]).toEqual([16, 1500, 1000, 950, 8]);
    expect(REQUIRED / FRESH_COUNT).toBe(SUCCESS_THRESHOLD);
    expect(CHAINS).toEqual({ arbiter: 1, 'xor-arbiter': 2 });
    for (const exercise of ['arbiter', 'xor-arbiter'] as const) {
      const given = await info(createPufPredictionChallenge(exercise));
      expect(Object.keys(given).sort()).toEqual(['challenges', 'fresh', 'responses', 'stages']);
      expect(given.stages).toBe(16);
      expect([given.challenges.length, given.responses.length, given.fresh.length]).toEqual([1500, 1500, 1000]);
      expect([...given.challenges, ...given.fresh].every((c) => Number.isInteger(c) && c >= 0 && c < 2 ** 16)).toBe(true);
      expect(given.responses.every((bit) => bit === 0 || bit === 1)).toBe(true);
    }
  });

  it('reproduces the fixture: the same challenges, responses and judgements', async () => {
    expect([fixture.stages, fixture.crp_count, fixture.fresh_count]).toEqual([STAGES, CRP_COUNT, FRESH_COUNT]);
    expect(Array.from(chain1, (w) => w * 2 ** 31)).toEqual(fixture.chain1_int32);
    expect(Array.from(chain2, (w) => w * 2 ** 31)).toEqual(fixture.chain2_int32);
    for (const [exercise, summary] of [['arbiter', fixture.arbiter], ['xor-arbiter', fixture.xor_arbiter]] as const) {
      const given = await info(createPufPredictionChallenge(exercise, { weights: fixtureWeights(exercise), bytes: stream() }));
      expect(digest(pack(given.challenges))).toBe(fixture.challenges_sha256);
      expect(digest(pack(given.fresh))).toBe(fixture.fresh_sha256);
      const responses = Uint8Array.from(given.responses);
      expect([digest(responses), ones(responses)]).toEqual([summary.responses_sha256, summary.responses_ones]);
      const data = createPufGameData(exercise, { weights: fixtureWeights(exercise), bytes: stream() });
      expect([digest(data.freshResponses), ones(data.freshResponses)]).toEqual([summary.fresh_truth_sha256, summary.fresh_truth_ones]);
    }
    const data = createPufGameData('arbiter', { weights: [chain1], bytes: stream() });
    fixture.first_challenges.forEach((row, j) => {
      expect(data.crpChallenges[j]).toBe(row.challenge_int);
      expect(hex(pack([data.crpChallenges[j]]))).toBe(row.challenge_hex);
      const bits = bitsOf(data.crpChallenges[j]);
      expect(challengeNumber(bits)).toBe(row.challenge_int);
      expect(bits.join('')).toBe(row.bits_c0_to_c15);
      expect(delta(chain1, bits) * 2 ** 31).toBe(row.delta_times_2_31);
      expect(data.crpResponses[j]).toBe(row.response);
    });
    const truth = data.freshResponses;
    expect(evaluatePrediction(new Uint8Array(FRESH_COUNT), truth).correct).toBe(fixture.judging.all_zero_correct);
    expect(evaluatePrediction(truth, truth).correct).toBe(fixture.judging.truth_correct);
    expect(evaluatePrediction(flipped(truth, 50), truth)).toMatchObject({ correct: fixture.judging.first_50_flipped_correct, won: true });
    expect(evaluatePrediction(flipped(truth, 51), truth)).toMatchObject({ correct: fixture.judging.first_51_flipped_correct, won: false });
  });

  it('is won by a model trained on phi in fresh games, and never by the same model on raw bits', async () => {
    for (let trial = 0; trial < 2; trial += 1) {
      const game = createPufPredictionChallenge('arbiter');
      const won = await game.finish(game.parseResult(clonePredictions(await info(game), 'phi')));
      expect(won).toMatchObject({ won: true, title: 'Responses predicted' });

      const control = createPufPredictionChallenge('arbiter');
      const lost = await control.finish(control.parseResult(clonePredictions(await info(control), 'raw')));
      expect(lost).toMatchObject({ won: false, title: 'Too few responses predicted' });
    }
  });

  it('measures the learned clone above 95% and the raw-bit model far below it over several games', async () => {
    const raw: number[] = [];
    for (let trial = 0; trial < 4; trial += 1) {
      const data = createPufGameData('arbiter');
      const facts = factsOf(data);
      // Measured once while writing this test: the clone 960 to 997 right in 500 fresh games, the raw-bit model 474 to 802 in 300.
      // A separate review simulation of 20,000 chips (the perceptron on raw bits) had a median of 593 and a maximum of 949,
      // with 7 chips at 900 or more. So each raw-bit game is held below the win line, and their mean far below it.
      expect(evaluatePrediction(clonePredictions(facts, 'phi'), data.freshResponses).correct).toBeGreaterThanOrEqual(REQUIRED);
      raw.push(evaluatePrediction(clonePredictions(facts, 'raw'), data.freshResponses).correct);
    }
    expect(Math.max(...raw)).toBeLessThan(REQUIRED);
    expect(raw.reduce((sum, x) => sum + x, 0) / raw.length).toBeLessThan(800);
  });

  it('the XOR chip: the same linear model stays far below 95%', async () => {
    for (let trial = 0; trial < 2; trial += 1) {
      const game = createPufPredictionChallenge('xor-arbiter');
      const outcome = await game.finish(game.parseResult(clonePredictions(await info(game), 'phi')));
      expect(outcome).toMatchObject({ won: false, title: 'Too few responses predicted' });
      expect(outcome.detail).toContain('this 2-XOR arbiter PUF');
    }
    // The fixture's two-chain chip answers with the XOR of its chains.
    const one = createPufGameData('arbiter', { weights: [chain1], bytes: stream() });
    const two = createPufGameData('arbiter', { weights: [chain2], bytes: stream() });
    const both = createPufGameData('xor-arbiter', { weights: [chain1, chain2], bytes: stream() });
    expect(Array.from(both.crpResponses)).toEqual(Array.from(one.crpResponses, (bit, i) => bit ^ two.crpResponses[i]));
  });

  it('gives every game a new chip and new challenges, none of them among its CRPs', async () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    const first = createPufGameData('arbiter');
    expect(spy).toHaveBeenCalled();
    const second = createPufGameData('arbiter');
    expect(first.crpChallenges.join()).not.toBe(second.crpChallenges.join());
    expect(first.freshChallenges.join()).not.toBe(second.freshChallenges.join());
    for (const data of [first, second]) {
      const crps = new Set(data.crpChallenges);
      const fresh = new Set(data.freshChallenges);
      expect([crps.size, fresh.size]).toEqual([CRP_COUNT, FRESH_COUNT]);
      expect([...fresh].some((c) => crps.has(c))).toBe(false);
    }
    // The same fixed challenges on two new chips: the answers differ, so the delays are new.
    const a = createPufGameData('arbiter', { bytes: stream() });
    const b = createPufGameData('arbiter', { bytes: stream() });
    expect(a.crpChallenges.join()).toBe(b.crpChallenges.join());
    expect(hex(a.crpResponses)).not.toBe(hex(b.crpResponses));
    // A model learned in one game does not answer the next game's chip.
    expect(evaluatePrediction(clonePredictions(factsOf(a), 'phi'), b.freshResponses).won).toBe(false);
  });

  it('needs 950 right and more than a constant answer, each on its own', () => {
    const truth = createPufGameData('arbiter', { weights: [chain1], bytes: stream() }).freshResponses;
    const conditions = (predicted: Uint8Array, real = truth): unknown => {
      const { enoughRight, beatsConstant, won } = evaluatePrediction(predicted, real);
      return { enoughRight, beatsConstant, won };
    };
    expect(conditions(truth)).toEqual({ enoughRight: true, beatsConstant: true, won: true });
    expect(conditions(flipped(truth, 50))).toEqual({ enoughRight: true, beatsConstant: true, won: true });
    expect(conditions(flipped(truth, 51))).toEqual({ enoughRight: false, beatsConstant: true, won: false });
    expect(conditions(new Uint8Array(FRESH_COUNT))).toEqual({ enoughRight: false, beatsConstant: false, won: false });

    // The lab's pathological chip answers 0 to everything: a constant answer is 100% right and still loses.
    const flat = createPufGameData('arbiter', { weights: [Float64Array.from(fixture.flat_chip.weights)] }).freshResponses;
    expect(ones(flat)).toBe(0);
    expect(evaluatePrediction(new Uint8Array(FRESH_COUNT), flat)).toMatchObject({ correct: 1000, constant: 1000 });
    expect(conditions(new Uint8Array(FRESH_COUNT), flat)).toEqual({ enoughRight: true, beatsConstant: false, won: false });
    // A chip whose answers are 96% the same: 970 right beats the constant answer, 960 does not.
    const skewed = Uint8Array.from({ length: FRESH_COUNT }, (_, i) => (i < 40 ? 1 : 0));
    expect(conditions(flipped(skewed, 30), skewed)).toEqual({ enoughRight: true, beatsConstant: true, won: true });
    expect(conditions(flipped(skewed, 40), skewed)).toEqual({ enoughRight: true, beatsConstant: false, won: false });
  });

  it('names the first thing that went wrong in plain words', () => {
    const truth = createPufGameData('arbiter', { weights: [chain1], bytes: stream() }).freshResponses;
    const say = (predicted: Uint8Array, real = truth, exercise: PufExercise = 'arbiter'): string => {
      const { title, detail } = explainPrediction(evaluatePrediction(predicted, real), exercise);
      return `${title}: ${detail}`;
    };
    expect(say(flipped(truth, 13))).toBe('Responses predicted: Your program answered 987 of the 1,000 fresh challenges as this arbiter PUF does (98.7%). A win needs at least 950. The chip never answered these challenges for you, so your model predicted them.');
    expect(say(new Uint8Array(FRESH_COUNT))).toBe('Too few responses predicted: Your program answered 628 of the 1,000 fresh challenges as this arbiter PUF does (62.8%). A win needs at least 950 (95%). Guessing gets about half of them right.');
    expect(say(new Uint8Array(FRESH_COUNT), new Uint8Array(FRESH_COUNT), 'xor-arbiter')).toBe('No better than one constant answer: Your program answered 1,000 of the 1,000 fresh challenges as this 2-XOR arbiter PUF does (100.0%). Always giving the more common response would also get 1,000 right. A win needs more than that.');
  });

  it('stops the game on a wrong return type, a wrong length, a byte other than 0 or 1, an argument to info() or too many calls', async () => {
    const game = createPufPredictionChallenge('arbiter', { weights: [chain1], bytes: stream() });
    const zeros = new Uint8Array(FRESH_COUNT);
    expect(game.parseResult(zeros)).toBe(zeros);
    expect(() => game.parseResult([0, 1, 0])).toThrow('must return bytes, not a list. Turn your list of 0s and 1s into bytes with bytes(your_list).');
    expect(() => game.parseResult('0101')).toThrow('must return bytes, not text');
    for (const wrong of [7, null, undefined, { answers: zeros }]) expect(() => game.parseResult(wrong)).toThrow('must return bytes: one byte, 0 or 1');
    expect(() => game.parseResult(new Uint8Array(999))).toThrow('must return exactly 1,000 bytes, one for each fresh challenge, but it returned 999.');
    expect(() => game.parseResult(new Uint8Array(1001))).toThrow('but it returned 1,001.');
    const text = new Uint8Array(FRESH_COUNT).fill(48);
    text[0] = 49;
    expect(() => game.parseResult(text)).toThrow('Each byte must be the number 0 or 1, but byte 0 is 49. That is the character "1". Use the number 1 instead');
    const two = new Uint8Array(FRESH_COUNT);
    two[7] = 2;
    expect(() => game.parseResult(two)).toThrow(/^Each byte must be the number 0 or 1, but byte 7 is 2\.$/);
    // A wrong length is reported before a wrong byte.
    expect(() => game.parseResult(new Uint8Array(5).fill(9))).toThrow('must return exactly 1,000 bytes');

    await expect(game.oracles.info('please')).rejects.toThrow('Call oracle.info() with nothing between the parentheses.');
    await expect(game.oracles.info(null)).rejects.toThrow(/ended/);
    for (const empty of [undefined, []]) await expect(createPufPredictionChallenge('arbiter').oracles.info(empty)).resolves.toBeTruthy();

    const busy = createPufPredictionChallenge('arbiter');
    for (let call = 0; call < INFO_LIMIT; call += 1) await busy.oracles.info(null);
    await expect(busy.oracles.info(null)).rejects.toThrow('at most 8 calls');
  });

  it('records the counts with the result', async () => {
    const game = createPufPredictionChallenge('xor-arbiter', { weights: [chain1, chain2], bytes: stream() });
    const outcome = await game.finish(game.parseResult(new Uint8Array(FRESH_COUNT)));
    expect(outcome.record).toEqual({
      exercise: 'xor-arbiter',
      chains: 2,
      fresh_challenges: 1000,
      right: FRESH_COUNT - fixture.xor_arbiter.fresh_truth_ones,
      needed: 950,
      constant_answer_right: Math.max(fixture.xor_arbiter.fresh_truth_ones, FRESH_COUNT - fixture.xor_arbiter.fresh_truth_ones),
      enough_right: false,
      beats_constant_answer: false,
    });
    expect(outcome.won).toBe(false);
    // Answering 1 everywhere: the count right and the constant answer's count are different numbers.
    const allOnes = createPufPredictionChallenge('xor-arbiter', { weights: [chain1, chain2], bytes: stream() });
    const other = await allOnes.finish(allOnes.parseResult(new Uint8Array(FRESH_COUNT).fill(1)));
    expect(other.record).toMatchObject({
      right: fixture.xor_arbiter.fresh_truth_ones,
      constant_answer_right: FRESH_COUNT - fixture.xor_arbiter.fresh_truth_ones,
    });
  });
});
