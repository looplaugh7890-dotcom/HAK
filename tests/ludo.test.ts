/**
 * Ludo rules engine, board geometry, bot AI and layout tests.
 *
 * The engine is pure and deterministic (rolls can be injected), so every rule
 * — leaving the yard on a six, exact roll to finish, captures and safe cells,
 * extra turns, three-six forfeits and winning — is exercised directly.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  LUDO_BOT_NAMES,
  LUDO_COLOR_LABELS,
  LUDO_HOME_LANES,
  LUDO_RING_LENGTH,
  LUDO_SAFE_RING_INDICES,
  LUDO_START_INDEX,
  LUDO_TRACK,
  LUDO_YARD_ORIGINS,
  LUDO_YARD_SPOTS,
  cellForProgress,
  isSafeProgress,
  ringIndexFor,
  seatColorsForCount,
} from "@/lib/ludo/board";
import {
  applyMove,
  captureTargets,
  createLudoGame,
  describeAction,
  getLegalMoves,
  nextPlayerColor,
  randomDie,
  rankPlayers,
  rollDice,
  tokensHome,
  totalProgress,
  tryApplyMove,
} from "@/lib/ludo/engine";
import { chooseBotMove, attackPotential, captureRisk } from "@/lib/ludo/bot";
import { computeTokenLayouts } from "@/lib/ludo/layout";
import {
  LUDO_BOT_LEVELS,
  LUDO_COLORS,
  LUDO_HOME,
  LUDO_TOKENS_PER_PLAYER,
  LUDO_YARD,
  type LudoColor,
  type LudoPlayer,
  type LudoState,
} from "@/lib/ludo/types";

const TWO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "Red", isBot: false },
  { color: "yellow", name: "Yellow", isBot: false },
];

const FOUR_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "Red", isBot: false },
  { color: "green", name: "Green", isBot: true },
  { color: "yellow", name: "Yellow", isBot: false },
  { color: "blue", name: "Blue", isBot: true },
];

function fixedRng(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length] ?? 0.5;
}

/** Put the game into the move phase with `dice` for the current player. */
function withRoll(state: LudoState, dice: number): LudoState {
  const rolled = rollDice(state, dice);
  return rolled;
}

/** Directly reposition tokens for focused rule tests. */
function withTokens(
  state: LudoState,
  tokens: Partial<Record<LudoColor, number[]>>,
): LudoState {
  return {
    ...state,
    tokens: {
      red: state.tokens.red,
      green: state.tokens.green,
      yellow: state.tokens.yellow,
      blue: state.tokens.blue,
      ...tokens,
    },
  };
}

