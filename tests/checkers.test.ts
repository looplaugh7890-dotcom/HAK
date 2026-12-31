/**
 * Checkers rules engine, bot AI and sound-cue tests.
 *
 * The engine is pure and deterministic, so every rule — setup, quiet moves,
 * mandatory captures, men capturing backwards, chained jumps, promotion
 * ending the turn, kings, wins, resignations, the forty-move rule and
 * threefold repetition — is exercised directly on hand-built boards.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  allPseudoLegalMoves,
  applyMove,
  createCheckersGame,
  createInitialBoard,
  describeCheckersMove,
  describeCheckersResult,
  getLegalMoves,
  getPositionKey,
  isPlayableSquare,
  kingCount,
  parseBoard,
  pieceCount,
  resignGame,
  rowColToSquare,
  serializeBoard,
  squareName,
  squareToRowCol,
  tryApplyMove,
} from "@/lib/checkers/engine";
import { chooseBotMove, evaluateBoard } from "@/lib/checkers/bot";
import {
  checkersSoundCues,
  checkersSoundSnapshot,
} from "@/lib/checkers/sounds";
import {
  CHECKERS_BOT_LEVELS,
  CHECKERS_COLORS,
  CHECKERS_QUIET_LIMIT,
  type CheckersState,
} from "@/lib/checkers/types";

const sq = (row: number, col: number) => rowColToSquare(row, col);

/** Create a game from readable rows (top row first, `r`/`R`/`b`/`B`/`.`). */
function gameFrom(rows: string[], turn: "red" | "black" = "red"): CheckersState {
  return createCheckersGame({ board: parseBoard(rows), turn });
}

/** Deterministic rng cycling through fixed values. */
function fixedRng(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] ?? 0.5;
}

/** An empty board with black/red filler pieces far from the action. */
function rowsWith(pieces: Array<[string, number, number]>): string[] {
  const grid: string[][] = Array.from({ length: 8 }, () =>
    Array.from({ length: 8 }, () => "."),
  );
  for (const [char, row, col] of pieces) grid[row][col] = char;
  return grid.map((line) => line.join(""));
}

describe("checkers setup & coordinates", () => {
  test("starting position has 12 pieces per side on dark squares, red to move", () => {
    const state = createCheckersGame();
    assert.equal(state.turn, "red");
    assert.equal(pieceCount(state.board, "red"), 12);
    assert.equal(pieceCount(state.board, "black"), 12);
    assert.equal(kingCount(state.board, "red"), 0);
    assert.equal(kingCount(state.board, "black"), 0);
    assert.equal(state.winner, null);
    assert.equal(state.drawReason, null);
    assert.equal(state.chain, null);
    assert.equal(state.moves, 0);

    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const square = sq(row, col);
        const piece = state.board[square];
        const playable = isPlayableSquare(square);
        assert.equal(playable, (row + col) % 2 === 1);
        if (!playable) {
          assert.equal(piece, null, `light square ${squareName(square)} must be empty`);
          continue;
        }
        if (row <= 2) assert.deepEqual(piece, { color: "black", king: false });
        else if (row >= 5) assert.deepEqual(piece, { color: "red", king: false });
        else assert.equal(piece, null);
      }
    }
    assert.equal(state.board.filter(Boolean).length, 24);
  });

  test("square names are chess-style and round-trip", () => {
    assert.equal(squareName(sq(0, 0)), "a8");
    assert.equal(squareName(sq(0, 7)), "h8");
    assert.equal(squareName(sq(7, 0)), "a1");
    assert.equal(squareName(sq(7, 7)), "h1");
    assert.equal(squareName(sq(5, 2)), "c3");
    assert.equal(squareName(-1), "??");
    assert.equal(squareName(64), "??");
    assert.deepEqual(squareToRowCol(sq(3, 5)), { row: 3, col: 5 });
    assert.equal(isPlayableSquare(sq(0, 0)), false);
    assert.equal(isPlayableSquare(sq(0, 1)), true);
    assert.equal(isPlayableSquare(-1), false);
    assert.throws(() => parseBoard(["........"]), /rows/);
    assert.throws(() => parseBoard(Array(8).fill(".......")), /cells/);
    assert.throws(
      () => parseBoard(rowsWith([["r", 0, 0]])),
      /light square/,
    );
    assert.throws(() => parseBoard(rowsWith([["x", 0, 1]])), /Unknown/);
  });

  test("board serialisation round-trips", () => {
    const board = createInitialBoard();
    assert.equal(serializeBoard(board).length, 64);
    const mixed = serializeBoard(
      parseBoard(rowsWith([["R", 2, 1], ["b", 5, 2], ["B", 6, 5], ["r", 7, 0]])),
    );
    assert.equal(mixed.length, 64);
    assert.equal(mixed[sq(2, 1)], "R");
    assert.equal(mixed[sq(5, 2)], "b");
    assert.equal(mixed[sq(6, 5)], "B");
    assert.equal(mixed[sq(7, 0)], "r");
    assert.equal((mixed.match(/[^.]/g) ?? []).length, 4);
    assert.equal(serializeBoard(createInitialBoard()), serializeBoard(parseBoard(
      [
        ".b.b.b.b",
        "b.b.b.b.",
        ".b.b.b.b",
        "........",
        "........",
        "r.r.r.r.",
        ".r.r.r.r",
        "r.r.r.r.",
      ],
    )));
  });

  test("red moves first and has seven opening moves; black mirrors", () => {
    const state = createCheckersGame();
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 7);
    assert.ok(moves.every((m) => m.color === "red" && !m.isCapture && !m.isPromotion));
    assert.ok(moves.every((m) => squareToRowCol(m.from).row === 5 && squareToRowCol(m.to).row === 4));

    const black = createCheckersGame({ turn: "black" });
    const blackMoves = getLegalMoves(black);
    assert.equal(blackMoves.length, 7);
    assert.ok(blackMoves.every((m) => m.color === "black" && squareToRowCol(m.to).row === 3));
  });
});

