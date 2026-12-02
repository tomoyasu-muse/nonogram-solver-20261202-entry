// Nonogram solver — fresh implementation for make.fun nonogram-solver-01-run-20261202.
//
// Approach: exact line solving by forward/backward placement DP, propagated to a
// fixed point; full probing (try each unknown cell both ways, keep what both
// trials agree on, fix what one trial refutes); depth-first search branching on
// a cell of the most-constrained line, filled first. Work is budgeted by
// counting line solves, never by the wall clock, so two runs agree byte for
// byte. If a puzzle is not finished inside its work budget, the partial grid
// (unknowns as empty) is still written in the required format.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Puzzle parsing
// ---------------------------------------------------------------------------
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  const rows = [];
  const cols = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Line solver. Reusable scratch so the hot loop allocates nothing.
// For one line (cells 0=unknown,1=filled,2=empty) and its clue, writes into
// `out` every cell all fitting placements agree on, and returns false when
// no placement fits at all.
// ---------------------------------------------------------------------------
class LineSolver {
  constructor(maxLen) {
    this.maxLen = maxLen;
    // fwd[j*(L+1)+i], bwd[j*(L+2)+i] sized for the largest line; we use the
    // leading (k+1)*(L+1) / (k+1)*(L+2) entries for the current line.
    this.fwd = new Uint8Array(64 * (maxLen + 1));
    this.bwd = new Uint8Array(64 * (maxLen + 2));
    this.canEmpty = new Uint8Array(maxLen);
    this.fillDiff = new Int32Array(maxLen + 1);
    this.emptyBefore = new Int32Array(maxLen + 1);
    this.filledBefore = new Int32Array(maxLen + 1);
    this.work = 0;
  }

  // Solve `line` (length L) against `clue`; write forced cells into `out`
  // (same length). Returns false on contradiction.
  solve(line, clue, out) {
    this.work++;
    const L = line.length;
    const k = clue.length;
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    eb[0] = 0;
    fb[0] = 0;
    for (let i = 0; i < L; i++) {
      eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
      fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a, b) => eb[b] - eb[a] === 0;
    const noFilled = (a, b) => fb[b] - fb[a] === 0;

    const W1 = L + 1;
    const fwd = this.fwd;
    for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
    // Boundary: no block fits in zero cells (stale values from a previous
    // line would otherwise leak in, since these buffers are reused).
    for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = 0;
        if (fwd[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
        const s = i - len;
        if (!ok && s >= 0 && noEmpty(s, i)) {
          if (j === 1) {
            if (fwd[s] === 1) ok = 1;
          } else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1) {
            ok = 1;
          }
        }
        fwd[base + i] = ok;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;

    const W2 = L + 2;
    const bwd = this.bwd;
    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
    // Boundaries: no block fits past the end of the line.
    for (let j = 0; j < k; j++) {
      bwd[j * W2 + L] = 0;
      bwd[j * W2 + L + 1] = 0;
    }
    bwd[k * W2 + L + 1] = 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W2;
      const next = (j + 1) * W2;
      for (let i = L - 1; i >= 0; i--) {
        let ok = 0;
        if (line[i] !== FILLED && bwd[j * W2 + i + 1] === 1) ok = 1;
        const e = i + len;
        if (!ok && e <= L && noEmpty(i, e)) {
          if (j === k - 1) {
            if (bwd[k * W2 + e] === 1) ok = 1;
          } else if (e < L && line[e] !== FILLED && bwd[next + e + 1] === 1) {
            ok = 1;
          }
        }
        bwd[base + i] = ok;
      }
    }

    const canEmpty = this.canEmpty;
    canEmpty.fill(0, 0, L);
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) continue;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
          canEmpty[c] = 1;
          break;
        }
      }
    }
    const fillDiff = this.fillDiff;
    fillDiff.fill(0, 0, L + 1);
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        let left = 0;
        if (j === 0) left = fwd[s] === 1 ? 1 : 0;
        else if (s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1) left = 1;
        if (!left) continue;
        const e = s + len;
        let right = 0;
        if (j === k - 1) right = bwd[k * W2 + e] === 1 ? 1 : 0;
        else if (e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1) right = 1;
        if (!right) continue;
        fillDiff[s]++;
        fillDiff[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillDiff[c];
      const canFill = run > 0;
      const ce = canEmpty[c] === 1;
      if (!canFill && !ce) return false;
      out[c] = canFill && ce ? UNKNOWN : canFill ? FILLED : EMPTY;
    }
    return true;
  }
}

// ---------------------------------------------------------------------------
// Whole-grid propagation
// ---------------------------------------------------------------------------
class Solver {
  constructor(puzzle) {
    this.p = puzzle;
    const { width: W, height: H } = puzzle;
    this.W = W;
    this.H = H;
    this.ls = new LineSolver(Math.max(W, H));
    this.rowBuf = new Int8Array(W);
    this.rowOut = new Int8Array(W);
    this.colBuf = new Int8Array(H);
    this.colOut = new Int8Array(H);
    // Work budget: counted in line solves, shared by one puzzle's search.
    this.budget = 0;
    this.spent = 0;
    this.aborted = false;
  }

  get work() {
    return this.ls.work;
  }

