# Move classification and accuracy

Everything on `/analysis` is derived from **real Stockfish searches**. This
document is the contract: what is computed, from what, and what is *not*
computed. The implementation is `src/lib/chess/classify.ts` (pure, no
engine access) so the rules can be read and tested independently of the UI.
The current algorithm version is **3** (`CLASSIFICATION_VERSION`), stored
with every analysis.

Chess.com's classification system is proprietary. This is ChessVerse's own
original, documented system, inspired by chess analysis principles — it does
not claim equivalence with any other site's labels.

## What changed in version 3

- Ordinary move labels are graded by **win-probability loss** (percentage
  points of winning chances) instead of raw centipawn loss. Centipawn loss is
  still recorded for display and the accuracy estimate.
- **Brilliant** now requires a real, measurable material sacrifice. The v2
  "quiet transformative gain" path was removed — it produced false
  brilliants on ordinary engine-agreed moves.
- **Great** no longer has a generic "clear evaluation gain" path. It requires
  either a smaller sacrifice or a genuine save from a worse position, and a
  stricter MultiPV uniqueness margin (**100cp**, up from 40cp).
- Brilliant requires **150cp** of uniqueness margin (up from 60cp) and a
  win-probability loss of at most **2pp** (instead of 25cp raw).
- MultiPV alternative lines are only compared when they were reported at the
  **same search depth** as the primary evaluation. Stale shallower lines are
  filtered out in both `stockfish.ts` (at `bestmove`) and `rows.ts` (before
  deriving the margin), and margins are clamped at 0.
- The curated opening book was expanded and every line is validated as legal,
  canonical SAN by `tests/openings.test.ts`.

## Inputs

Each run searches every position of the game with **MultiPV = 3**, so for
every ply we hold:

| Value | Meaning |
| --- | --- |
| `evalBefore` | evaluation of the position **before** the move, centipawns from White's perspective |
| `evalAfter` | evaluation of the position **after** the move, same convention |
| `bestSan` | the engine's first choice in the position before the move (UCI → SAN through chess.js) |
| `secondEvalCp` | evaluation of the engine's **second-best line** in the position before the move, same convention |
| `sacrificeCp` | net material the mover gave up across the move and the opponent's real reply (centipawns) |
| `legalMoveCount` | legal moves available to the player before the move |
| `bookPlyLimit` | plies covered by the identified opening (longest prefix match in the curated table) |

`evalBefore` of ply *n+1* **is** `evalAfter` of ply *n* — each position is
searched exactly once, so consecutive plies cannot disagree.

All evaluations are **White-perspective** centipawns, with mate scores
mapped monotonically to ±(10000 − 10n) so ordering comparisons stay
correct across mates. Loss and margins are converted to the mover's
perspective (`moverEval`) before any rule reads them.

### Uniqueness (`marginCp`)

```
margin = max(0, mover(evalBefore) − mover(secondEvalCp))
```

How much better the engine's best idea is than its runner-up, from the
mover's point of view. A large margin means the best move is *unique* — no
alternative does substantially the same thing. Only alternatives reported at
the same final depth as the primary line are used; if no comparable
alternative line exists (single-line runs, analyses saved before version 2,
or a stale shallower MultiPV line), `margin` is unknown and the
brilliant/great rules are skipped entirely rather than guessed.

### Sacrifice (`sacrificeCp`)

Measured from the real boards: the FEN before the move and the FEN after
the opponent's **actual** reply (a sacrifice only materialises once the
exchange completes — `Qxh7+ Kxh7` reads as −queen only two plies in):

```
ownDelta      = mover material after − mover material before
opponentDelta = opponent material after − opponent material before
sacrifice     = max(0, opponentDelta − ownDelta)
```

This is the *net* material the exchange left the mover without: an even
trade reads 0 (never a sacrifice), a bishop-for-pawn gift reads 200, a
queen gift reads 800. The final move of a game has no reply, so its
sacrifice path stays closed. Promotions, captures and en-passant fall out
of the FENs themselves — nothing is estimated.