describe("board geometry", () => {
  test("ring has 52 unique cells and colours start in clockwise order", () => {
    assert.equal(LUDO_RING_LENGTH, 52);
    assert.equal(LUDO_TRACK.length, 52);
    const keys = new Set(LUDO_TRACK.map(([r, c]) => `${r},${c}`));
    assert.equal(keys.size, 52);
    assert.deepEqual(LUDO_START_INDEX, { red: 0, green: 13, yellow: 26, blue: 39 });
    assert.deepEqual(LUDO_TRACK[0], [6, 1]);
    assert.deepEqual(LUDO_TRACK[13], [1, 8]);
    assert.deepEqual(LUDO_TRACK[26], [8, 13]);
    assert.deepEqual(LUDO_TRACK[39], [13, 6]);
    // Every cell stays on the cross (not in a yard or the centre 3×3).
    for (const [r, c] of LUDO_TRACK) {
      const inYard =
        (r < 6 || r > 8) && (c < 6 || c > 8) && !(r >= 6 && r <= 8);
      // A yard corner: both coordinates outside 6..8 on the same side.
      const top = r <= 5;
      const bottom = r >= 9;
      const left = c <= 5;
      const right = c >= 9;
      const inCorner = (top || bottom) && (left || right);
      assert.equal(inCorner, false, `track cell ${r},${c} inside a yard`);
      assert.equal(inYard, false);
      assert.equal(r >= 6 && r <= 8 && c >= 6 && c <= 8, false);
    }
  });

  test("ring cells are adjacent except the four centre-corner turns", () => {
    let diagonal = 0;
    for (let i = 0; i < LUDO_TRACK.length; i += 1) {
      const [r1, c1] = LUDO_TRACK[i];
      const [r2, c2] = LUDO_TRACK[(i + 1) % LUDO_TRACK.length];
      const dr = Math.abs(r1 - r2);
      const dc = Math.abs(c1 - c2);
      assert.ok(dr <= 1 && dc <= 1 && dr + dc > 0, `jump at ${i}`);
      if (dr === 1 && dc === 1) diagonal += 1;
    }
    assert.equal(diagonal, 4);
  });

  test("safe cells are the four starts and four stars, symmetric per colour", () => {
    assert.deepEqual(
      [...LUDO_SAFE_RING_INDICES].sort((a, b) => a - b),
      [0, 8, 13, 21, 26, 34, 39, 47],
    );
    for (const color of LUDO_COLORS) {
      assert.equal(isSafeProgress(color, 0), true);
      assert.equal(isSafeProgress(color, 8), true);
      assert.equal(isSafeProgress(color, 1), false);
      assert.equal(isSafeProgress(color, 9), false);
      assert.equal(isSafeProgress(color, 51), true);
      assert.equal(isSafeProgress(color, 55), true);
      assert.equal(isSafeProgress(color, LUDO_YARD), true);
    }
    // Green's start is safe for everyone, even though it is Red's progress 13.
    const greenStart = LUDO_START_INDEX.green;
    assert.equal(ringIndexFor("red", 13), greenStart);
    assert.equal(isSafeProgress("red", 13), true);
  });

  test("progress maps to the expected cells for every colour", () => {
    for (const color of LUDO_COLORS) {
      assert.equal(cellForProgress(color, -1), null);
      assert.equal(cellForProgress(color, LUDO_HOME), null);
      assert.deepEqual(cellForProgress(color, 0), LUDO_TRACK[LUDO_START_INDEX[color]]);
      assert.equal(ringIndexFor(color, 50), (LUDO_START_INDEX[color] + 50) % 52);
      for (let p = 51; p <= 55; p += 1) {
        assert.deepEqual(cellForProgress(color, p), LUDO_HOME_LANES[color][p - 51]);
      }
    }
    // Home lanes end next to the centre: Red left, Green top, Yellow right, Blue bottom.
    assert.deepEqual(LUDO_HOME_LANES.red[4], [7, 5]);
    assert.deepEqual(LUDO_HOME_LANES.green[4], [5, 7]);
    assert.deepEqual(LUDO_HOME_LANES.yellow[4], [7, 9]);
    assert.deepEqual(LUDO_HOME_LANES.blue[4], [9, 7]);
    // Yards and bot names exist for each colour.
    for (const color of LUDO_COLORS) {
      assert.ok(LUDO_COLOR_LABELS[color].length > 0);
      assert.ok(LUDO_BOT_NAMES[color].length > 0);
      assert.ok(LUDO_YARD_ORIGINS[color]);
    }
    assert.equal(LUDO_YARD_SPOTS.length, 4);
    assert.deepEqual(seatColorsForCount(2), ["red", "yellow"]);
    assert.deepEqual(seatColorsForCount(3), ["red", "green", "yellow"]);
    assert.deepEqual(seatColorsForCount(4), ["red", "green", "yellow", "blue"]);
  });
});

describe("game setup and turn order", () => {
  test("creates sorted turn order, empty tokens and roll phase at Red", () => {
    const state = createLudoGame({ players: [...FOUR_PLAYERS].reverse() });
    assert.deepEqual(
      state.players.map((p) => p.color),
      ["red", "green", "yellow", "blue"],
    );
    assert.equal(state.turn, "red");
    assert.equal(state.phase, "roll");
    assert.equal(state.dice, null);
    assert.equal(state.winner, null);
    assert.equal(state.sixStreak, 0);
    for (const color of LUDO_COLORS) {
      assert.deepEqual(state.tokens[color], [-1, -1, -1, -1]);
    }
    // Inactive colours exist in the map but are ignored by moves.
    assert.equal(nextPlayerColor(state, "red"), "green");
    assert.equal(nextPlayerColor(state, "green"), "yellow");
    assert.equal(nextPlayerColor(state, "yellow"), "blue");
    assert.equal(nextPlayerColor(state, "blue"), "red");
    const two = createLudoGame({ players: TWO_PLAYERS });
    assert.equal(nextPlayerColor(two, "red"), "yellow");
    assert.equal(nextPlayerColor(two, "yellow"), "red");
  });

  test("rejects bad player counts and duplicate colours", () => {
    assert.throws(() => createLudoGame({ players: [TWO_PLAYERS[0]] }));
    assert.throws(() =>
      createLudoGame({
        players: [
          { color: "red", name: "A", isBot: false },
          { color: "red", name: "B", isBot: false },
        ],
      }),
    );
  });
});