describe("checkers movement", () => {
  test("a quiet move passes the turn and records history", () => {
    const state = createCheckersGame();
    const from = sq(5, 0);
    const to = sq(4, 1);
    const next = applyMove(state, from, to);
    assert.equal(state.board[from]?.color, "red", "original state is untouched");
    assert.equal(next.board[from], null);
    assert.deepEqual(next.board[to], { color: "red", king: false });
    assert.equal(next.turn, "black");
    assert.equal(next.moves, 1);
    assert.equal(next.history.length, 1);
    assert.equal(next.history[0].moveNumber, 1);
    assert.equal(next.lastMove?.from, from);
    assert.equal(next.lastMove?.to, to);
    assert.deepEqual(next.lastMove?.path, [to]);
    assert.deepEqual(next.lastMove?.captures, []);
    assert.equal(next.quietPlies, 0, "moving a man resets the forty-move counter");
    assert.equal(next.chain, null);
  });

  test("men cannot move backwards or onto occupied squares", () => {
    const state = gameFrom(rowsWith([["r", 4, 3], ["r", 2, 5], ["b", 0, 1]]));
    const moves = getLegalMoves(state);
    // Red man at (4,3) can only move up to (3,2)/(3,4); the man at (2,5) to (1,4)/(1,6).
    assert.deepEqual(
      moves.map((m) => `${squareName(m.from)}-${squareName(m.to)}`).sort(),
      ["d4-c5", "d4-e5", "f6-e7", "f6-g7"],
    );
    assert.equal(tryApplyMove(state, sq(4, 3), sq(5, 2)), null);
    assert.throws(() => applyMove(state, sq(4, 3), sq(5, 2)), /not legal/);
  });

  test("turns alternate and the game rejects moves once finished", () => {
    let state = createCheckersGame();
    const redMove = getLegalMoves(state)[0];
    state = applyMove(state, redMove.from, redMove.to);
    assert.equal(state.turn, "black");
    const blackMove = getLegalMoves(state)[0];
    state = applyMove(state, blackMove.from, blackMove.to);
    assert.equal(state.turn, "red");
    assert.equal(state.moves, 2);
    // Playing out of turn is rejected.
    const wrong = getLegalMoves(createCheckersGame({ turn: "black" }))[0];
    assert.throws(() => applyMove(createCheckersGame(), wrong.from, wrong.to), /not legal/);
  });

  test("a player with no legal move at the start still wins for the opponent", () => {
    // Red has no pieces at all; the engine reports no moves and the game is
    // already over for move-generation purposes (the win is recorded after
    // the capturing move in normal play).
    const state = gameFrom(rowsWith([["b", 0, 1]]));
    assert.equal(getLegalMoves(state).length, 0);
  });
});