## Loss

### Centipawn loss (display and accuracy)

```
cpLoss(White) = max(0, evalBefore − evalAfter)
cpLoss(Black) = max(0, evalAfter − evalBefore)
```

### Win-probability loss (classification)

```
winProbability(cp) = 100 / (1 + exp(−0.00368208 · cp))
winLoss = max(0, winProbability(mover(evalBefore)) − winProbability(mover(evalAfter)))
```

`cp` is from the mover's point of view and is clamped before the exponential
so mate-mapped scores saturate near 0 and 100 rather than overflowing.
Reference points: 0cp = 50.0%, +100cp ≈ 59.1%, +300cp ≈ 75.1%, +500cp ≈
86.3%, −100cp ≈ 40.9%. Because the curve saturates, the same centipawn drop
costs much less when the position is already decided: dropping +9 to +6 is a
250cp swing but only about 2.2 win-probability points.

Both losses are clamped at **0**. The two evaluations come from two different
searches, so a move can occasionally appear to "gain" a few centipawns; that
is search noise, not a bonus, and it must not cancel out a real mistake
elsewhere in the same game.

## Labels

Rules are applied in this order — the first match wins:

| # | Condition | Label |
| --- | --- | --- |
| 1 | the player had exactly one legal move | `forced` |
| 2 | ply lies inside the identified opening prefix | `book` |
| 3 | brilliant evidence (below) | `brilliant` `!!` |
| 4 | great evidence (below) | `great` `!` |
| 5 | the played move **is** the engine's first choice | `best` |
| 6 | win-probability loss ≤ 2pp | `excellent` |
| 7 | win-probability loss ≤ 5pp | `good` |
| 8 | win-probability loss ≤ 10pp | `inaccuracy` |
| 9 | win-probability loss ≤ 20pp | `mistake` |
| 10 | win-probability loss > 20pp | `blunder` |

`forced` and `book` precede everything: neither blame nor praise can attach
to a move that was obligatory or followed the curated opening.

### Brilliant (`brilliant`, `!!`) — thresholds

All of the following must hold:

| Guard | Value | Why |
| --- | --- | --- |
| played move **is** the engine's first choice | — | engine agreement |
| win-probability loss ≤ **2pp** | `brilliant.maxWinLoss` | rules out search drift |
| margin ≥ **150cp** | `brilliant.minMargin` | the idea must be unique |
| `sacrificeCp` ≥ **200cp** | `brilliant.minSacrifice` | a real, measurable material sacrifice |
| evalAfter(mover) ≥ **−200cp** | `brilliant.minEvalAfter` | the position must stay objectively playable |

There is no quiet-gain path: without a measured sacrifice, a move cannot be
brilliant no matter how large its evaluation gain or uniqueness margin.

### Great (`great`, `!`) — thresholds

Same engine agreement, lighter evidence:

| Guard | Value |
| --- | --- |
| played move is the engine's first choice | — |
| win-probability loss ≤ **2.5pp** (`great.maxWinLoss`) | |
| margin ≥ **100cp** (`great.minMargin`) | |

Evidence path (any):

- **Sacrifice**: `sacrificeCp ≥ 100cp` (`great.minSacrifice`)
- **Save**: `winProbability(evalBefore(mover)) ≤ 40` (`great.saveBeforeWin`)
  **and** `winProbability(evalAfter(mover)) ≥ 45` (`great.saveAfterWin`) —
  rescuing a clearly worse position into at least an equal fight.

A sacrifice that leaves the mover objectively lost (below
`brilliant.minEvalAfter`) is never brilliant; it can still be great when
the engine uniquely endorses it. A generic "evaluation went up" heuristic is
deliberately not a path to Great.

### Honesty rules

- No comparable alternative lines → no margin → **no brilliant, no great**.
  The label is withheld, not approximated.
- A missing label always means "the evidence was not there", never "the
  move was ordinary".
