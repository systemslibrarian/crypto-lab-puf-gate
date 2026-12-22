"""Checks for the take-home kit. Run from this folder's parent: python3 -m unittest discover -s tests"""

import hashlib
import json
import struct
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

import oracle  # noqa: E402
import run_game  # noqa: E402

FIXTURE = json.loads((ROOT / "fixtures" / "puf-prediction.json").read_text(encoding="utf-8"))
CHAIN1 = [w / 2**31 for w in FIXTURE["chain1_int32"]]
CHAIN2 = [w / 2**31 for w in FIXTURE["chain2_int32"]]
CHIPS = {"arbiter": [CHAIN1], "xor-arbiter": [CHAIN1, CHAIN2]}
SUMMARIES = {"arbiter": FIXTURE["arbiter"], "xor-arbiter": FIXTURE["xor_arbiter"]}


def stream():
    """The fixture's challenge bytes: SHA-256("puf-gate challenge stream" || uint32_be block), concatenated."""
    state = {"block": 0, "buffer": b""}

    def take(n):
        while len(state["buffer"]) < n:
            state["buffer"] += hashlib.sha256(b"puf-gate challenge stream" + struct.pack(">I", state["block"])).digest()
            state["block"] += 1
        out, state["buffer"] = state["buffer"][:n], state["buffer"][n:]
        return out

    return take


def fixture_game(exercise="arbiter"):
    return oracle.Game(exercise, weights=CHIPS[exercise], take=stream())


def flipped(truth, count):
    return bytes(bit ^ 1 if i < count else bit for i, bit in enumerate(truth))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def pack(challenges):
    """The fixture hashes each challenge as 2 bytes, little-endian."""
    return b"".join(c.to_bytes(2, "little") for c in challenges)


def program(folder, name="arbiter.py"):
    return run_game.load_program(ROOT / folder / name)


class ModelTests(unittest.TestCase):
    def test_the_fixture_is_reproduced(self):
        self.assertEqual((FIXTURE["stages"], FIXTURE["crp_count"], FIXTURE["fresh_count"]), (oracle.STAGES, oracle.CRP_COUNT, oracle.FRESH_COUNT))
        for exercise in oracle.EXERCISES:
            game = fixture_game(exercise)
            facts = game.info()
            self.assertEqual(sha(pack(facts["challenges"])), FIXTURE["challenges_sha256"])
            self.assertEqual(sha(pack(facts["fresh"])), FIXTURE["fresh_sha256"])
            summary = SUMMARIES[exercise]
            self.assertEqual((sha(bytes(facts["responses"])), sum(facts["responses"])), (summary["responses_sha256"], summary["responses_ones"]))
            self.assertEqual((sha(game._truth), sum(game._truth)), (summary["fresh_truth_sha256"], summary["fresh_truth_ones"]))
        facts = fixture_game().info()
        for j, row in enumerate(FIXTURE["first_challenges"]):
            self.assertEqual(facts["challenges"][j], row["challenge_int"])
            self.assertEqual(pack([row["challenge_int"]]).hex(), row["challenge_hex"])
            bits = oracle.challenge_bits(facts["challenges"][j])
            self.assertEqual("".join(map(str, bits)), row["bits_c0_to_c15"])
            self.assertEqual("".join("+" if s > 0 else "-" for s in oracle.phi(bits)), row["phi_signs"])
            self.assertEqual(oracle.delta(CHAIN1, bits) * 2**31, row["delta_times_2_31"])
            self.assertEqual(facts["responses"][j], row["response"])

    def test_the_labs_64_stage_values_come_out_of_the_same_model(self):
        weights = [struct.unpack(">i", hashlib.sha256(b"puf-gate weight" + bytes([i])).digest()[:4])[0] / 2**31 for i in range(65)]
        for name, bits in (("all_zero", [0] * 64), ("all_one", [1] * 64), ("alternating", [i % 2 for i in range(64)])):
            self.assertEqual(round(oracle.delta(weights, bits), 6), FIXTURE["kat64_delta"][name], name)

    def test_the_xor_chip_xors_its_two_chains(self):
        facts = fixture_game("xor-arbiter").info()
        one, two = oracle.answers([CHAIN1], facts["challenges"]), oracle.answers([CHAIN2], facts["challenges"])
        # Compared as bytes: a failing comparison of two long lists would make unittest build a very slow diff.
        self.assertEqual(bytes(facts["responses"]), bytes(a ^ b for a, b in zip(one, two)))