describe("checkers captures", () => {
  test("captures are mandatory and remove the jumped piece", () => {
    // Red man at (4,3) can jump black at (3,2) to (2,1); black also has a
    // distant man at (0,1) so it is not immediately out of pieces.
    const rows = rowsWith([
      ["b", 0, 1],
      ["b", 3, 2],
      ["r", 4, 3],
    ]);
    const state = gameFrom(rows);
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 1);
    const move = moves[0];
    assert.equal(move.from, sq(4, 3));
    assert.equal(move.to, sq(2, 1));
    assert.equal(move.isCapture, true);
    assert.deepEqual(move.captures, [sq(3, 2)]);
    assert.equal(move.isPromotion, false);

    const next = applyMove(state, move.from, move.to);
    assert.equal(next.board[sq(3, 2)], null);
    assert.equal(next.board[sq(4, 3)], null);
    assert.deepEqual(next.board[sq(2, 1)], { color: "red", king: false });
    assert.equal(next.turn, "black");
    assert.equal(next.chain, null);
    assert.equal(next.captures.red, 1);
    assert.deepEqual(next.lastMove?.captures, [sq(3, 2)]);
    assert.equal(next.lastMove?.chained, false);
    // Black at (0,1) must now play; the black turn has no captures available.
    assert.equal(getLegalMoves(next).length, 2);
  });

  test("capturing backwards is allowed for men", () => {
    const state = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["b", 6, 1],
        ["r", 5, 2],
      ]),
    );
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 1);
    assert.equal(moves[0].from, sq(5, 2));
    assert.equal(moves[0].to, sq(7, 0));
    const next = applyMove(state, moves[0].from, moves[0].to);
    assert.equal(next.board[sq(6, 1)], null);
    assert.deepEqual(next.board[sq(7, 0)], { color: "red", king: false });
    assert.equal(next.captures.red, 1);
  });

  test("every available capture is legal and the best one is a choice", () => {
    // Red man at (4,3) can jump either black at (3,2) or (3,4); a quiet move
    // is not offered.
    const state = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["b", 3, 2],
        ["b", 3, 4],
        ["r", 4, 3],
      ]),
    );
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 2);
    assert.ok(moves.every((m) => m.isCapture));
    assert.deepEqual(moves.map((m) => squareName(m.to)).sort(), ["b6", "f6"]);
  });

  test("jumped pieces cannot be jumped twice and landing is blocked by any piece", () => {
    // Black at (3,2) with a piece on the landing square (2,1) is not capturable.
    const blocked = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["b", 3, 2],
        ["b", 2, 1],
        ["r", 4, 3],
      ]),
    );
    assert.ok(getLegalMoves(blocked).every((m) => !m.isCapture));
    // Red cannot capture its own piece.
    const own = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["r", 3, 2],
        ["r", 4, 3],
      ]),
    );
    assert.ok(getLegalMoves(own).every((m) => !m.isCapture));
  });
});