describe("rolling and legal moves", () => {
  test("a non-six cannot leave the yard and passes the turn", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    const rolled = rollDice(state, 3);
    assert.equal(rolled.phase, "roll");
    assert.equal(rolled.turn, "yellow");
    assert.equal(rolled.dice, 3);
    assert.equal(rolled.lastAction?.kind, "no-moves");
    assert.deepEqual(getLegalMoves(rolled), []);
  });

  test("a six offers all four yard tokens and keeps the turn after moving", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    const rolled = withRoll(state, 6);
    assert.equal(rolled.phase, "move");
    assert.equal(rolled.turn, "red");
    const moves = getLegalMoves(rolled);
    assert.equal(moves.length, 4);
    for (const move of moves) {
      assert.equal(move.from, -1);
      assert.equal(move.to, 0);
      assert.equal(move.enters, true);
      assert.equal(move.captures.length, 0);
    }
    const moved = applyMove(rolled, 2);
    assert.equal(moved.tokens.red[2], 0);
    assert.equal(moved.tokens.red.filter((p) => p === 0).length, 1);
    assert.equal(moved.phase, "roll");
    assert.equal(moved.turn, "red", "a six grants another roll");
    assert.equal(moved.sixStreak, 1);
    assert.equal(moved.lastAction?.kind, "move");
    assert.equal(moved.lastAction?.extraTurn, true);
  });

  test("rolling when it is not the roll phase throws, and values are validated", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    const six = rollDice(state, 6);
    assert.throws(() => rollDice(six, 2), /must move/);
    assert.throws(() => rollDice(state, 0), /integer from 1 to 6/);
    assert.throws(() => rollDice(state, 7), /integer from 1 to 6/);
    assert.throws(() => rollDice(state, 2.5), /integer from 1 to 6/);
    assert.equal(tryApplyMove(six, 99), null);
    assert.throws(() => applyMove(six, 99), /not legal/);
  });

  test("randomDie returns 1..6 across the unit interval", () => {
    assert.equal(randomDie(() => 0), 1);
    assert.equal(randomDie(() => 0.999999), 6);
    assert.equal(randomDie(() => 0.5), 4);
    for (let i = 0; i < 50; i += 1) {
      const value = randomDie();
      assert.ok(Number.isInteger(value) && value >= 1 && value <= 6);
    }
  });

  test("exact roll is required to reach home; overshooting is illegal", () => {
    let state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [55, 56, 56, 56],
    });
    // 2 would overshoot (57) -> no legal moves, turn passes.
    const overshoot = rollDice(state, 2);
    assert.equal(overshoot.lastAction?.kind, "no-moves");
    assert.equal(overshoot.turn, "yellow");
    // 1 finishes the last token and wins.
    const exact = rollDice(state, 1);
    assert.equal(exact.phase, "move");
    const won = applyMove(exact, 0);
    assert.equal(won.tokens.red[0], LUDO_HOME);
    assert.equal(won.phase, "finished");
    assert.equal(won.winner, "red");
    assert.equal(won.lastAction?.next, null);
    assert.match(describeAction(won) ?? "", /wins the game/);
    assert.throws(() => rollDice(won, 6), /already over/);
    state = won;
    assert.equal(getLegalMoves(state).length, 0);
  });

  test("a six with no legal move grants another roll without changing turn", () => {
    const state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [52, 53, 54, 55],
    });
    const rolled = rollDice(state, 6);
    assert.equal(rolled.phase, "roll");
    assert.equal(rolled.turn, "red");
    assert.equal(rolled.sixStreak, 1);
    assert.equal(rolled.lastAction?.kind, "no-moves");
    assert.equal(rolled.lastAction?.extraTurn, true);
  });
});