- Every threshold lives in `CLASSIFICATION_THRESHOLDS` and is configurable;
  changing any of them requires bumping `CLASSIFICATION_VERSION`.

## Versioning and re-analysis

Every stored analysis records `classificationVersion`. Analyses written
before versioning existed read as **1** (they predate brilliant/great), v2
analyses keep their stored v2 labels until re-run, and new runs record **3**.
The UI can therefore tell when a stored analysis predates the current rules,
and re-running the analysis overwrites the record with fresh labels —
re-analysis is the deliberate path, silent re-grading never happens.

## Opening book

`src/lib/chess/openings.ts` is a curated SAN-prefix book covering the common
open lines (Ruy Lopez, Italian, Scotch, King's Gambit, Caro-Kann, Sicilian
main systems, French, Scandinavian, Pirc/Modern, Alekhine, Queen's Gambit
complex, London System, Réti/English, Benoni/Benko and more). When no entry
matches, identification honestly returns `undefined` rather than guessing.
`tests/openings.test.ts` replays every entry through chess.js and asserts
that each move is legal and already in canonical SAN (including `+`/`#`),
and that move sequences are unique. The book is coverage for the `book`
label, not a claim to be a complete ECO database.

## Report counts

After a run the Analysis card shows a formatted count of every classification
in canonical order — book, best, great, brilliant, excellent, good,
inaccuracy, mistake, blunder, forced — each with White, Black and Total
columns plus a total row. The counts are computed purely from the analysis
rows by `src/lib/analysis/report.ts`, so the numbers in the report match the
badges shown above every move. Critical moments (positions with `swing ≥ 150cp`)
are retained alongside the counts.

## Accuracy

Per move, with `σ = 60` centipawns (the estimate is unchanged in v3 and
still uses centipawn loss, not win-probability loss):

```
score(move) = 100 · exp(−½ · (loss / 60)²)
accuracy(side) = mean(score(move) for that side's moves)
```

| loss | score |
| --- | --- |
| 0cp | 100.0 |
| 30cp | 88.2 |
| 60cp | 60.7 |
| 100cp | 24.9 |
| 150cp | 3.0 |
| 250cp | 0.03 |

This is ChessVerse's own estimate, rounded to one decimal. It is **not** a
published metric and is labelled as an estimate in the UI.

## Critical positions

A ply is flagged when `|evalAfter − evalBefore| ≥ 150` centipawns (White's
perspective). The stored `swing` is signed in White's perspective: positive
means the position improved for White.

## Tests

`npm test` runs `tests/classify.test.ts` (rule-level, real positions with
fixture evaluations, including the win-probability curve and threshold
boundaries), `tests/analysis-rows.test.ts` (end-to-end through the shared
`deriveAnalysis`, including an actual granted `brilliant` and `great`,
stale-depth filtering, and proof they are withheld without MultiPV evidence),
and `tests/openings.test.ts` (book legality/SAN validation). Fixtures stand
in for engine output; nothing in the tests pretends Stockfish ran.

## Engine and settings

- Engine: Stockfish 19 (lite, single-threaded WASM) from the `stockfish`
  npm package, unmodified, run in a Web Worker over UCI (D2).
- `engineName` / `engineVersion` in a stored analysis are read from the
  engine's own `id name` / `id author` replies, never hardcoded.
- Depth is chosen by the user per run and stored with the analysis; every
  label records the depth it was computed at. MultiPV is fixed at 3 for
  classification runs so margins are comparable across positions.
- The lite build uses a smaller neural network than full Stockfish: it is
  far stronger than any human, but its evaluations are not identical to the
  full engine's, and deeper searches still change some labels. Re-running
  at a higher depth may reclassify moves, which is why the stored analysis
  records its depth and re-analysis overwrites.
- MultiPV handling: `stockfish.ts` keeps only lines at the primary line's
  final depth when `bestmove` arrives; `rows.ts` additionally ignores
  alternative lines whose depth differs from the position's primary eval.