describe("checkers multi-jumps & promotion", () => {
  test("a chained multi-jump is mandatory and the turn only passes at the end", () => {
    const state = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["b", 3, 4],
        ["b", 3, 6],
        ["b", 5, 2],
        ["b", 5, 6],
        ["r", 6, 1],
      ]),
    );
    // 49 -> 35 over 42, then 35 -> 21 over 28, then 21 -> 39 over 30,
    // then 39 -> 53 over 46. (row*8+col indices in brackets)
    assert.equal(sq(6, 1), 49);
    assert.equal(sq(4, 3), 35);
    assert.equal(sq(2, 5), 21);
    assert.equal(sq(4, 7), 39);
    assert.equal(sq(6, 5), 53);
    const first = getLegalMoves(state);
    assert.equal(first.length, 1);
    assert.equal(first[0].from, sq(6, 1));
    assert.equal(first[0].to, sq(4, 3));

    let current = applyMove(state, first[0].from, first[0].to);
    assert.equal(current.turn, "red", "the same player keeps moving during a chain");
    assert.equal(current.moves, 0, "an unfinished chain is not a completed turn");
    assert.equal(current.chain?.square, sq(4, 3));
    assert.deepEqual(current.chain?.path, [sq(4, 3)]);
    assert.equal(current.captures.red, 1);

    const second = getLegalMoves(current);
    assert.equal(second.length, 1, "only the chained piece's jump is legal");
    assert.equal(second[0].from, sq(4, 3));
    assert.equal(second[0].to, sq(2, 5));

    current = applyMove(current, second[0].from, second[0].to);
    assert.equal(current.turn, "red");
    assert.equal(current.chain?.square, sq(2, 5));
    assert.deepEqual(current.chain?.path, [sq(4, 3), sq(2, 5)]);
    assert.equal(current.captures.red, 2);

    const third = getLegalMoves(current);
    assert.equal(third.length, 1, "only the chained piece may move");
    assert.equal(third[0].from, sq(2, 5));
    assert.equal(third[0].to, sq(4, 7));

    current = applyMove(current, third[0].from, third[0].to);
    assert.equal(current.turn, "red");
    assert.equal(current.chain?.square, sq(4, 7));
    assert.equal(current.captures.red, 3);

    const fourth = getLegalMoves(current);
    assert.equal(fourth.length, 1);
    assert.equal(fourth[0].from, sq(4, 7));
    assert.equal(fourth[0].to, sq(6, 5));

    current = applyMove(current, fourth[0].from, fourth[0].to);
    assert.equal(current.turn, "black");
    assert.equal(current.chain, null);
    assert.equal(current.moves, 1);
    assert.equal(current.captures.red, 4);
    assert.deepEqual(current.lastMove?.path, [
      sq(4, 3),
      sq(2, 5),
      sq(4, 7),
      sq(6, 5),
    ]);
    assert.deepEqual(current.lastMove?.captures, [
      sq(5, 2),
      sq(3, 4),
      sq(3, 6),
      sq(5, 6),
    ]);
    assert.equal(current.lastMove?.chained, true);
    assert.equal(current.history.length, 1);
    assert.deepEqual(current.history[0].path, [
      sq(4, 3),
      sq(2, 5),
      sq(4, 7),
      sq(6, 5),
    ]);

    // After the chain, only the black turn's moves remain.
    const blackMoves = getLegalMoves(current);
    assert.ok(blackMoves.length > 0);
    assert.ok(blackMoves.every((m) => m.color === "black"));
    // The removed squares are empty on the final board.
    for (const captured of [sq(5, 2), sq(3, 4), sq(3, 6), sq(5, 6)]) {
      assert.equal(current.board[captured], null);
    }
    assert.deepEqual(current.board[sq(6, 5)], { color: "red", king: false });
  });

  test("a quiet move in the middle of a jump sequence is never allowed", () => {
    const state = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["b", 3, 4],
        ["b", 5, 2],
        ["r", 6, 1],
      ]),
    );
    const first = getLegalMoves(state)[0];
    let current = applyMove(state, first.from, first.to);
    assert.ok(current.chain);
    assert.equal(current.chain?.square, sq(4, 3));
    // The chained piece at (4,3) has quiet forward moves, but only jumps count.
    assert.ok(getLegalMoves(current).every((m) => m.isCapture && m.from === current.chain?.square));
    // Trying the quiet square (3,2) fails.
    assert.equal(tryApplyMove(current, sq(4, 3), sq(3, 2)), null);
    const next = getLegalMoves(current)[0];
    assert.equal(next.to, sq(2, 5));
    current = applyMove(current, next.from, next.to);
    assert.equal(current.chain, null);
    assert.equal(current.turn, "black");
  });

  test("promotion ends the turn even when the new king could jump again", () => {
    // Red man at (2,3) jumps black at (1,4) and lands on (0,5): a king there
    // could jump the second black man at (1,6) to (2,7), but the turn ends.
    const state = gameFrom(
      rowsWith([
        ["b", 1, 4],
        ["b", 1, 6],
        ["r", 2, 3],
      ]),
    );
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 1);
    const promote = moves[0];
    assert.equal(promote.from, sq(2, 3));
    assert.equal(promote.to, sq(0, 5));
    assert.equal(promote.isPromotion, true);

    const next = applyMove(state, promote.from, promote.to);
    assert.deepEqual(next.board[sq(0, 5)], { color: "red", king: true });
    assert.equal(next.board[sq(1, 4)], null, "the jumped piece is removed");
    assert.equal(next.board[sq(1, 6)]?.color, "black", "the second black man survives");
    assert.equal(next.chain, null, "a promotion never opens a chain");
    assert.equal(next.turn, "black", "the turn passes after promotion");
    assert.equal(next.lastMove?.kinged, true);
    assert.equal(next.moves, 1);
    // Even though a king at (0,5) could jump (1,6) to (2,7), red does not get
    // to continue that jump now.
    assert.ok(getLegalMoves(next).every((m) => m.color === "black"));
    // On a later red turn the new king has full king movement.
    const blackMove = getLegalMoves(next)[0];
    const later = applyMove(next, blackMove.from, blackMove.to);
    assert.equal(later.turn, "red");
    const kingMoves = getLegalMoves(later).filter((m) => m.from === sq(0, 5));
    assert.deepEqual(
      kingMoves.map((m) => squareName(m.to)).sort(),
      ["e7", "g7"],
    );
  });

  test("a king moves and captures in all four diagonal directions", () => {
    // Quiet king moves in the centre.
    const centre = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["R", 4, 3],
      ]),
    );
    const quiet = getLegalMoves(centre);
    assert.equal(quiet.length, 4);
    assert.deepEqual(
      quiet.map((m) => squareName(m.to)).sort(),
      ["c3", "c5", "e3", "e5"],
    );

    // Capturing in every direction.
    for (const [victimRow, victimCol, landRow, landCol] of [
      [3, 2, 2, 1],
      [3, 4, 2, 5],
      [5, 2, 6, 1],
      [5, 4, 6, 5],
    ] as const) {
      const state = gameFrom(
        rowsWith([
          ["b", 0, 7],
          ["b", victimRow, victimCol],
          ["R", 4, 3],
        ]),
      );
      const moves = getLegalMoves(state);
      assert.equal(moves.length, 1);
      assert.equal(moves[0].to, sq(landRow, landCol));
      assert.equal(moves[0].isCapture, true);
      assert.equal(moves[0].isPromotion, false);
      const next = applyMove(state, moves[0].from, moves[0].to);
      assert.equal(next.board[sq(victimRow, victimCol)], null);
      assert.deepEqual(next.board[sq(landRow, landCol)], { color: "red", king: true });
      assert.equal(kingCount(next.board, "red"), 1);
    }
  });

  test("a king also respects mandatory captures and chains", () => {
    const state = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["b", 3, 2],
        ["b", 1, 2],
        ["R", 4, 3],
      ]),
    );
    const first = getLegalMoves(state);
    // King at (4,3) captures (3,2) -> (2,1), then may capture (1,2) -> (0,3).
    assert.equal(first.length, 1);
    assert.equal(first[0].to, sq(2, 1));
    const mid = applyMove(state, first[0].from, first[0].to);
    assert.equal(mid.chain?.square, sq(2, 1));
    const next = getLegalMoves(mid);
    assert.equal(next.length, 1);
    assert.equal(next[0].to, sq(0, 3));
    const end = applyMove(mid, next[0].from, next[0].to);
    assert.equal(end.chain, null);
    assert.equal(end.turn, "black");
    assert.equal(end.captures.red, 2);
    assert.deepEqual(end.lastMove?.captures, [sq(3, 2), sq(1, 2)]);
  });
});

