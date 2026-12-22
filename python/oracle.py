"""The Proof Tally game: a service that gives out totals, and one person's value to find.

Every game invents twelve new salaries and names one person, the target. A value is the salary
in steps of $5,000, from 0 to 50 units. You ask for totals over all twelve people, and for the
same totals with one person's value replaced by zero. Then you return the target's value.

This file is a separate Python version of the game on the page. It uses only the Python standard
library. It leaves out the proofs of Prio3, because every report in this game is honest.
"""

import secrets
from collections import namedtuple

EXERCISES = ("exact-totals", "noisy-totals")
PEOPLE = ("Avery", "Blair", "Cameron", "Devon", "Ellis", "Frankie",
          "Gray", "Harper", "Indigo", "Jordan", "Kai", "Lane")
INFO_LIMIT = 8
EXACT_LIMIT = 2
NOISY_LIMIT = 400

UNIT_DOLLARS = 5_000
LARGEST_UNITS = 50
NOISY_PEOPLE = 6  # the first six people add noise
NOISE_SCALE = 50
NOISE_CAP = 4_096
FIELD = 2**64 - 2**32 + 1  # the shares are numbers below this prime, as in the lab

POSSIBLE_UNITS = {"exact-totals": list(range(LARGEST_UNITS + 1)), "noisy-totals": [0, LARGEST_UNITS]}

Case = namedtuple("Case", "salaries target")
Result = namedtuple("Result", "won title detail")


def units_of(salary):
    """A salary above $250,000 counts as $250,000. Then it is rounded down to steps of $5,000."""
    return min(max(salary, 0), LARGEST_UNITS * UNIT_DOLLARS) // UNIT_DOLLARS


def exact_total(values):
    """Split every value into two random-looking shares, as in the lab, and add each side alone."""
    first = [secrets.randbelow(FIELD) for _ in values]
    second = [(value - share) % FIELD for value, share in zip(values, first)]
    return (sum(first) + sum(second)) % FIELD


# The noise. These are Algorithms 1 and 2 of Canonne, Kamath and Steinke, with whole numbers only.
# `read(n)` gives n random bytes.


