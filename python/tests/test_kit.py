"""Checks for the take-home kit. Run from this folder's parent: python3 -m unittest discover -s tests"""

import json
import math
import random
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

import oracle  # noqa: E402
import run_game  # noqa: E402

FIXTURE = json.loads((ROOT / "fixtures" / "tally-difference.json").read_text(encoding="utf-8"))
PAYROLL = oracle.Case({person["name"]: person["salary_dollars"] for person in FIXTURE["people"]}, FIXTURE["target"])
FILES = {"exact-totals": "exact_totals.py", "noisy-totals": "noisy_totals.py"}


def reader(*texts):
    """Give out fixed random bytes in order. The list `left` shows what was not used."""
    left = list(bytes.fromhex("".join(texts)))

    def read(count):
        if count > len(left):
            raise AssertionError("no random bytes left")
        taken = bytes(left[:count])
        del left[:count]
        return taken

    return read, left


def predicted_success(draws, totals, others_unknown=False):
    """How often averaging is right, with `draws` noises over `totals` totals of each kind (Fourier sum, exact distribution).

    An attack that uses no replaced total also carries the eleven other values, each from 0 to 50 and equally likely.
    """
    size, q = 1 << (19 if others_unknown else 16), math.exp(-1 / oracle.NOISE_SCALE)

    def within(limit):
        total = 0.0
        for step in range(size):
            one = 0.1 + 0.9 * (1 - q) ** 2 / (1 - 2 * q * math.cos(2 * math.pi * step / size) + q * q)
            angle = math.pi * step / size
            power = one ** draws
            if power < 1e-30:
                continue
            turn = totals * step % size
            if others_unknown and turn:
                power *= (math.sin(51 * math.pi * turn / size) / (51 * math.sin(math.pi * turn / size))) ** 11
            total += power * (math.sin((2 * limit + 1) * angle) / math.sin(angle) if step else 2 * limit + 1)
        return total / size

    return 0.5 + (within(25 * totals) + within(25 * totals - 1)) / 4


class TotalsTests(unittest.TestCase):
    def test_exact_totals_are_the_ones_worked_out_by_hand(self):
        for row in FIXTURE["people"] + FIXTURE["salary_steps"]:
            self.assertEqual(oracle.units_of(row["salary_dollars"]), row["units"])
        game = oracle.create_game("exact-totals", case=PAYROLL)
        self.assertEqual((game.exact_total(), game.exact_total("Lane")), (FIXTURE["exact_total_full"], FIXTURE["exact_total_without_target"]))
        self.assertEqual(oracle.create_game("exact-totals", case=PAYROLL).exact_total("Avery"), FIXTURE["exact_total_full"] - 16)

    def test_noise_from_fixed_bytes_is_the_noise_worked_out_by_hand(self):
        for row in FIXTURE["noisy_totals"]:
            read, left = reader(row["random_bytes_hex"])
            self.assertEqual([oracle.noise_of_one_person(read) for _ in range(6)], row["noise"])
            self.assertEqual(left, [])
            read, left = reader(row["random_bytes_hex"])
            game = oracle.create_game("noisy-totals", case=PAYROLL, read=read)
            self.assertEqual(game.noisy_totals(1, row["replaced"]), [row["total"]])
        with self.assertRaisesRegex(RuntimeError, "above the lab's cap"):
            oracle.noise_of_one_person(reader(FIXTURE["above_the_cap_bytes_hex"])[0])

    def test_the_success_rates_follow_from_the_noise(self):
        q = math.exp(-1 / 50)
        active = 0.9 * (1 - q) / (1 + q)
        expected = FIXTURE["noise_of_one_person"]
        self.assertAlmostEqual(0.1 + active, expected["probability_of_0"], 11)
        self.assertAlmostEqual(active * q, expected["probability_of_1"], 11)
        self.assertAlmostEqual(0.9 * 2 * q / (1 - q) ** 2, expected["variance"], 5)
        for row in FIXTURE["averaging_attack"]:
            self.assertAlmostEqual(predicted_success(2 * oracle.NOISY_PEOPLE * row["pairs"], row["pairs"]), row["success"], 7)
        row = FIXTURE["full_totals_only"]
        self.assertAlmostEqual(predicted_success(oracle.NOISY_PEOPLE * row["totals"], row["totals"], others_unknown=True), row["success"], 7)
        # The kit's own noise has this variance. The bytes are fixed, so this test never depends on luck.
        source = random.Random(2026)
        squares = [oracle.noise_of_one_person(source.randbytes) ** 2 for _ in range(20_000)]
        self.assertAlmostEqual(sum(squares) / len(squares) / expected["variance"], 1, delta=0.08)