describe("captures, safe cells and stacking", () => {
  test("landing on an opponent on an unsafe cell captures and grants a bonus roll", () => {
    // Red token at progress 5 (ring 5). Yellow token at ring 8: yellow start 26,
    // so yellow progress 34 => ring (26 + 34) % 52 = 8. Ring 8 is a safe star!
    // Use ring 6 instead: yellow progress 32 => ring 6 (unsafe).
    let state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [5, -1, -1, -1],
      yellow: [32, -1, -1, -1],
    });
    assert.equal(ringIndexFor("yellow", 32), 6);
    const rolled = withRoll(state, 1);
    assert.equal(rolled.phase, "move");
    const moves = getLegalMoves(rolled);
    const move = moves.find((m) => m.tokenIndex === 0);
    assert.ok(move);
    assert.deepEqual(
      move.captures.map((c) => [c.color, c.tokenIndex, c.progress]),
      [["yellow", 0, 32]],
    );
    assert.equal(move.safe, false);
    assert.equal(captureTargets(rolled, "red", 6).length, 1);

    state = applyMove(rolled, 0);
    assert.equal(state.tokens.red[0], 6);
    assert.equal(state.tokens.yellow[0], LUDO_YARD);
    assert.equal(state.turn, "red", "capture grants another roll");
    assert.equal(state.phase, "roll");
    assert.equal(state.captures.red, 1);
    assert.deepEqual(state.lastAction?.captured, ["yellow"]);
    assert.equal(state.lastAction?.capturedCount, 1);
    assert.equal(state.lastAction?.extraTurn, true);
    assert.match(describeAction(state) ?? "", /captured Yellow's token/);
  });

  test("tokens on safe cells, home lanes and the start square cannot be captured", () => {
    // Ring 8 is a star: Red at progress 5 rolling 3 lands there, no capture.
    const onStar = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [5, -1, -1, -1],
      yellow: [34, -1, -1, -1],
    });
    assert.equal(ringIndexFor("yellow", 34), 8);
    const rolledStar = withRoll(onStar, 3);
    const starMove = getLegalMoves(rolledStar).find((m) => m.tokenIndex === 0);
    assert.ok(starMove);
    assert.equal(starMove.to, 8);
    assert.equal(starMove.captures.length, 0);
    assert.equal(starMove.safe, true);

    // Green sitting on Red's start square (ring 0) cannot be captured there.
    const onStart = withTokens(
      createLudoGame({ players: FOUR_PLAYERS }),
      {
        red: [50, -1, -1, -1], // ring 50; +2 => ring 0 (red start, safe)
        green: [39, -1, -1, -1], // green ring (13 + 39) % 52 = 0
      },
    );
    assert.equal(ringIndexFor("green", 39), 0);
    const rolledStart = withRoll(onStart, 2);
    // Wait: red at progress 50 rolling 2 goes to progress 52 (home lane), not ring 0.
    // Put red at progress 48 (ring 48) so +4 lands on progress 52? No — use ring 0
    // via progress 0: red in yard rolls 6 to land on its own start (safe).
    void rolledStart;
    const entering = withRoll(
      withTokens(createLudoGame({ players: FOUR_PLAYERS }), {
        green: [39, -1, -1, -1],
      }),
      6,
    );
    const enterMoves = getLegalMoves(entering);
    assert.equal(enterMoves.length, 4);
    for (const move of enterMoves) {
      assert.equal(move.to, 0);
      assert.equal(move.captures.length, 0, "start square is safe");
      assert.equal(move.safe, true);
    }
    const afterEnter = applyMove(entering, 0);
    assert.equal(afterEnter.tokens.green[0], 39, "green was not captured");
  });

  test("home-lane tokens are private and cannot be captured", () => {
    // Red progress 50 is ring 50; a Red move to 51 leaves the track entirely.
    const state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [49, -1, -1, -1],
      yellow: [0, -1, -1, -1],
    });
    const rolled = withRoll(state, 2);
    const move = getLegalMoves(rolled).find((m) => m.tokenIndex === 0);
    assert.ok(move);
    assert.equal(move.to, 51);
    assert.equal(move.captures.length, 0);
    assert.equal(move.safe, true);
    const after = applyMove(rolled, 0);
    assert.equal(after.tokens.red[0], 51);
    // Entering the home lane is safe, but only reaching home itself grants an
    // extra roll, so the turn passes on.
    assert.equal(after.turn, "yellow");
    assert.equal(after.phase, "roll");
    assert.equal(captureTargets(after, "yellow", 0).length, 0);
  });

  test("multiple own tokens stack on any cell; multiple victims are all captured", () => {
    const stacked = withTokens(createLudoGame({ players: FOUR_PLAYERS }), {
      red: [10, 10, -1, -1],
    });
    const rolled = withRoll(stacked, 2);
    const moves = getLegalMoves(rolled);
    assert.equal(moves.length, 2);
    assert.deepEqual(moves.map((m) => m.to), [12, 12]);
    const after = applyMove(rolled, 0);
    assert.equal(after.tokens.red[0], 12);
    assert.equal(after.tokens.red[1], 10);

    // Red lands on ring 6 where both a green and a blue token sit (unsafe).
    const multi = withTokens(
      createLudoGame({ players: FOUR_PLAYERS }),
      {
        red: [5, -1, -1, -1],
        green: [45, -1, -1, -1], // ring (13 + 45) % 52 = 6
        blue: [19, -1, -1, -1], // ring (39 + 19) % 52 = 6
      },
    );
    assert.equal(ringIndexFor("green", 45), 6);
    assert.equal(ringIndexFor("blue", 19), 6);
    const rolledMulti = withRoll(multi, 1);
    const captureMove = getLegalMoves(rolledMulti).find((m) => m.tokenIndex === 0);
    assert.ok(captureMove);
    assert.equal(captureMove.captures.length, 2);
    const afterCapture = applyMove(rolledMulti, 0);
    assert.equal(afterCapture.tokens.green[0], LUDO_YARD);
    assert.equal(afterCapture.tokens.blue[0], LUDO_YARD);
    assert.equal(afterCapture.captures.red, 2);
    assert.deepEqual([...(afterCapture.lastAction?.captured ?? [])].sort(), [
      "blue",
      "green",
    ]);
  });

  test("bringing a token home grants another roll until the game is won", () => {
    const state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [53, 20, -1, -1],
    });
    const rolled = withRoll(state, 3);
    const move = getLegalMoves(rolled).find((m) => m.tokenIndex === 0);
    assert.ok(move);
    assert.equal(move.to, 56);
    assert.equal(move.finishes, true);
    const after = applyMove(rolled, 0);
    assert.equal(after.tokens.red[0], 56);
    assert.equal(tokensHome(after, "red"), 1);
    assert.equal(after.phase, "roll");
    assert.equal(after.turn, "red");
    assert.equal(after.lastAction?.reachedHome, true);
    assert.equal(after.lastAction?.extraTurn, true);
    assert.match(describeAction(after) ?? "", /brought a token home/);
    assert.equal(rankPlayers(after)[0], "red");
    assert.ok(totalProgress(after, "red") > totalProgress(after, "yellow"));
  });
});