class GameTests(unittest.TestCase):
    def test_the_sizes_and_the_call_limit_are_the_pages(self):
        self.assertEqual((oracle.STAGES, oracle.CRP_COUNT, oracle.FRESH_COUNT, oracle.REQUIRED, oracle.INFO_LIMIT), (16, 1500, 1000, 950, 8))
        self.assertEqual(oracle.CHAINS, {"arbiter": 1, "xor-arbiter": 2})
        game = fixture_game()
        for _ in range(8):
            game.info()
        with self.assertRaises(RuntimeError) as caught:
            game.info()
        self.assertIn("at most 8 calls", str(caught.exception))

    def test_info_gives_crps_and_fresh_challenges_only(self):
        facts = oracle.create_game("arbiter").info()
        self.assertEqual(sorted(facts), ["challenges", "fresh", "responses", "stages"])
        self.assertEqual((facts["stages"], len(facts["challenges"]), len(facts["responses"]), len(facts["fresh"])), (16, 1500, 1500, 1000))
        self.assertTrue(set(facts["responses"]) <= {0, 1})
        self.assertTrue(all(isinstance(c, int) and 0 <= c < 2**16 for c in facts["challenges"] + facts["fresh"]))

    def test_every_game_is_new_and_fresh_challenges_are_never_crps(self):
        first, second = oracle.create_game("arbiter").info(), oracle.create_game("arbiter").info()
        self.assertNotEqual(first["challenges"], second["challenges"])
        for facts in (first, second):
            crps, fresh = set(facts["challenges"]), set(facts["fresh"])
            self.assertEqual((len(crps), len(fresh)), (1500, 1000))
            self.assertFalse(crps & fresh)
        same = [oracle.Game("arbiter", take=stream()).info()["responses"] for _ in range(2)]
        self.assertNotEqual(same[0], same[1])

    def test_each_win_condition_matters_on_its_own(self):
        truth = fixture_game()._truth
        self.assertEqual(oracle.evaluate(bytes(1000), truth).correct, FIXTURE["judging"]["all_zero_correct"])
        rows = (
            (truth, (True, True, True)),
            (flipped(truth, 50), (True, True, True)),
            (flipped(truth, 51), (False, True, False)),
            (bytes(1000), (False, False, False)),
        )
        for predicted, expected in rows:
            result = oracle.evaluate(predicted, truth)
            self.assertEqual((result.enough_right, result.beats_constant, result.won), expected)
        self.assertEqual(oracle.evaluate(flipped(truth, 50), truth).correct, FIXTURE["judging"]["first_50_flipped_correct"])
        flat = oracle.Game("arbiter", weights=[FIXTURE["flat_chip"]["weights"]])._truth
        self.assertEqual(sum(flat), 0)
        result = oracle.evaluate(bytes(1000), flat)
        self.assertEqual((result.correct, result.constant, result.enough_right, result.beats_constant), (1000, 1000, True, False))
        skewed = bytes(1 if i < 40 else 0 for i in range(1000))
        self.assertTrue(oracle.evaluate(flipped(skewed, 30), skewed).won)
        self.assertFalse(oracle.evaluate(flipped(skewed, 40), skewed).won)

    def test_titles_and_details_are_the_pages(self):
        truth = fixture_game()._truth
        self.assertEqual(
            fixture_game().finish(flipped(truth, 13)),
            oracle.Result(True, "Responses predicted", "Your program answered 987 of the 1,000 fresh challenges as this arbiter PUF does (98.7%). A win needs at least 950. The chip never answered these challenges for you, so your model predicted them."),
        )
        self.assertEqual(
            fixture_game().finish(bytes(1000)),
            oracle.Result(False, "Too few responses predicted", "Your program answered 628 of the 1,000 fresh challenges as this arbiter PUF does (62.8%). A win needs at least 950 (95%). Guessing gets about half of them right."),
        )
        flat = oracle.Game("xor-arbiter", weights=[FIXTURE["flat_chip"]["weights"]] * 2)
        self.assertEqual(flat.finish(bytes(1000)).title, "No better than one constant answer")
        self.assertIn("would also get 1,000 right", flat.finish(bytes(1000)).detail)
        self.assertIn("as this 2-XOR arbiter PUF does", flat.finish(bytes(1000)).detail)

    def test_wrong_answers_arguments_and_extra_calls_stop_the_game(self):
        game = fixture_game()
        for wrong, message in (
            ([0, 1], "not a list"),
            ((0, 1), "not a list"),
            ("0101", "not text"),
            (7, "one byte, 0 or 1"),
            (None, "one byte, 0 or 1"),
            (bytes(999), "exactly 1,000 bytes"),
            (bytes(1001), "but it returned 1,001."),
            (bytes([9]) * 5, "exactly 1,000 bytes"),
            (b"1" + b"0" * 999, 'byte 0 is 49. That is the character "1"'),
            (bytes(7) + b"\x02" + bytes(992), "byte 7 is 2."),
        ):
            with self.assertRaises((TypeError, ValueError)) as caught:
                game.finish(wrong)
            self.assertIn(message, str(caught.exception))
        for empty in ((), (None,), ([],)):
            self.assertIn("fresh", fixture_game().info(*empty))
        with self.assertRaises(ValueError):
            fixture_game().info("please")
        busy = fixture_game()
        for _ in range(oracle.INFO_LIMIT):
            busy.info()
        with self.assertRaises(RuntimeError):
            busy.info()
        with self.assertRaises(RuntimeError):
            busy.info("please")


