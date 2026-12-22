/**
 * One deliberate mistake per entry, in the code that decides who wins the Challenge.
 * check-challenge-mutations.mjs applies them one at a time and requires the named test to fail.
 */
export const sourceFile = 'src/challenge/puf-prediction.ts';
export const testFile = 'src/challenge/puf-prediction.test.ts';

const contract = 'pins the game sizes, the threshold and what info() discloses';
const fixture = 'reproduces the fixture: the same challenges, responses and judgements';
const xor = 'the XOR chip: the same linear model stays far below 95%';
const newGame = 'gives every game a new chip and new challenges, none of them among its CRPs';
const conditions = 'needs 950 right and more than a constant answer, each on its own';
const words = 'names the first thing that went wrong in plain words';
const errors = 'stops the game on a wrong return type, a wrong length, a byte other than 0 or 1, an argument to info() or too many calls';
const record = 'records the counts with the result';

export const mutations = [
  // The win conditions, each loosened or removed on its own.
  { name: 'one right answer fewer is enough', owner: conditions,
    before: 'const enoughRight = correct >= REQUIRED;',
    after: 'const enoughRight = correct >= REQUIRED - 1;' },
  { name: 'the constant answer is not consulted', owner: conditions,
    before: 'const beatsConstant = correct > constant;',
    after: 'const beatsConstant = true;' },
  { name: 'matching the constant answer counts as beating it', owner: conditions,
    before: 'const beatsConstant = correct > constant;',
    after: 'const beatsConstant = correct >= constant;' },
  { name: 'enough right answers are dropped from the win', owner: conditions,
    before: 'won: enoughRight && beatsConstant',
    after: 'won: beatsConstant' },
  { name: 'beating the constant answer is dropped from the win', owner: conditions,
    before: 'won: enoughRight && beatsConstant',
    after: 'won: enoughRight' },
  { name: 'the constant answer counts the less common response', owner: conditions,
    before: 'const constant = Math.max(ones, truth.length - ones);',
    after: 'const constant = Math.min(ones, truth.length - ones);' },
  { name: 'answers are compared with the next challenge\'s response', owner: fixture,
    before: 'if (predicted[index] === truth[index]) correct += 1;',
    after: 'if (predicted[index] === truth[(index + 1) % truth.length]) correct += 1;' },

  // The sizes and limits that the page and the kit state.
  { name: 'a lower threshold than the page says', owner: contract,
    before: 'export const REQUIRED = 950;',
    after: 'export const REQUIRED = 900;' },
  { name: 'fewer CRPs than the page says', owner: contract,
    before: 'export const CRP_COUNT = 1500;',
    after: 'export const CRP_COUNT = 1000;' },
  { name: 'fewer fresh challenges than the page says', owner: contract,
    before: 'export const FRESH_COUNT = 1000;',
    after: 'export const FRESH_COUNT = 999;' },
  { name: 'a chip with fewer stages', owner: contract,
    before: 'export const STAGES = 16;',
    after: 'export const STAGES = 15;' },
  { name: 'more free calls than the page says', owner: contract,
    before: 'export const INFO_LIMIT = 8;',
    after: 'export const INFO_LIMIT = 9;' },
  { name: 'the call limit is not enforced', owner: errors,
    before: 'publicLimit: INFO_LIMIT,',
    after: 'publicLimit: INFO_LIMIT + 1,' },

  // What every game makes new.
  { name: 'the XOR exercise gets one chain', owner: xor,
    before: 'Array.from({ length: CHAINS[exercise] },',
    after: 'Array.from({ length: 1 },' },
  { name: 'every game has the same delays', owner: newGame,
    before: 'randomWeights(STAGES, cryptoRng)',
    after: 'randomWeights(STAGES, () => 0.5)' },
  { name: 'every game has the same challenges', owner: newGame,
    before: 'options.bytes ?? cryptoBytes',
    after: 'options.bytes ?? (() => { let i = 0; return (k: number) => { i += 1; return Uint8Array.of(i & 255, i >> 8).subarray(0, k); }; })()' },
  { name: 'the fresh challenges are CRPs', owner: newGame,
    before: 'const { trainC, testC } = splitExperiment(CRP_COUNT, FRESH_COUNT, STAGES, options.bytes ?? cryptoBytes);',
    after: 'const { trainC } = splitExperiment(CRP_COUNT, FRESH_COUNT, STAGES, options.bytes ?? cryptoBytes);\n  const testC = trainC.slice(0, FRESH_COUNT);' },
  { name: 'the chip has noise', owner: fixture,
    before: 'noise: 0,',
    after: 'noise: 0.5,' },
  { name: 'challenge numbers are written MSB-first', owner: fixture,
    before: 'for (let bit = STAGES - 1; bit >= 0; bit -= 1) value = value * 2 + challenge[bit];',
    after: 'for (let bit = 0; bit < STAGES; bit += 1) value = value * 2 + challenge[bit];' },

  // What info() discloses.
  { name: 'the stage count is wrong', owner: contract,
    before: 'stages: STAGES,',
    after: 'stages: 64,' },
  { name: 'the judge uses responses to other challenges', owner: fixture,
    before: 'freshResponses: collect(device.oracle(), testC),',
    after: 'freshResponses: collect(device.oracle(), trainC.slice(0, FRESH_COUNT)),' },
  { name: 'the CRP responses are withheld', owner: fixture,
    before: 'responses: Array.from(data.crpResponses),',
    after: 'responses: Array.from(data.crpResponses, () => 0),' },
  { name: 'the CRP challenges are out of order', owner: fixture,
    before: 'challenges: [...data.crpChallenges],',
    after: 'challenges: [...data.crpChallenges].reverse(),' },
  { name: 'the fresh challenges shown are not the ones judged', owner: fixture,
    before: 'fresh: [...data.freshChallenges],',
    after: 'fresh: data.crpChallenges.slice(0, FRESH_COUNT),' },
  { name: 'info() also gives away the fresh responses', owner: contract,
    before: 'fresh: [...data.freshChallenges],',
    after: 'fresh: [...data.freshChallenges],\n    answers: Array.from(data.freshResponses),' },

  // Wrong answers must be errors, never losses or wins.
  { name: 'a list is accepted', owner: errors,
    before: 'if (Array.isArray(raw)) {',
    after: 'if (Array.isArray(raw)) return Uint8Array.from(raw as number[]);\n  if (Array.isArray(raw)) {' },
  { name: 'text is accepted', owner: errors,
    before: "if (typeof raw === 'string') {",
    after: "if (typeof raw === 'string') return new TextEncoder().encode(raw);\n  if (typeof raw === 'string') {" },
  { name: 'a short answer is accepted', owner: errors,
    before: 'if (raw.length !== FRESH_COUNT) {',
    after: 'if (raw.length > FRESH_COUNT) {' },
  { name: 'a long answer is accepted', owner: errors,
    before: 'if (raw.length !== FRESH_COUNT) {',
    after: 'if (raw.length < FRESH_COUNT) {' },
  { name: 'an answer that is not bytes is read as bytes', owner: errors,
    before: 'if (!(raw instanceof Uint8Array)) {',
    after: 'if (raw === undefined) {' },
  { name: 'the hint for the character "1" is lost', owner: errors,
    before: 'value === 48 || value === 49',
    after: 'value === 48' },
  { name: 'any byte value is accepted', owner: errors,
    before: 'const wrong = raw.findIndex((value) => value > 1);',
    after: 'const wrong = raw.findIndex((value) => value > 255);' },
  { name: 'info() accepts an argument', owner: errors,
    before: 'if (!empty) throw',
    after: 'if (false && !empty) throw' },

  // What the student reads and what the record keeps.
  { name: 'the explanation names the wrong condition first', owner: words,
    before: 'if (!result.enoughRight) {',
    after: 'if (!result.beatsConstant) {' },
  { name: 'the XOR chip is named as the arbiter chip', owner: words,
    before: "'xor-arbiter': 'this 2-XOR arbiter PUF',",
    after: "'xor-arbiter': 'this arbiter PUF'," },
  { name: 'the record gives the constant answer the student\'s count', owner: record,
    before: 'constant_answer_right: result.constant,',
    after: 'constant_answer_right: result.correct,' },
  { name: 'the record keeps the threshold instead of the count', owner: record,
    before: 'right: result.correct,',
    after: 'right: REQUIRED,' },
];