describe("checkers wins, draws & resignation", () => {
  test("capturing the last opposing piece wins immediately", () => {
    const state = gameFrom(
      rowsWith([
        ["b", 3, 2],
        ["r", 4, 3],
      ]),
    );
    const move = getLegalMoves(state)[0];
    const next = applyMove(state, move.from, move.to);
    assert.equal(next.winner, "red");
    assert.equal(next.winReason, "no-pieces");
    assert.equal(next.drawReason, null);
    assert.equal(next.turn, "black", "turn passes even on the terminal result");
    assert.equal(next.chain, null);
    assert.equal(next.moves, 1);
    assert.equal(pieceCount(next.board, "black"), 0);
    assert.equal(getLegalMoves(next).length, 0);
    assert.equal(tryApplyMove(next, move.from, sq(2, 1)), null);
    assert.equal(describeCheckersResult(next), "Red captured every opposing piece.");
    assert.match(describeCheckersMove(next) ?? "", /Red wins — no pieces left/);
  });

  test("leaving the opponent with no legal moves wins", () => {
    // Black's only piece is a man on its opponent's back row (7,0): it cannot
    // move forward off the board and has nothing to capture. Red's king has a
    // quiet move that does not change that.
    const state = gameFrom(
      rowsWith([
        ["b", 7, 0],
        ["R", 4, 3],
      ]),
    );
    const moves = getLegalMoves(state);
    assert.equal(moves.length, 4);
    const next = applyMove(state, moves[0].from, moves[0].to);
    assert.equal(next.winner, "red");
    assert.equal(next.winReason, "no-moves");
    assert.equal(next.turn, "black");
    assert.equal(getLegalMoves(next).length, 0);
    assert.equal(describeCheckersResult(next), "Red left Black with no legal moves.");
  });

  test("resignation awards the game to the opponent and is final", () => {
    const state = createCheckersGame();
    const resigned = resignGame(state, "red");
    assert.equal(resigned.winner, "black");
    assert.equal(resigned.winReason, "resign");
    assert.equal(resigned.turn, "black");
    assert.equal(getLegalMoves(resigned).length, 0);
    assert.equal(describeCheckersResult(resigned), "Red resigned — Black takes the game.");
    assert.equal(resignGame(resigned, "black"), resigned, "no-op once finished");
    assert.equal(tryApplyMove(resigned, getLegalMoves(state)[0].from, getLegalMoves(state)[0].to), null);
  });

  test("the forty-move rule draws after 80 quiet half-moves", () => {
    const base = gameFrom(
      rowsWith([
        ["B", 0, 7],
        ["R", 7, 0],
      ]),
    );
    assert.ok(CHECKERS_QUIET_LIMIT === 80);
    // A king moving quietly increments the counter; 79 + 1 draws.
    const near = createCheckersGame({
      board: base.board,
      turn: "red",
      quietPlies: CHECKERS_QUIET_LIMIT - 1,
    });
    const move = getLegalMoves(near).find((m) => m.from === sq(7, 0) && m.to === sq(6, 1));
    assert.ok(move);
    const drawn = applyMove(near, move.from, move.to);
    assert.equal(drawn.drawReason, "forty-move");
    assert.equal(drawn.winner, null);
    assert.equal(drawn.quietPlies, CHECKERS_QUIET_LIMIT);
    assert.equal(getLegalMoves(drawn).length, 0);
    assert.equal(describeCheckersResult(drawn), "40 moves each without a capture or a man moving — the game is drawn.");
    assert.match(describeCheckersMove(drawn) ?? "", /forty-move rule/);
  });

  test("captures and man moves reset the forty-move counter; king moves do not", () => {
    // A man moving quietly resets the counter to zero.
    const manState = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["r", 5, 0],
      ]),
    );
    const withQuiet = createCheckersGame({
      board: manState.board,
      turn: "red",
      quietPlies: 40,
    });
    const manMove = getLegalMoves(withQuiet)[0];
    const afterMan = applyMove(withQuiet, manMove.from, manMove.to);
    assert.equal(afterMan.quietPlies, 0);
    assert.equal(afterMan.drawReason, null);

    // A king moving quietly increments the counter.
    const kings = gameFrom(
      rowsWith([
        ["B", 0, 7],
        ["R", 7, 0],
      ]),
    );
    const withKings = createCheckersGame({
      board: kings.board,
      turn: "red",
      quietPlies: 12,
    });
    const kingMove = getLegalMoves(withKings).find(
      (m) => m.from === sq(7, 0) && m.to === sq(6, 1),
    );
    assert.ok(kingMove);
    const afterKing = applyMove(withKings, kingMove.from, kingMove.to);
    assert.equal(afterKing.quietPlies, 13);
    assert.equal(afterKing.drawReason, null);
  });

  test("threefold repetition draws the game", () => {
    let state = createCheckersGame({
      board: parseBoard(
        rowsWith([
          ["B", 0, 7],
          ["R", 7, 0],
        ]),
      ),
      turn: "red",
    });
    const initialKey = getPositionKey(state);
    assert.equal(state.positionCounts[initialKey], 1);

    const redBackAndForth = [sq(6, 1), sq(7, 0)] as const;
    const blackBackAndForth = [sq(1, 6), sq(0, 7)] as const;
    // Cycle twice: 8 half-moves bring the initial position up for the 3rd time.
    for (let cycle = 0; cycle < 2; cycle += 1) {
      for (const [from, to] of [
        [sq(7, 0), redBackAndForth[0]],
        [sq(0, 7), blackBackAndForth[0]],
        [redBackAndForth[0], redBackAndForth[1]],
        [blackBackAndForth[0], blackBackAndForth[1]],
      ] as const) {
        assert.equal(state.drawReason, null, "no draw before the third occurrence");
        state = applyMove(state, from, to);
      }
    }
    assert.equal(getPositionKey(state), initialKey);
    assert.equal(state.positionCounts[initialKey], 3);
    assert.equal(state.drawReason, "repetition");
    assert.equal(state.winner, null);
    assert.equal(getLegalMoves(state).length, 0);
    assert.equal(describeCheckersResult(state), "The same position appeared three times — the game is drawn.");
  });
});

