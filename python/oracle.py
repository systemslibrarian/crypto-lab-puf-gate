"""The PUF Gate game: a simulated arbiter PUF, the answers it gave, and fresh challenges.

Every game makes a new 16-stage chip with random delays. Your program receives 1,500
challenge-response pairs (CRPs) that the chip gave, and 1,000 fresh challenges that it was
never asked. Each challenge is a whole number from 0 to 65535: bit i of it is challenge bit
c_i. Return your prediction of the chip's response to each fresh challenge.

This file is a separate Python version of the game on the page. It uses only the Python
standard library.
"""

import random
import secrets
from collections import namedtuple

EXERCISES = ("arbiter", "xor-arbiter")
CHAINS = {"arbiter": 1, "xor-arbiter": 2}
CHIP_NAMES = {"arbiter": "this arbiter PUF", "xor-arbiter": "this 2-XOR arbiter PUF"}
STAGES = 16
CRP_COUNT = 1500
FRESH_COUNT = 1000
REQUIRED = 950
INFO_LIMIT = 8

Evaluation = namedtuple("Evaluation", "correct constant enough_right beats_constant won")
Result = namedtuple("Result", "won title detail")


def challenge_bits(number):
    """A challenge as bits [c_0, ..., c_15]: bit i of the number is c_i (the lab's LSB-first rule)."""
    return [(number >> i) & 1 for i in range(STAGES)]


def phi(bits):
    """The feature vector: phi_i = (1 - 2c_i)(1 - 2c_(i+1))...(1 - 2c_15), and phi_16 = 1."""
    out = [1] * (len(bits) + 1)
    product = 1
    for i in range(len(bits) - 1, -1, -1):
        product *= 1 - 2 * bits[i]
        out[i] = product
    return out


def delta(weights, bits):
    """The delay difference at the arbiter: weights . phi(c)."""
    return sum(w * f for w, f in zip(weights, phi(bits)))


def response(chains, bits):
    """1 when delta < 0, else 0; with several chains, their responses XORed."""
    answer = 0
    for weights in chains:
        answer ^= 1 if delta(weights, bits) < 0 else 0
    return answer


def random_weights():
    """New delays: 17 values from a standard normal distribution, from the system's randomness."""
    source = random.SystemRandom()
    return [source.gauss(0.0, 1.0) for _ in range(STAGES + 1)]


def draw_challenges(take=secrets.token_bytes):
    """1,500 different CRP challenges, then 1,000 different fresh ones that are not among them.

    Each challenge is made from 2 random bytes, read little-endian, as on the page.
    """
    crps, seen = [], set()
    while len(crps) < CRP_COUNT:
        challenge = int.from_bytes(take(2), "little")
        if challenge not in seen:
            seen.add(challenge)
            crps.append(challenge)
    fresh, taken = [], set()
    while len(fresh) < FRESH_COUNT:
        challenge = int.from_bytes(take(2), "little")
        if challenge not in seen and challenge not in taken:
            taken.add(challenge)
            fresh.append(challenge)
    return crps, fresh


def answers(chains, challenges):
    """The chip's response to each challenge, one byte (0 or 1) each."""
    return bytes(response(chains, challenge_bits(c)) for c in challenges)


def evaluate(predicted, truth):
    """Count the right predictions and state each win condition on its own."""
    correct = sum(1 for guess, real in zip(predicted, truth) if guess == real)
    ones = sum(truth)
    constant = max(ones, len(truth) - ones)
    enough_right = correct >= REQUIRED
    beats_constant = correct > constant
    return Evaluation(correct, constant, enough_right, beats_constant, enough_right and beats_constant)


def explain(result, exercise):
    """Name the first condition that failed, in the same words as the page."""
    scored = (
        f"Your program answered {result.correct:,} of the {FRESH_COUNT:,} fresh challenges as "
        f"{CHIP_NAMES[exercise]} does ({100 * result.correct / FRESH_COUNT:.1f}%)."
    )
    if result.won:
        return Result(True, "Responses predicted", f"{scored} A win needs at least {REQUIRED:,}. The chip never answered these challenges for you, so your model predicted them.")
    if not result.enough_right:
        return Result(False, "Too few responses predicted", f"{scored} A win needs at least {REQUIRED:,} (95%). Guessing gets about half of them right.")
    return Result(False, "No better than one constant answer", f"{scored} Always giving the more common response would also get {result.constant:,} right. A win needs more than that.")


def read_prediction(answer):
    """The same checks as the page, in the same order: type, length, then each byte."""
    if isinstance(answer, (list, tuple)):
        raise TypeError("predict(oracle) must return bytes, not a list. Turn your list of 0s and 1s into bytes with bytes(your_list).")
    if isinstance(answer, str):
        raise TypeError("predict(oracle) must return bytes, not text. Use bytes(your_list) with a list of the numbers 0 and 1.")
    if not isinstance(answer, bytes):
        raise TypeError(f"predict(oracle) must return bytes: one byte, 0 or 1, for each of the {FRESH_COUNT:,} fresh challenges.")
    if len(answer) != FRESH_COUNT:
        raise ValueError(f"predict(oracle) must return exactly {FRESH_COUNT:,} bytes, one for each fresh challenge, but it returned {len(answer):,}.")
    for index, value in enumerate(answer):
        if value > 1:
            hint = f' That is the character "{value - 48}". Use the number {value - 48} instead, for example bytes([1, 0, 1]).' if value in (48, 49) else ""
            raise ValueError(f"Each byte must be the number 0 or 1, but byte {index} is {value}.{hint}")
    return answer


def _no_argument(arguments):
    """As on the page: nothing, None or an empty list counts as no argument."""
    if not arguments:
        return True
    return len(arguments) == 1 and (arguments[0] is None or (isinstance(arguments[0], (list, tuple)) and not arguments[0]))


class Game:
    """One fresh game. Your program receives this object as `oracle`."""

    def __init__(self, exercise, weights=None, take=None):
        if exercise not in EXERCISES:
            raise ValueError(f"choose one of: {', '.join(EXERCISES)}")
        self._exercise = exercise
        chains = weights if weights is not None else [random_weights() for _ in range(CHAINS[exercise])]
        crps, fresh = draw_challenges(take) if take is not None else draw_challenges()
        self._info = {
            "stages": STAGES,
            "challenges": crps,
            "responses": list(answers(chains, crps)),
            "fresh": fresh,
        }
        self._truth = answers(chains, fresh)
        self._calls = 0

    def info(self, *arguments):
        """The CRPs and the fresh challenges. Free, and the same every time."""
        self._calls += 1
        if self._calls > INFO_LIMIT:
            raise RuntimeError(f"This game allows at most {INFO_LIMIT} calls to its public helper oracles.")
        if not _no_argument(arguments):
            raise ValueError("Call oracle.info() with nothing between the parentheses.")
        return {key: list(value) if isinstance(value, list) else value for key, value in self._info.items()}

    def finish(self, answer):
        result = evaluate(read_prediction(answer), self._truth)
        return explain(result, self._exercise)


def create_game(exercise):
    return Game(exercise)
