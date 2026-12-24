# PUF Gate Python kit

This kit plays the same games as the
[Challenge on the page](https://systemslibrarian.github.io/crypto-lab-puf-gate/#challenge),
on your own computer. You need Python 3.10 or newer. There is nothing to install.

## Start here

1. Open `starters/arbiter.py` and read it. It already turns a challenge into its bits for you.
2. Run it. It answers 0 to every fresh challenge, so it wins no games yet.

   ```sh
   python3 run_game.py starters/arbiter.py
   ```

3. Change the program until it wins.
4. Then run the same program against the second chip:

   ```sh
   python3 run_game.py starters/arbiter.py --exercise xor-arbiter
   ```

On Windows, type `py` instead of `python3`.

## The game

Every game makes a new simulated chip with 16 stages, new random delays and no noise.
Its delay difference is Δ = w · Φ(c), where Φ_i(c) = (1 − 2c_i)(1 − 2c_(i+1)) … (1 − 2c_15)
and Φ_16 = 1. The chip's response is 1 when Δ < 0, and 0 otherwise. You never see w.

`oracle.info()` returns a dictionary. Call it with nothing between the parentheses. It is
free, it returns the same values every time, and you may call it up to 8 times per game.

| Key | What it holds |
| --- | --- |
| `"stages"` | 16 |
| `"challenges"` | a list of 1,500 challenges that the chip answered |
| `"responses"` | a list of the chip's responses to them, each 0 or 1 |
| `"fresh"` | a list of 1,000 fresh challenges |

Each challenge is a whole number from 0 to 65535. Bit i of that number is challenge bit c_i,
so `(c >> i) & 1` gives c_i. No fresh challenge is among the 1,500 that the chip answered.

`predict(oracle)` must return bytes with exactly 1,000 values, one for each fresh challenge, in
the order given. Each value is the number 0 or 1, for example `bytes([1, 0, 0, 1])`.

You win a game when both are true:

1. At least 950 of your 1,000 answers are right (95%).
2. That is more than always giving the more common response would get on these fresh challenges.

A wrong return type, a wrong length, a byte other than 0 or 1, an argument to `info()` or a
ninth call stops the game as an error. It is never counted as a win.

## The two exercises

| Exercise | The chip | Expected result for the worked program (one straight-line rule on Φ(c)) |
| --- | --- | --- |
| `arbiter` | one arbiter chain | wins every game, about 98% to 99% right |
| `xor-arbiter` | two chains on the same challenge, responses XORed | wins no game, usually 50% to 75% right |

The second chip is not secure. A program that learns one straight-line rule on Φ(c) is the
wrong tool for it. The XOR hardening tab on the page learns it with a different model.

`run_game.py` reads the exercise from the file name: `arbiter.py` plays `arbiter`. Add
`--exercise xor-arbiter` to play the second chip. It prints what happened in each game, then
your success rate with a 95% interval. Add `--trials 20` to play more games.

As on the page, your program runs in its own Python process and gets only the methods of the oracle.
The secret values stay in the other process. Your program may use 4 seconds for each game. An error, a
broken rule or more time than that ends the whole run, and the stopped game is not a win and not a loss.

## What is in the kit

- `starters/arbiter.py`: a program for you to finish.
- `solutions/arbiter.py`: one worked answer. Try it yourself first. It wins the first exercise
  and, as expected, loses the second.
- `oracle.py`: the simulated chip and the rules of the game.
- `run_game.py`: plays the games and counts the wins.
- `labkit/separate_process.py`: runs your program in its own process.
- `labkit/`: small helper functions. You do not need to read it.
- `tests/` and `fixtures/`: checks for the kit itself. Run them with
  `python3 -m unittest discover -s tests`.

The chip here is a simulation that follows the delay model exactly. The results say nothing
about a real chip.