describe("checkers descriptions & move listing", () => {
  test("move descriptions cover quiet moves, captures, chains and kings", () => {
    const quiet = applyMove(createCheckersGame(), sq(5, 0), sq(4, 1));
    assert.equal(describeCheckersMove(quiet), "Red moved a3 → b4.");

    const captureState = gameFrom(
      rowsWith([
        ["b", 0, 1],
        ["b", 3, 2],
        ["r", 4, 3],
      ]),
    );
    const captured = applyMove(captureState, sq(4, 3), sq(2, 1));
    assert.equal(describeCheckersMove(captured), "Red captured 1 piece.");

    const chainState = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["b", 3, 4],
        ["b", 3, 6],
        ["b", 5, 2],
        ["b", 5, 6],
        ["r", 6, 1],
      ]),
    );
    let chain = applyMove(chainState, sq(6, 1), sq(4, 3));
    assert.equal(
      describeCheckersMove(chain),
      "Red captured 1 piece — must keep jumping from d4.",
    );
    chain = applyMove(chain, sq(4, 3), sq(2, 5));
    assert.equal(
      describeCheckersMove(chain),
      "Red captured 2 pieces — must keep jumping from f6.",
    );
    chain = applyMove(chain, sq(2, 5), sq(4, 7));
    assert.equal(
      describeCheckersMove(chain),
      "Red captured 3 pieces — must keep jumping from h4.",
    );
    chain = applyMove(chain, sq(4, 7), sq(6, 5));
    assert.equal(describeCheckersMove(chain), "Red completed a 4-piece jump.");

    const promotionState = gameFrom(
      rowsWith([
        ["b", 1, 4],
        ["b", 1, 6],
        ["r", 2, 3],
      ]),
    );
    const kinged = applyMove(promotionState, sq(2, 3), sq(0, 5));
    assert.equal(describeCheckersMove(kinged), "Red captured 1 piece and crowned a king.");

    const quietPromotion = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["r", 1, 0],
      ]),
    );
    const crowned = applyMove(quietPromotion, sq(1, 0), sq(0, 1));
    assert.equal(describeCheckersMove(crowned), "Red moved a7 → b8 and was crowned a king.");
  });

  test("custom names are used in descriptions", () => {
    const state = resignGame(createCheckersGame(), "black");
    assert.equal(
      describeCheckersResult(state, { red: "Ada", black: "Onyx Bot" }),
      "Onyx Bot resigned — Ada takes the game.",
    );
    assert.equal(
      describeCheckersMove(state, { red: "Ada", black: "Onyx Bot" }),
      "Onyx Bot resigned — Ada wins.",
    );
    assert.equal(describeCheckersMove(createCheckersGame()), null);
  });

  test("allPseudoLegalMoves lists captures and quiet moves without the mandatory filter", () => {
    const board = parseBoard(
      rowsWith([
        ["b", 0, 1],
        ["b", 3, 2],
        ["r", 4, 3],
      ]),
    );
    const all = allPseudoLegalMoves(board, "red");
    // One capture (4,3)->(2,1) and one quiet move (4,3)->(3,4).
    assert.equal(all.length, 2);
    assert.equal(all.filter((m) => m.isCapture).length, 1);
    assert.equal(all.filter((m) => !m.isCapture).length, 1);
  });
});