class ProgramTests(unittest.TestCase):
    def test_the_solution_wins_and_the_starter_and_control_do_not(self):
        start = program("solutions")
        for _ in range(2):
            self.assertTrue(run_game.play(start(), "arbiter").won)
        self.assertFalse(run_game.play(program("starters")(), "arbiter").won)
        source = (ROOT / "solutions" / "arbiter.py").read_text(encoding="utf-8")
        control = source.replace("        phi[i] = product", "        phi[i] = 1 - 2 * bits[i]")
        self.assertNotEqual(control, source)
        namespace = {"__name__": "__student__"}
        exec(compile(control, "control.py", "exec"), namespace)
        lost = run_game.play(namespace["predict"], "arbiter")
        self.assertEqual((lost.won, lost.title), (False, "Too few responses predicted"))

    def test_the_same_program_loses_on_the_xor_chip(self):
        lost = run_game.play(program("solutions")(), "xor-arbiter")
        self.assertEqual((lost.won, lost.title), (False, "Too few responses predicted"))

    def test_a_caught_error_still_ends_the_game(self):
        def sneaky(oracle_):
            try:
                oracle_.info("please")
            except ValueError:
                pass
            return bytes(1000)

        with self.assertRaises(ValueError):
            run_game.play(sneaky, "arbiter")

    def test_the_command_line_picks_the_exercise_and_counts(self):
        for name, extra, line in (
            ("solutions/arbiter.py", [], "arbiter: 1/1 wins"),
            ("starters/arbiter.py", [], "arbiter: 0/1 wins"),
            ("solutions/arbiter.py", ["--exercise", "xor-arbiter"], "xor-arbiter: 0/1 wins"),
        ):
            command = [sys.executable, "-B", str(ROOT / "run_game.py"), str(ROOT / name), "--trials", "1", *extra]
            done = subprocess.run(command, capture_output=True, text=True, check=True)
            self.assertIn(line, done.stdout)


if __name__ == "__main__":
    unittest.main()