  // Propagate `grid` in place from the dirty lines. Returns 'solved',
  // 'stuck' or 'contradiction'. Stops early when the work budget is spent.
  propagate(grid, dirtyRows, dirtyCols) {
    const { width: W, height: H, rows, cols } = this.p;
    const ls = this.ls;
    let more = true;
    while (more) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!dirtyRows[y]) continue;
        dirtyRows[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x];
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (this.spent >= this.budget) {
          this.aborted = true;
          return 'stuck';
        }
        this.spent++;
        if (!ls.solve(this.rowBuf, rows[y], this.rowOut)) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) {
            grid[y * W + x] = this.rowOut[x];
            dirtyCols[x] = 1;
            more = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!dirtyCols[x]) continue;
        dirtyCols[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x];
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (this.spent >= this.budget) {
          this.aborted = true;
          return 'stuck';
        }
        this.spent++;
        if (!ls.solve(this.colBuf, cols[x], this.colOut)) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) {
            grid[y * W + x] = this.colOut[y];
            dirtyRows[y] = 1;
            more = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return this.verify(grid) ? 'solved' : 'contradiction';
  }

  verify(grid) {
    const { width: W, height: H, rows, cols } = this.p;
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const clueOf = (cells) => {
      const out = [];
      let run = 0;
      for (const c of cells) {
        if (c === FILLED) run++;
        else if (run > 0) {
          out.push(run);
          run = 0;
        }
      }
      if (run > 0) out.push(run);
      return out;
    };
    for (let y = 0; y < H; y++) {
      if (!same(clueOf(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
    }
    for (let x = 0; x < W; x++) {
      const col = [];
      for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
      if (!same(clueOf(col), cols[x])) return false;
    }
    return true;
  }

  allDirty() {
    return [
      new Uint8Array(this.H).fill(1),
      new Uint8Array(this.W).fill(1),
    ];
  }

  // One trial: copy, set one cell, propagate only its row/column first.
  trial(grid, cell, value) {
    const g = grid.slice();
    g[cell] = value;
    const [dr, dc] = this.allDirty();
    // Narrow the first pass to the changed lines: clear the rest.
    dr.fill(0);
    dc.fill(0);
    dr[(cell / this.W) | 0] = 1;
    dc[cell % this.W] = 1;
    const status = this.propagate(g, dr, dc);
    return { grid: g, status };
  }

  // Probing: for each unknown cell, try both values. A value that
  // contradicts fixes the other; cells both trials agree on are fixed.
  // Repeats until a full pass changes nothing.
  probe(grid) {
    const startSpent = this.spent;
    let status = this.propagate(grid, ...this.allDirty());
    if (status !== 'stuck') return status;
    for (let moved = true; moved && !this.aborted; ) {
      moved = false;
      for (let cell = 0; cell < grid.length && !this.aborted; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        const a = this.trial(grid, cell, FILLED);
        if (a.status === 'solved') {
          grid.set(a.grid);
          return 'solved';
        }
        const b = this.trial(grid, cell, EMPTY);
        if (b.status === 'solved' && a.status === 'contradiction') {
          grid.set(b.grid);
          return 'solved';
        }
        if (a.status === 'contradiction' && b.status === 'contradiction') {
          return 'contradiction';
        }
        let changed = false;
        if (a.status === 'contradiction') {
          grid.set(b.grid);
          changed = true;
        } else if (b.status === 'contradiction') {
          grid.set(a.grid);
          changed = true;
        } else {
          for (let i = 0; i < grid.length; i++) {
            if (
              grid[i] === UNKNOWN &&
              a.grid[i] !== UNKNOWN &&
              a.grid[i] === b.grid[i]
            ) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            const s = this.propagate(grid, ...this.allDirty());
            if (s !== 'stuck') return s;
          }
        }
        if (changed) moved = true;
      }
      // One probing pass that changed nothing still leaves `status` stuck.
      void startSpent;
    }
    return this.aborted ? 'stuck' : 'stuck';
  }

  // Branch cell: first unknown cell of the line (row or column) with the
  // fewest unknown cells.
  branchCell(grid) {
    const { width: W, height: H } = this.p;
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    return best;
  }

  // Depth-first search. `useProbe` turns probing on at this node and below.
  search(grid, depth, useProbe) {
    if (this.aborted) return false;
    const status = useProbe ? this.probe(grid) : this.propagate(grid, ...this.allDirty());
    if (status === 'solved') return true;
    if (status !== 'stuck') return false;
    if (this.aborted) return false;
    const cell = this.branchCell(grid);
    if (cell < 0) return false;
    // Filled first: the planted density is about one half or above.
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      if (this.search(g, depth + 1, useProbe)) {
        grid.set(g);
        return true;
      }
      if (this.aborted) return false;
    }
    return false;
  }

  solve() {
    const grid = new Int8Array(this.W * this.H);
    // Work budget by puzzle size (counted in line solves). Small and medium
    // puzzles are the bankable points and solve in far less than this when
    // they solve at all; the big puzzles burn budget without finishing, so
    // theirs is capped to keep the whole run well inside the wall budget.
    const area = this.W * this.H;
    this.budget = area <= 900 ? 100000 : area <= 2500 ? 200000 : 60000;
    this.spent = 0;
    this.aborted = false;
    const ok = this.search(grid, 0, true);
    return { grid, solved: ok };
  }
}

// ---------------------------------------------------------------------------
// Driver: one run answers every instance under /input, in size order so the
// cheap puzzles are banked first. No clock is read anywhere.
// ---------------------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  return { id, puzzle };
});
// Smallest area first: bank the cheap points before the big puzzles.
puzzles.sort((a, b) => a.puzzle.width * a.puzzle.height - b.puzzle.width * b.puzzle.height);

for (const { id, puzzle } of puzzles) {
  const solver = new Solver(puzzle);
  const { grid } = solver.solve();
  const lines = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) {
      row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    }
    lines.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), lines.join('\n') + '\n');
}