describe("three consecutive sixes", () => {
  test("the third six forfeits the turn without a move", () => {
    let state = createLudoGame({ players: TWO_PLAYERS });
    state = rollDice(state, 6); // streak 1
    assert.equal(state.sixStreak, 1);
    state = applyMove(state, 0);
    assert.equal(state.turn, "red");
    state = rollDice(state, 6); // streak 2
    assert.equal(state.sixStreak, 2);
    state = applyMove(state, 0);
    assert.equal(state.turn, "red");
    const third = rollDice(state, 6); // forfeit
    assert.equal(third.phase, "roll");
    assert.equal(third.turn, "yellow");
    assert.equal(third.sixStreak, 0);
    assert.equal(third.dice, 6);
    assert.equal(third.lastAction?.kind, "forfeit");
    // The two played sixes moved token 0 from the yard (0) to progress 6, and
    // the forfeited third six leaves it there.
    assert.equal(third.tokens.red[0], 6, "no token moved on the third six");
    assert.match(describeAction(third) ?? "", /three 6s/);
    // The streak resets for the next player too.
    const nextTurn = rollDice(third, 6);
    assert.equal(nextTurn.turn, "yellow");
    assert.equal(nextTurn.sixStreak, 1);
  });

  test("a non-six between sixes resets the streak", () => {
    let state = createLudoGame({ players: TWO_PLAYERS });
    state = withTokens(state, { red: [10, 10, -1, -1] });
    state = rollDice(state, 6);
    state = applyMove(state, 0);
    state = rollDice(state, 3);
    state = applyMove(state, 0);
    assert.equal(state.turn, "yellow");
    assert.equal(state.sixStreak, 0);
    state = rollDice(state, 3); // yellow has no legal move -> passes
    assert.equal(state.turn, "red");
    state = rollDice(state, 6);
    assert.equal(state.sixStreak, 1);
  });
});