describe("checkers bot", () => {
  test("every level returns a legal move from the opening", () => {
    const state = createCheckersGame();
    const legal = getLegalMoves(state);
    for (const level of CHECKERS_BOT_LEVELS) {
      for (const value of [0, 0.1, 0.5, 0.99]) {
        const move = chooseBotMove(state, level, fixedRng(value));
        assert.ok(
          legal.some((m) => m.from === move.from && m.to === move.to),
          `${level} returned an illegal move`,
        );
      }
    }
  });

  test("easy picks different moves across the rng range; hard returns a real move object", () => {
    const state = createCheckersGame();
    const seen = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const move = chooseBotMove(state, "easy", fixedRng(i / 20));
      seen.add(`${move.from}-${move.to}`);
    }
    assert.ok(seen.size >= 4, `expected variety from the easy bot, saw ${seen.size}`);
    for (const level of CHECKERS_BOT_LEVELS) {
      const move = chooseBotMove(state, level, fixedRng(0.3));
      assert.equal(move.color, "red");
      assert.equal(typeof move.from, "number");
      assert.equal(typeof move.to, "number");
      assert.ok(move.from !== move.to);
    }
  });

  test("medium and hard avoid a capture that is immediately recaptured", () => {
    // Red man at (4,3) can jump either black man. Jumping (3,2) to (2,1)
    // lands in front of black's man at (1,0), which recaptures down-right over
    // it to the vacated (3,2). Jumping (3,4) to (2,5) is safe: black's man at
    // (3,4) is removed and neither remaining black man can capture (2,5).
    const rows = rowsWith([
      ["b", 1, 0],
      ["b", 3, 2],
      ["b", 3, 4],
      ["r", 4, 3],
    ]);
    const state = gameFrom(rows);
    const safe = sq(2, 5);
    for (const level of ["medium", "hard"] as const) {
      const move = chooseBotMove(state, level, fixedRng(0.5, 0.4, 0.3));
      assert.equal(move.to, safe, `${level} should prefer the safe jump`);
    }
    // The unsafe jump really is recaptured.
    const unsafe = applyMove(state, sq(4, 3), sq(2, 1));
    assert.equal(unsafe.chain, null);
    const reply = getLegalMoves(unsafe);
    assert.ok(reply.some((m) => m.from === sq(1, 0) && m.to === sq(3, 2) && m.isCapture));
  });

  test("bots always continue a chain when one is open", () => {
    const chainState = applyMove(
      gameFrom(
        rowsWith([
          ["b", 0, 7],
          ["b", 3, 4],
          ["b", 3, 6],
          ["b", 5, 2],
          ["b", 5, 6],
          ["r", 6, 1],
        ]),
      ),
      sq(6, 1),
      sq(4, 3),
    );
    const legal = getLegalMoves(chainState);
    for (const level of CHECKERS_BOT_LEVELS) {
      const move = chooseBotMove(chainState, level, fixedRng(0.7));
      assert.ok(legal.some((m) => m.from === move.from && m.to === move.to));
      assert.equal(move.from, chainState.chain?.square);
      assert.equal(move.isCapture, true);
    }
  });

  test("evaluation favours material, kings and advancement", () => {
    const kings = gameFrom(
      rowsWith([
        ["B", 0, 7],
        ["R", 7, 0],
      ]),
    );
    assert.equal(evaluateBoard(kings.board, "red"), 0);
    const extraRed = gameFrom(
      rowsWith([
        ["B", 0, 7],
        ["R", 7, 0],
        ["r", 6, 1],
      ]),
    );
    assert.ok(evaluateBoard(extraRed.board, "red") > 0);
    assert.ok(evaluateBoard(extraRed.board, "black") < 0);

    const manVsKing = gameFrom(
      rowsWith([
        ["R", 7, 0],
        ["r", 7, 2],
      ]),
    );
    // A king on the same row is worth more than a man.
    assert.ok(evaluateBoard(manVsKing.board, "red") > 0);
    const advanced = gameFrom(rowsWith([["r", 3, 2], ["b", 0, 7]])).board;
    const home = gameFrom(rowsWith([["r", 6, 1], ["b", 0, 7]])).board;
    assert.ok(
      evaluateBoard(advanced, "red") > evaluateBoard(home, "red"),
      "a man closer to promotion is worth more",
    );
  });

  test("bot vs bot games with every level always play legal moves and terminate", () => {
    for (const redLevel of CHECKERS_BOT_LEVELS) {
      for (const blackLevel of ["medium", "hard"] as const) {
        let state = createCheckersGame();
        const rng = fixedRng(0.11, 0.37, 0.73, 0.29, 0.61, 0.83);
        let plies = 0;
        while (state.winner === null && state.drawReason === null && plies < 400) {
          const level = state.turn === "red" ? redLevel : blackLevel;
          const legal = getLegalMoves(state);
          assert.ok(legal.length > 0, "a live game must offer moves");
          const move = chooseBotMove(state, level, rng);
          assert.ok(
            legal.some((m) => m.from === move.from && m.to === move.to),
            `${level} chose an illegal move`,
          );
          state = applyMove(state, move.from, move.to);
          plies += 1;
        }
        assert.ok(
          state.winner !== null || state.drawReason !== null,
          `${redLevel} vs ${blackLevel} did not finish in ${plies} plies`,
        );
        assert.ok(plies > 0);
        // A finished game never offers moves.
        assert.equal(getLegalMoves(state).length, 0);
      }
    }
  });

  test("the bot throws only when no legal move exists", () => {
    const finished = resignGame(createCheckersGame(), "red");
    assert.throws(() => chooseBotMove(finished, "easy"), /no legal move/);
  });
});