class GameTests(unittest.TestCase):
    def test_only_the_value_of_the_target_wins(self):
        def title(exercise, answer, target="Lane"):
            return oracle.judge(answer, oracle.Case(PAYROLL.salaries, target), exercise).title

        for exercise in oracle.EXERCISES:
            self.assertEqual(title(exercise, 50), "Right value")
            self.assertEqual(title(exercise, 0), "Wrong value")
            self.assertEqual(title(exercise, 250_000), "Not a possible value")
        self.assertEqual(title("exact-totals", 49), "Wrong value")
        self.assertEqual(title("noisy-totals", 49), "Not a possible value")
        self.assertEqual(title("exact-totals", 16, target="Avery"), "Right value")

    def test_info_names_the_target_and_every_game_is_new(self):
        for exercise, possible in (("exact-totals", list(range(51))), ("noisy-totals", [0, 50])):
            self.assertEqual(
                oracle.create_game(exercise, case=PAYROLL).info(),
                {"people": [person["name"] for person in FIXTURE["people"]], "target": "Lane", "possible_units": possible},
            )
            cases = [oracle.draw_case(exercise) for _ in range(200)]
            self.assertEqual({case.target for case in cases}, set(oracle.PEOPLE))
            self.assertEqual(len({tuple(case.salaries.values()) for case in cases}), 200)
            self.assertTrue({oracle.units_of(case.salaries[case.target]) for case in cases} <= set(possible))
            self.assertEqual({oracle.units_of(salary) for case in cases for salary in case.salaries.values()}, set(range(51)))
        self.assertGreater(len(set(oracle.create_game("noisy-totals").noisy_totals(50))), 10)

    def test_wrong_answers_and_arguments_stop_the_game(self):
        for wrong in (None, "23", b"\x17", True, 22.8, [23], {"value": 23}, 1e300):
            with self.assertRaisesRegex(TypeError, "one whole number"):
                oracle.create_game("exact-totals", case=PAYROLL).finish(wrong)
        for wrong in (48.6, "50", False):
            with self.assertRaisesRegex(TypeError, "in units, 0 or 50$"):
                oracle.create_game("noisy-totals", case=PAYROLL).finish(wrong)
        self.assertTrue(oracle.create_game("exact-totals", case=PAYROLL).finish(50.0).won)

        def refused(exercise, method, *arguments):
            with self.assertRaises(ValueError, msg=arguments):
                getattr(oracle.create_game(exercise, case=PAYROLL), method)(*arguments)

        refused("exact-totals", "info", "Lane")
        for arguments in (("lane",), ("",), (11,), (["Lane"],), ([[]],), (b"",), ("Lane", "Kai")):
            refused("exact-totals", "exact_total", *arguments)
        for arguments in ((), (0,), (401,), (1.5,), ("5",), (True,), (None,), (None, "Lane"), (b"\x05",), (1, "Nobody"), (1, "Lane", "Kai")):
            refused("noisy-totals", "noisy_totals", *arguments)

    def test_arguments_mean_the_same_as_on_the_page(self):
        for nobody in ((), (None,), ([],)):
            self.assertEqual(oracle.create_game("exact-totals", case=PAYROLL).exact_total(*nobody), FIXTURE["exact_total_full"])
        row = FIXTURE["noisy_totals"][1]
        for arguments in ((1, "Lane"), (1.0, "Lane"), ([1, "Lane"],)):
            game = oracle.create_game("noisy-totals", case=PAYROLL, read=reader(row["random_bytes_hex"])[0])
            self.assertEqual(game.noisy_totals(*arguments), [row["total"]])

    def test_the_limits_are_the_same_as_on_the_page(self):
        exact = oracle.create_game("exact-totals", case=PAYROLL)
        for _ in range(2):
            exact.exact_total()
        with self.assertRaisesRegex(RuntimeError, "allows 2 exact totals"):
            exact.exact_total()
        noisy = oracle.create_game("noisy-totals", case=PAYROLL)
        self.assertEqual((len(noisy.noisy_totals(399)), len(noisy.noisy_totals(1))), (399, 1))
        with self.assertRaisesRegex(RuntimeError, "allows 400 noisy totals"):
            noisy.noisy_totals(1)
        for _ in range(8):
            noisy.info()
        with self.assertRaisesRegex(RuntimeError, "at most 8 calls"):
            noisy.info()


class ProgramTests(unittest.TestCase):
    def wins(self, source, exercise, games):
        """Count the wins of one program without printing what it prints."""
        code = compile(source, exercise, "exec")
        count = 0
        for _ in range(games):
            names = {"print": lambda *_: None}
            exec(code, names)
            count += run_game.play(names["recover"], exercise).won
        return count

    def test_exact_totals_give_the_value_away_and_the_subtraction_is_needed(self):
        solution = (ROOT / "solutions" / "exact_totals.py").read_text(encoding="utf-8")
        control = solution.replace("return full - replaced", "return replaced")
        self.assertNotEqual(solution, control)
        self.assertEqual(self.wins(solution, "exact-totals", 200), 200)
        self.assertEqual(self.wins(control, "exact-totals", 200), 0)

    def test_noise_lowers_the_success_and_averaging_raises_it_again(self):
        solution = (ROOT / "solutions" / "noisy_totals.py").read_text(encoding="utf-8")
        control = solution.replace("PAIRS = 200", "PAIRS = 1")
        self.assertNotEqual(solution, control)
        # 100 games: 93.6 wins are expected with 200 pairs, and 54.5 with one pair. Each of these
        # two lines fails in about 1 of a million runs.
        self.assertGreaterEqual(self.wins(solution, "noisy-totals", 100), 80)
        self.assertLess(self.wins(control, "noisy-totals", 100), 80)

    def test_the_command_line_picks_the_exercise_and_counts(self):
        for folder, name, line in (
            ("solutions", "exact_totals.py", "exact-totals: 2/2 wins"),
            ("starters", "exact_totals.py", "exact-totals: 0/2 wins"),
            ("solutions", "noisy_totals.py", "noisy-totals: "),
            ("starters", "noisy_totals.py", "noisy-totals: "),
        ):
            command = [sys.executable, "-B", str(ROOT / "run_game.py"), str(ROOT / folder / name), "--trials", "2"]
            done = subprocess.run(command, capture_output=True, text=True, check=True)
            self.assertIn(line, done.stdout)


if __name__ == "__main__":
    unittest.main()
