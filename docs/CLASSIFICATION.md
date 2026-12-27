# Move classification and accuracy

Everything on `/analysis` is derived from **real Stockfish searches**. This
document is the contract: what is computed, from what, and what is *not*
computed. The implementation is `src/lib/chess/classify.ts` (pure, no
engine access) so the rules can be read and tested independently of the UI.
The current algorithm version is **2** (`CLASSIFICATION_VERSION`), stored
with every analysis.

Chess.com's classification system is proprietary. This is ChessVerse's own
original, documented system, inspired by chess analysis principles — it does
not claim equivalence with any other site's labels.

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
margin = mover(evalBefore) − mover(secondEvalCp)
```

How much better the engine's best idea is than its runner-up, from the
mover's point of view (≥ 0 by construction). A large margin means the best
move is *unique* — no alternative does substantially the same thing. When a
run has no alternative lines (single-line runs, analyses saved before
version 2), `margin` is unknown and the brilliant/great rules are skipped
entirely rather than guessed.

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

```
loss(White) = evalBefore − evalAfter
loss(Black) = evalAfter − evalBefore
```

Loss is clamped at **0**. The two evaluations come from two different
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
| 6 | loss ≤ 20cp | `excellent` |
| 7 | loss ≤ 50cp | `good` |
| 8 | loss ≤ 100cp | `inaccuracy` |
| 9 | loss ≤ 250cp | `mistake` |
| 10 | loss > 250cp | `blunder` |

`forced` and `book` precede everything: neither blame nor praise can attach
to a move that was obligatory or followed the curated opening.

### Brilliant (`brilliant`, `!!`) — thresholds

All of the following, then one of the two evidence paths:

| Guard | Value | Why |
| --- | --- | --- |
| played move **is** the engine's first choice | — | engine agreement |
| loss ≤ **25cp** | `brilliant.maxLoss` | rules out search drift |
| margin ≥ **60cp** | `brilliant.minMargin` | the idea must be unique |
| evalAfter(mover) ≥ **−200cp** | `brilliant.minEvalAfter` | the position must stay objectively playable |

Evidence path (either):

- **Sound sacrifice**: `sacrificeCp ≥ 200` (`brilliant.minSacrifice`) — the
  engine endorses a materially losing exchange that stays sound.
- **Quiet transformative gain**: the move is **not a capture** and the
  evaluation improves for the mover by ≥ **150cp** (`brilliant.minGain`).
  Quiet brilliants are rare by design: the engine must revise the position
  substantially *after* seeing the move played, while no alternative comes
  close.

### Great (`great`, `!`) — thresholds

Same engine agreement and uniqueness, lighter evidence:

| Guard | Value |
| --- | --- |
| played move is the engine's first choice | — |
| loss ≤ 30cp (`great.maxLoss`) | |
| margin ≥ 40cp (`great.minMargin`) | |

Evidence path (any):

- **Sacrifice**: `sacrificeCp ≥ 100` (`great.minSacrifice`)
- **Gain**: non-capture improving the mover's evaluation by ≥ 100cp
  (`great.minGain`)
- **Save**: evalBefore(mover) ≤ −150cp (`great.saveBefore`) **and**
  evalAfter(mover) ≥ −50cp (`great.saveAfter`) — rescuing a clearly worse
  position

A sacrifice that leaves the mover objectively lost (below
`brilliant.minEvalAfter`) is never brilliant; it can still be great when
the engine uniquely endorses it.

### Honesty rules

- No alternative lines → no margin → **no brilliant, no great**. The label
  is withheld, not approximated.
- A missing label always means "the evidence was not there", never "the
  move was ordinary".
- Every threshold lives in `CLASSIFICATION_THRESHOLDS` and is configurable;
  changing any of them requires bumping `CLASSIFICATION_VERSION`.

## Versioning and re-analysis

Every stored analysis records `classificationVersion`. Analyses written
before versioning existed read as **1** (they predate brilliant/great). The
UI can therefore tell when a stored analysis predates the current rules,
and re-running the analysis overwrites the record with fresh labels —
re-analysis is the deliberate path, silent re-grading never happens.

## Report counts

After a run the Analysis card shows a formatted count of every classification
in canonical order — book, best, great, brilliant, excellent, good,
inaccuracy, mistake, blunder, forced — each with White, Black and Total
columns plus a total row. The counts are computed purely from the analysis
rows by `src/lib/analysis/report.ts`, so the numbers in the report match the
badges shown above every move. Critical moments (positions with `swing ≥ 150cp`)
are retained alongside the counts.

## Accuracy

Per move, with `σ = 60` centipawns:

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
fixture evaluations) and `tests/analysis-rows.test.ts` (end-to-end through
the shared `deriveAnalysis`, including an actual granted `brilliant` and
`great`, and proof they are withheld without MultiPV evidence). Fixtures
stand in for engine output; nothing in the tests pretends Stockfish ran.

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