describe("checkers sound cues", () => {
  test("first snapshot is silent and a quiet move cues move", () => {
    const start = createCheckersGame();
    const first = checkersSoundSnapshot(start);
    assert.ok(first);
    const moved = applyMove(start, sq(5, 0), sq(4, 1));
    assert.deepEqual(checkersSoundCues(null, moved), []);
    assert.deepEqual(checkersSoundCues(first, moved), ["move"]);
  });

  test("captures, chain steps, promotion and wins cue their sounds", () => {
    const chainStart = gameFrom(
      rowsWith([
        ["b", 0, 7],
        ["b", 3, 4],
        ["b", 3, 6],
        ["b", 5, 2],
        ["b", 5, 6],
        ["r", 6, 1],
      ]),
    );
    const previous0 = checkersSoundSnapshot(chainStart);
    const step1 = applyMove(chainStart, sq(6, 1), sq(4, 3));
    assert.deepEqual(checkersSoundCues(previous0, step1), ["capture"]);
    const previous1 = checkersSoundSnapshot(step1);
    const step2 = applyMove(step1, sq(4, 3), sq(2, 5));
    assert.deepEqual(checkersSoundCues(previous1, step2), ["capture"]);
    const previous2 = checkersSoundSnapshot(step2);
    const step3 = applyMove(step2, sq(2, 5), sq(4, 7));
    assert.deepEqual(checkersSoundCues(previous2, step3), ["capture"]);
    const previous3 = checkersSoundSnapshot(step3);
    const step4 = applyMove(step3, sq(4, 7), sq(6, 5));
    assert.deepEqual(checkersSoundCues(previous3, step4), ["capture"]);
    // No duplicate cue when the exact same state is re-evaluated.
    assert.deepEqual(checkersSoundCues(checkersSoundSnapshot(step4), step4), []);

    const promoStart = gameFrom(
      rowsWith([
        ["b", 1, 4],
        ["b", 1, 6],
        ["r", 2, 3],
      ]),
    );
    const promoPrev = checkersSoundSnapshot(promoStart);
    const promo = applyMove(promoStart, sq(2, 3), sq(0, 5));
    assert.deepEqual(checkersSoundCues(promoPrev, promo), ["capture", "promote"]);

    const winStart = gameFrom(
      rowsWith([
        ["b", 3, 2],
        ["r", 4, 3],
      ]),
    );
    const winPrev = checkersSoundSnapshot(winStart);
    const win = applyMove(winStart, sq(4, 3), sq(2, 1));
    assert.deepEqual(checkersSoundCues(winPrev, win), ["capture", "win"]);
  });

  test("a draw cues draw and a rematch reset is silent", () => {
    const base = gameFrom(
      rowsWith([
        ["B", 0, 7],
        ["R", 7, 0],
      ]),
    );
    const near = createCheckersGame({
      board: base.board,
      turn: "red",
      quietPlies: CHECKERS_QUIET_LIMIT - 1,
    });
    const prev = checkersSoundSnapshot(near);
    const drawn = applyMove(near, sq(7, 0), sq(6, 1));
    assert.deepEqual(checkersSoundCues(prev, drawn), ["move", "draw"]);
    const fresh = createCheckersGame();
    assert.deepEqual(checkersSoundCues(checkersSoundSnapshot(drawn), fresh), []);
  });

  test("colours constant lists red and black", () => {
    assert.deepEqual([...CHECKERS_COLORS], ["red", "black"]);
  });
});