def uniform_below(limit, read):
    """A whole number from 0 to limit - 1, all equally likely. A number that is too large is drawn again."""
    bits = (limit - 1).bit_length()
    while True:
        number = int.from_bytes(read((bits + 7) // 8), "big") & ((1 << bits) - 1)
        if number < limit:
            return number


def chance(part, whole, read):
    """True with probability part / whole."""
    if part in (0, whole):
        return part == whole
    return uniform_below(whole, read) < part


def exp_chance(part, whole, read):
    """True with probability e^(-part / whole), for a part from 0 to whole."""
    step = 1
    while chance(part, whole * step, read):
        step += 1
    return step % 2 == 1


def noise_of_one_person(read=secrets.token_bytes):
    """With probability 1/10 nothing, otherwise a discrete Laplace number with scale 50."""
    if not chance(9, 10, read):
        return 0
    while True:
        rest = uniform_below(NOISE_SCALE, read)
        if not exp_chance(rest, NOISE_SCALE, read):
            continue
        whole = 0
        while exp_chance(1, 1, read):
            whole += 1
        size = rest + NOISE_SCALE * whole
        negative = chance(1, 2, read)
        if negative and size == 0:
            continue
        if size > NOISE_CAP:
            raise RuntimeError("one person's noise was above the lab's cap, so this release was stopped: run your program again")
        return -size if negative else size


def noisy_total(values, read=secrets.token_bytes):
    """One release: the exact total plus the noise of the first six people."""
    return sum(values) + sum(noise_of_one_person(read) for _ in range(NOISY_PEOPLE))


def draw_case(exercise):
    """Twelve new salaries and a new target. Each value from 0 to 50 units is equally likely."""
    target = secrets.choice(PEOPLE)
    salaries = {name: secrets.randbelow((LARGEST_UNITS + 1) * UNIT_DOLLARS) for name in PEOPLE}
    if exercise == "noisy-totals":
        # Under noise, only the largest change that one person can make is within reach.
        salaries[target] = secrets.choice(POSSIBLE_UNITS[exercise]) * UNIT_DOLLARS
    return Case(salaries, target)


def judge(answer, case, exercise):
    """Compare one answer with the target's value and say what happened."""
    target, units = case.target, units_of(case.salaries[case.target])
    if answer == units:
        return Result(True, "Right value", f"{target}'s value is {units} units (${units * UNIT_DOLLARS:,}), and you returned {answer}")
    if answer not in POSSIBLE_UNITS[exercise]:
        allowed = f"a whole number from 0 to {LARGEST_UNITS}" if exercise == "exact-totals" else f"0 or {LARGEST_UNITS}"
        return Result(False, "Not a possible value", f"{target}'s value is {allowed}, in units of ${UNIT_DOLLARS:,}; you returned {answer}")
    return Result(False, "Wrong value", f"{target}'s value is {units} units, and you returned {answer}")


def _as_page(arguments):
    """The page sends one argument as itself and several arguments as one list."""
    return arguments[0] if len(arguments) == 1 else list(arguments)


def _is_empty(value):
    return value is None or (isinstance(value, (list, tuple)) and len(value) == 0)


def _whole_number(value):
    """Return the number, or None. The page cannot tell 23.0 from 23, so both are fine here."""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    if isinstance(value, bool) or not isinstance(value, int) or abs(value) > 2**53 - 1:
        return None
    return value


def _read_name(value):
    """No name, None and an empty list all mean: replace nobody."""
    if _is_empty(value):
        return None
    if isinstance(value, str) and value in PEOPLE:
        return value
    raise ValueError('the person to replace must be one of the names in oracle.info()["people"], written as text')


class _Game:
    """The parts that both exercises share. Your program receives this object as `oracle`."""

    def __init__(self, exercise, case=None, read=secrets.token_bytes):
        self._exercise = exercise
        self._case = case or draw_case(exercise)
        self._read = read
        self._info_calls = 0
        self._used = 0

    def _values(self, replaced):
        """Everyone's value in units. A replaced person stays in the list with the value zero."""
        return [0 if name == replaced else units_of(self._case.salaries[name]) for name in PEOPLE]

    def info(self, *arguments):
        """The names of the twelve people, the target, and the values that the target can have."""
        self._info_calls += 1
        if self._info_calls > INFO_LIMIT:
            raise RuntimeError(f"this game allows at most {INFO_LIMIT} calls to info()")
        if not _is_empty(_as_page(arguments)):
            raise ValueError("call oracle.info() with nothing between the parentheses")
        return {"people": list(PEOPLE), "target": self._case.target, "possible_units": list(POSSIBLE_UNITS[self._exercise])}

    def finish(self, answer):
        number = _whole_number(answer)
        if number is None:
            if self._exercise == "noisy-totals":
                values = f"0 or {LARGEST_UNITS}"
            else:  # rounding helps only where every whole number from 0 to 50 is possible
                values = "for example 23. Use round(...) to turn 22.8 into 23" if isinstance(answer, float) else "for example 23"
            raise TypeError(f"recover(oracle) must return one whole number (int): the target's value in units, {values}")
        return judge(number, self._case, self._exercise)


class ExactGame(_Game):
    def exact_total(self, *arguments):
        """The exact total. With a name, this person's value is replaced by zero."""
        self._used += 1
        if self._used > EXACT_LIMIT:
            raise RuntimeError(f"over budget: this game allows {EXACT_LIMIT} exact totals, and your program asked for number {self._used}")
        return exact_total(self._values(_read_name(_as_page(arguments))))


class NoisyGame(_Game):
    def noisy_totals(self, *arguments):
        """A list of `count` noisy totals. With a name, this person's value is replaced by zero."""
        sent = _as_page(arguments)
        sent = list(sent) if isinstance(sent, (list, tuple)) else [sent]
        if len(sent) > 2:
            raise ValueError("oracle.noisy_totals(count, name) takes a count and at most one name")
        count = _whole_number(sent[0]) if sent else None
        if count is None or not 1 <= count <= NOISY_LIMIT:
            raise ValueError(f"the count in oracle.noisy_totals(count, name) must be a whole number from 1 to {NOISY_LIMIT}")
        values = self._values(_read_name(sent[1] if len(sent) == 2 else None))
        self._used += count
        if self._used > NOISY_LIMIT:
            raise RuntimeError(f"over budget: this game allows {NOISY_LIMIT} noisy totals, and this call brings your total to {self._used}")
        return [noisy_total(values, self._read) for _ in range(count)]


def create_game(exercise, **fixed):
    """One fresh game. The tests pass fixed salaries or fixed random bytes; real games never do."""
    if exercise not in EXERCISES:
        raise ValueError(f"choose one of: {', '.join(EXERCISES)}")
    return (ExactGame if exercise == "exact-totals" else NoisyGame)(exercise, **fixed)
