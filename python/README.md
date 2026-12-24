# Proof Tally Python kit

This kit plays the same games as the
[Challenge on the page](https://systemslibrarian.github.io/crypto-lab-proof-tally/#challenge),
on your own computer. You need Python 3.10 or newer. There is nothing to install.

## Start here

1. Open `starters/exact_totals.py` and read it. It asks for one total and prints it.
2. Run it. It returns the total of all twelve people, so it wins no games yet.

   ```sh
   python3 run_game.py starters/exact_totals.py
   ```

3. Change the program until it wins. Then do the same with `starters/noisy_totals.py`.

On Windows, type `py` instead of `python3`.

## The two exercises

Every game invents twelve new salaries and names one person, the target. A salary above $250,000
counts as $250,000. Then it is rounded down to steps of $5,000. So a value is a whole number from
0 to 50 units. Your program must return the target's value.

| File | What the program can ask for | The target's value | Limit per game |
| --- | --- | --- | --- |
| `exact_totals.py` | `oracle.exact_total()` or `oracle.exact_total(name)` | 0 to 50 | 2 totals |
| `noisy_totals.py` | `oracle.noisy_totals(count)` or `oracle.noisy_totals(count, name)` | 0 or 50 | 400 totals |

Without a name you get full totals, of all twelve people. With a name you get replaced totals: the value
of this person is replaced by zero. `oracle.info()` gives the names of the people, the target and the values that the target can
have. You may call it up to 8 times.

In the second exercise, six of the twelve people add random noise to their value, and every total has new noise.
Even a good program loses some of these games, so play many of them:

```sh
python3 run_game.py starters/noisy_totals.py --trials 100
```

With up to 20 games, `run_game.py` prints what happened in each game. At the end it always prints your
success rate and a 95% interval, a range that very probably contains the true rate.

As on the page, your program runs in its own Python process and gets only the methods of the oracle.
The secret values stay in the other process. Your program may use 4 seconds for each game. An error, a
broken rule or more time than that ends the whole run, and the stopped game is not a win and not a loss.

## What is in the kit

- `starters/`: programs for you to finish.
- `solutions/`: one worked solution for each exercise. Try it yourself first.
- `oracle.py`: the salaries, the totals, the noise and the rules of the game.
- `run_game.py`: plays the games and counts the wins.
- `labkit/separate_process.py`: runs your program in its own process.
- `labkit/`: small helper functions. You do not need to read it.
- `tests/` and `fixtures/`: checks for the kit itself. Run them with
  `python3 -m unittest discover -s tests`.

The page computes the exact totals with real Prio3Sum reports. The kit leaves out the proofs, because
every report in this game is honest. It is teaching code. Do not use it to protect real data.
