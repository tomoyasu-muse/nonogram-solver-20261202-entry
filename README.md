# Nonogram solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/tomoyasu-muse/nonogram-solver-20261202-entry/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/tomoyasu-muse/nonogram-solver-20261202-entry/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver in one TypeScript file, written for the
[make.fun bounty nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202).

Exact line solving by forward/backward placement DP, propagated to a fixed
point; full probing (each unknown cell tried both ways, keeping what both
trials agree on); depth-first search branching on a cell of the
most-constrained line, filled first. Work is budgeted by counting line
solves, never by the wall clock, so two runs agree byte for byte. No
randomness, no model calls, no network.