describe("layout", () => {
  test("yard tokens sit on their four spots and stack offsets are distinct", () => {
    const state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [10, 10, 20, -1],
      yellow: [-1, -1, -1, -1],
    });
    const layouts = computeTokenLayouts(state);
    assert.equal(layouts.length, 8);
    const yard = layouts.filter((l) => l.zone === "yard");
    assert.equal(yard.length, 5);
    for (const token of yard) assert.equal(token.progress, -1);
    const yellowYard = layouts.filter((l) => l.color === "yellow" && l.zone === "yard");
    assert.equal(yellowYard.length, 4);
    const spots = new Set(yellowYard.map((l) => `${l.row},${l.col}`));
    assert.equal(spots.size, 4, "each yard token has its own spot");

    const stacked = layouts.filter((l) => l.color === "red" && l.stackSize === 2);
    assert.equal(stacked.length, 2);
    assert.notEqual(stacked[0].row, stacked[1].row);
    assert.equal(stacked[0].size, 0.66);

    // Yellow start square holds 4 stacked tokens in a 2×2 cluster.
    const onStart = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      yellow: [0, 0, 0, 0],
    });
    const yellowStart = computeTokenLayouts(onStart).filter(
      (l) => l.color === "yellow" && l.zone === "track",
    );
    assert.equal(yellowStart.length, 4);
    assert.equal(yellowStart[0].stackSize, 4);
    assert.equal(new Set(yellowStart.map((l) => `${l.row},${l.col}`)).size, 4);
    assert.ok(yellowStart.every((l) => l.cellKey === "t:26"));
  });

  test("finished tokens cluster inside the home triangle", () => {
    const state = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [56, 56, 30, -1],
    });
    const layouts = computeTokenLayouts(state);
    const home = layouts.filter((l) => l.zone === "home");
    assert.equal(home.length, 2);
    for (const token of home) {
      assert.ok(token.col < 7.5 && token.col > 6.3, "red home is on the left");
      assert.ok(Math.abs(token.row - 7.5) < 0.5);
    }
  });
});

