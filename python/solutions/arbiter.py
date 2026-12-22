"""Worked answer: learn the chip from its CRPs, then answer for it.

The chip's response is 1 exactly when delta = w . phi(c) is below zero. So the response
is a linear threshold function of phi(c): to copy the chip, find 17 numbers w for which
the sign of w . phi(c) agrees with the response of every CRP. The perceptron below looks
for such numbers.
"""

STAGES = 16


def challenge_bits(number):
    """A challenge as a list of 16 bits [c_0, ..., c_15]: bit i of the number is c_i."""
    return [(number >> i) & 1 for i in range(STAGES)]


def features(bits):
    """phi(c): phi_i = (1 - 2c_i)(1 - 2c_(i+1))...(1 - 2c_15), and phi_16 = 1.

    A stage that crosses the wires flips the sign of every delay difference built up
    before it, so phi_i is a product over the stages from i to the end.
    """
    phi = [0] * (STAGES + 1)
    phi[STAGES] = 1
    product = 1
    for i in range(STAGES - 1, -1, -1):
        product *= 1 - 2 * bits[i]
        phi[i] = product
    return phi


def dot(w, x):
    return sum(a * b for a, b in zip(w, x))


def predict(oracle) -> bytes:
    info = oracle.info()
    rows = [features(challenge_bits(c)) for c in info["challenges"]]
    # Response 0 means delta > 0, so its target sign is +1. Response 1 means delta < 0: -1.
    targets = [1 if r == 0 else -1 for r in info["responses"]]

    # The perceptron: whenever w gives a CRP the wrong sign, move w toward that CRP's
    # target. "total" adds up w after every step; the average of all the w's is steadier
    # than the last one (the averaged perceptron). Five passes over the CRPs are enough.
    w = [0] * (STAGES + 1)
    total = [0] * (STAGES + 1)
    for _ in range(5):
        for x, t in zip(rows, targets):
            if t * dot(w, x) <= 0:
                w = [a + t * b for a, b in zip(w, x)]
            total = [a + b for a, b in zip(total, w)]

    # Answer each fresh challenge as the learned clone does: 1 when its delta is negative.
    answers = []
    for c in info["fresh"]:
        delta = dot(total, features(challenge_bits(c)))
        answers.append(1 if delta < 0 else 0)
    return bytes(answers)
