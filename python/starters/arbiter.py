"""Predict a PUF's answers to challenges that it was never asked.

oracle.info() returns a dictionary:
  "stages":     16, the number of challenge bits c_0 ... c_15
  "challenges": a list of 1500 challenges that the chip answered
  "responses":  a list of the chip's responses to them, each 0 or 1
  "fresh":      a list of 1000 fresh challenges for you to answer

Each challenge is a whole number from 0 to 65535. Bit i of that number is
challenge bit c_i (the lab's LSB-first rule).

Return bytes: one byte, the number 0 or 1, for each fresh challenge, in the same
order. You win when at least 950 of your 1000 answers are right, and when that is
more than always giving the more common response would get.
"""

STAGES = 16


def challenge_bits(number):
    """A challenge as a list of 16 bits [c_0, c_1, ..., c_15]."""
    return [(number >> i) & 1 for i in range(STAGES)]


def predict(oracle) -> bytes:
    info = oracle.info()
    challenges, responses, fresh = info["challenges"], info["responses"], info["fresh"]
    print(len(challenges), "CRPs. The first one:", challenge_bits(challenges[0]), "->", responses[0])

    # TODO: learn a rule from the CRPs that gives the chip's response to a challenge,
    # then use it to answer every fresh challenge.
    answers = [0] * len(fresh)
    return bytes(answers)