describe("bot AI", () => {
  test("every difficulty returns a legal move", () => {
    for (const level of LUDO_BOT_LEVELS) {
      for (const roll of [1, 2, 3, 4, 5, 6]) {
        const state = withTokens(createLudoGame({ players: FOUR_PLAYERS }), {
          red: [5, 12, 30, -1],
          green: [10, -1, -1, -1],
          yellow: [-1, -1, -1, -1],
          blue: [8, 8, -1, -1],
        });
        const rolled = withRoll(state, roll);
        if (rolled.phase !== "move") continue;
        const legal = new Set(getLegalMoves(rolled).map((m) => m.tokenIndex));
        const choice = chooseBotMove(rolled, level, fixedRng(0.1, 0.9, 0.4, 0.7));
        assert.ok(legal.has(choice), `${level} roll ${roll} chose illegal ${choice}`);
      }
    }
    // No legal moves -> throws instead of inventing a move.
    const stuck = rollDice(createLudoGame({ players: TWO_PLAYERS }), 3);
    assert.throws(() => chooseBotMove(stuck, "medium"));
  });

  test("medium and hard take an available capture, and all levels prefer finishing", () => {
    const captureState = withRoll(
      withTokens(createLudoGame({ players: TWO_PLAYERS }), {
        red: [5, 20, -1, -1], // token 0 can capture at ring 6 with a 1
        yellow: [32, -1, -1, -1], // ring 6, unsafe
      }),
      1,
    );
    assert.equal(captureState.phase, "move");
    const captureLegal = getLegalMoves(captureState);
    const capturingIndex = captureLegal.find((m) => m.captures.length > 0)?.tokenIndex;
    assert.ok(capturingIndex !== undefined);
    for (const level of ["medium", "hard"] as const) {
      assert.equal(
        chooseBotMove(captureState, level, fixedRng(0.3, 0.8)),
        capturingIndex,
        `${level} should capture`,
      );
    }
    // Yellow's token sits at progress 32 (ring 6) with Red on ring 5 — one
    // step behind it.
    assert.ok(captureRisk(captureState, "yellow", 32) > 0);
    assert.equal(captureRisk(captureState, "yellow", 0), 0, "the start square is safe");
    assert.ok(attackPotential(captureState, "red") > 0);

    const finishState = withRoll(
      withTokens(createLudoGame({ players: TWO_PLAYERS }), {
        red: [20, 53, -1, -1],
        yellow: [10, -1, -1, -1],
      }),
      3,
    );
    for (const level of LUDO_BOT_LEVELS) {
      assert.equal(
        chooseBotMove(finishState, level, fixedRng(0.2, 0.7, 0.5)),
        1,
        `${level} should finish the token`,
      );
    }
  });

  test("medium prefers a safe square over an exposed one when advancement is equal", () => {
    // Two red tokens; both moves are 1 step, but token 0 lands on ring 10 (safe?
    // no). Construct: red token 0 at progress 5 (ring 5), token 1 at progress 12
    // (ring 12). Yellow token at ring 10 behind? Let's make only one destination
    // risky: yellow at progress 32 => ring (26+32)%52 = 6. Red token 0 from
    // progress 4 with a 2 lands on ring 6 (exposed to yellow's 6, since gap
    // (6 - 6)=0 already there would be capture...). Simpler: yellow at ring 4
    // = progress 30. Red token 0 at progress 3 → ring 5 with +2 (gap 1 from
    // yellow). Red token 1 at progress 8 → ring 10 with +2 (ring 10 is not
    // safe either, but distance from yellow ring 4 to ring 10 is 6 → still a
    // threat). Put the second token near a safe star: progress 14 → ring 14
    // +2 = 16 no. Use progress 6 → +2 = 8 (star, safe).
    const state = withRoll(
      withTokens(createLudoGame({ players: TWO_PLAYERS }), {
        red: [2, 6, -1, -1], // with a 2: token0 -> 4 (ring 4), token1 -> 8 (safe star)
        yellow: [30, -1, -1, -1], // yellow at ring 4 (unsafe); token0 landing on ring 4 captures!
      }),
      2,
    );
    // Red token 0 landing on ring 4 captures yellow on ring 4; token 1 lands on
    // the safe star at ring 8. Both look attractive; the capture must win.
    const moves = getLegalMoves(state);
    const captureMove = moves.find((m) => m.captures.length > 0);
    assert.ok(captureMove);
    assert.equal(chooseBotMove(state, "medium", fixedRng(0.5)), captureMove.tokenIndex);

    // Now move yellow off ring 4 so there is no capture: token 0 lands on ring 4
    // with yellow at ring 3 (yellow progress 29 => ring 3), within a roll of 1.
    // Token 1 lands on safe star ring 8. Bot should prefer the safe square.
    const safeState = withRoll(
      withTokens(createLudoGame({ players: TWO_PLAYERS }), {
        red: [2, 6, -1, -1],
        yellow: [29, -1, -1, -1], // ring 3, one behind ring 4
      }),
      2,
    );
    const safeMoves = getLegalMoves(safeState);
    assert.equal(safeMoves.length, 2);
    assert.equal(safeMoves.find((m) => m.tokenIndex === 0)?.safe, false);
    assert.equal(safeMoves.find((m) => m.tokenIndex === 1)?.safe, true);
    assert.equal(chooseBotMove(safeState, "medium", fixedRng(0.5)), 1);
    assert.equal(chooseBotMove(safeState, "hard", fixedRng(0.5)), 1);
    assert.ok(captureRisk(safeState, "red", 4) > 0);
    assert.equal(captureRisk(safeState, "red", 8), 0);
  });

  test("full bot games terminate with a legal winner for 2, 3 and 4 players", () => {
    const seats: Record<2 | 3 | 4, LudoPlayer[]> = {
      2: [
        { color: "red", name: "Red", isBot: true },
        { color: "yellow", name: "Yellow", isBot: true },
      ],
      3: [
        { color: "red", name: "Red", isBot: true },
        { color: "green", name: "Green", isBot: true },
        { color: "yellow", name: "Yellow", isBot: true },
      ],
      4: FOUR_PLAYERS.map((player) => ({ ...player, isBot: true })),
    };

    for (const count of [2, 3, 4] as const) {
      for (const level of LUDO_BOT_LEVELS) {
        let state = createLudoGame({ players: seats[count] });
        const rng = fixedRng(0.13, 0.57, 0.91, 0.37, 0.72, 0.05, 0.46, 0.83);
        let steps = 0;
        const maxSteps = 12_000;
        let capturesSeen = 0;
        while (state.winner === null) {
          steps += 1;
          assert.ok(steps < maxSteps, `${count}p ${level} did not finish`);
          assert.ok(state.players.some((p) => p.color === state.turn));
          if (state.phase === "roll") {
            const before = state.turn;
            state = rollDice(state);
            if (state.turn !== before) {
              // Turn moved on: either a no-move pass or a forfeit.
            }
          } else if (state.phase === "move") {
            const moves = getLegalMoves(state);
            assert.ok(moves.length > 0, "move phase must have legal moves");
            const before = state.turn;
            const choice = chooseBotMove(state, level, rng);
            assert.ok(moves.some((m) => m.tokenIndex === choice));
            const capturable = moves.reduce((sum, m) => sum + m.captures.length, 0);
            const next = applyMove(state, choice);
            if (capturable > 0 && next.lastAction?.kind === "move") {
              capturesSeen += next.lastAction.capturedCount ?? 0;
            }
            state = next;
            assert.ok(before === state.turn || state.winner !== null || state.turn !== before);
          } else {
            break;
          }
          // Invariants after every action.
          for (const player of state.players) {
            assert.equal(state.tokens[player.color].length, LUDO_TOKENS_PER_PLAYER);
            for (const progress of state.tokens[player.color]) {
              assert.ok(progress >= -1 && progress <= 56, `progress ${progress}`);
            }
          }
          if (state.winner === null) {
            assert.equal(state.phase === "finished", false);
          }
        }
        assert.equal(state.phase, "finished");
        assert.ok(state.winner !== null);
        assert.deepEqual(state.tokens[state.winner], [56, 56, 56, 56]);
        assert.ok(tokensHome(state, state.winner) === 4);
        assert.equal(state.lastAction?.kind, "move");
        assert.equal(state.lastAction?.reachedHome, true);
        void capturesSeen;
      }
    }
  });
});

describe("action descriptions", () => {
  test("describes rolls, moves, captures, forfeits and wins in plain language", () => {
    let state = createLudoGame({ players: TWO_PLAYERS });
    const rolled = withRoll(state, 3);
    assert.match(describeAction(rolled) ?? "", /Red rolled a 3 with no legal move/);
    state = withRoll(state, 6);
    assert.match(describeAction(state) ?? "", /Red rolled a 6/);
    const moved = applyMove(state, 0);
    assert.match(describeAction(moved) ?? "", /Red brought a token out of the yard/);
    assert.match(describeAction(moved) ?? "", /Extra roll/);
    const yellowWin = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      yellow: [55, 56, 56, 56],
    });
    const turnPass = rollDice(yellowWin, 1); // red has no moves -> yellow's turn? No:
    // red is first; rolling 1 passes to yellow.
    assert.equal(turnPass.turn, "yellow");
    const yellowRoll = rollDice(turnPass, 1);
    const won = applyMove(yellowRoll, 0);
    assert.equal(won.winner, "yellow");
    assert.match(describeAction(won) ?? "", /Yellow brought a token home/);
    assert.match(describeAction(won) ?? "", /Yellow wins the game/);
  });
});
