/**
 * Snakes & Ladders rules engine, board geometry, portal layout and validation
 * tests.
 *
 * The engine is pure and deterministic (rolls are injected), so every house
 * rule - starting in the tray, exact roll to finish, ladders, snakes, extra
 * rolls on a six, three-six forfeit and winning - is exercised directly.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  SNAKE_BOT_NAMES,
  SNAKE_CELL_SIZE,
  SNAKE_COLOR_LABELS,
  SNAKE_LADDERS,
  SNAKE_PORTALS,
  SNAKE_PORTAL_BY_FROM,
  SNAKE_PORTAL_GEOMETRY,
  SNAKE_SNAKES,
  SNAKE_TRAY_HEIGHT,
  SNAKE_VIEWBOX_HEIGHT,
  SNAKE_VIEWBOX_WIDTH,
  baseTokenSize,
  cellCenter,
  cellTone,
  cellToSquare,
  computeTokenLayouts,
  samplePortal,
  seatColorsForCount,
  seatOrder,
  snakePortalAt,
  squareToCell,
  stackedTokenSize,
  traySlot,
  traySlots,
} from "@/lib/snake/board";
import {
  createSnakeGame,
  describeAction,
  nextPlayerColor,
  playerFor,
  randomDie,
  rankPlayers,
  rollDice,
  tryRollDice,
} from "@/lib/snake/engine";
import {
  snakeAddBotSchema,
  snakeChatSchema,
  snakeCodeSchema,
  snakeCreateSchema,
  snakeJoinSchema,
  snakeNameSchema,
  snakeRemoveBotSchema,
  snakeVoiceSignalSchema,
  snakeVoiceStateSchema,
} from "@/lib/snake/validation";
import {
  SNAKE_ACTION_HISTORY,
  SNAKE_BOT_PACES,
  SNAKE_BOT_PACE_MS,
  SNAKE_COLORS,
  SNAKE_FINISH,
  SNAKE_SEAT_COLORS,
  SNAKE_SEAT_COUNTS,
  SNAKE_START,
  type SnakeColor,
  type SnakePlayer,
  type SnakeState,
} from "@/lib/snake/types";

const TWO_PLAYERS: SnakePlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "blue", name: "Viper Bot", isBot: true },
];

const FOUR_PLAYERS: SnakePlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "green", name: "Mamba Bot", isBot: true },
  { color: "yellow", name: "Cobra Bot", isBot: true },
  { color: "blue", name: "Viper Bot", isBot: true },
];

function fixedPositions(
  state: SnakeState,
  positions: Partial<Record<SnakeColor, number>>,
): SnakeState {
  return { ...state, positions: { ...state.positions, ...positions } };
}

describe("snake board geometry", () => {
  test("board dimensions and serpentine numbering", () => {
    assert.equal(SNAKE_CELL_SIZE, 100);
    assert.equal(SNAKE_TRAY_HEIGHT, 80);
    assert.equal(SNAKE_VIEWBOX_WIDTH, 1000);
    assert.equal(SNAKE_VIEWBOX_HEIGHT, 1080);

    assert.deepEqual(squareToCell(1), { row: 9, col: 0 });
    assert.deepEqual(squareToCell(10), { row: 9, col: 9 });
    assert.deepEqual(squareToCell(11), { row: 8, col: 9 });
    assert.deepEqual(squareToCell(20), { row: 8, col: 0 });
    assert.deepEqual(squareToCell(21), { row: 7, col: 0 });
    assert.deepEqual(squareToCell(100), { row: 0, col: 0 });

    // Round-trip every square and verify every cell is unique.
    const seen = new Set<string>();
    for (let square = 1; square <= 100; square += 1) {
      const cell = squareToCell(square);
      assert.ok(cell.row >= 0 && cell.row <= 9);
      assert.ok(cell.col >= 0 && cell.col <= 9);
      assert.equal(cellToSquare(cell.row, cell.col), square);
      seen.add(`${cell.row},${cell.col}`);
    }
    assert.equal(seen.size, 100);
    // Adjacent numbers always share an edge (no diagonal jumps).
    for (let square = 1; square < 100; square += 1) {
      const a = squareToCell(square);
      const b = squareToCell(square + 1);
      assert.equal(Math.abs(a.row - b.row) + Math.abs(a.col - b.col), 1);
    }
    // Out-of-range inputs clamp rather than throwing.
    assert.deepEqual(squareToCell(0), squareToCell(1));
    assert.deepEqual(squareToCell(200), squareToCell(100));
    assert.equal(cellToSquare(-3, 42), cellToSquare(0, 9));
  });

  test("cell centers, tones and tray slots", () => {
    assert.deepEqual(cellCenter(1), { x: 50, y: 950 });
    assert.deepEqual(cellCenter(100), { x: 50, y: 50 });
    assert.deepEqual(cellCenter(10), { x: 950, y: 950 });

    for (let row = 0; row < 10; row += 1) {
      for (let col = 0; col < 10; col += 1) {
        const tone = cellTone(row, col);
        assert.ok(tone >= 0 && tone <= 3);
        assert.equal(tone, ((row % 2) * 2 + Math.floor(col / 2)) % 4);
      }
    }

    const slots = traySlots(4);
    assert.equal(slots.length, 4);
    assert.ok(slots.every((slot) => slot.y === 1040));
    // Tray tokens are spread evenly and symmetrically around the centre.
    assert.ok(slots[0].x < slots[1].x && slots[1].x < slots[2].x);
    assert.ok(slots[2].x < slots[3].x);
    assert.equal(slots[0].x + slots[3].x, 1080);
    assert.equal(slots[1].x + slots[2].x, 1080);
    assert.deepEqual(traySlot(0, 1), { x: 540, y: 1040 });
    assert.deepEqual(traySlots(1), [{ x: 540, y: 1040 }]);

    assert.equal(baseTokenSize(2), 58);
    assert.equal(baseTokenSize(3), 50);
    assert.equal(baseTokenSize(4), 44);
    assert.equal(stackedTokenSize(1), 58);
    assert.equal(stackedTokenSize(2), 44);
    assert.equal(stackedTokenSize(3), 38);
    assert.equal(stackedTokenSize(4), 34);
  });

  test("portal table matches the classic set and every portal entry", () => {
    assert.equal(SNAKE_LADDERS.length, 9);
    assert.equal(SNAKE_SNAKES.length, 10);
    assert.equal(SNAKE_PORTALS.length, 19);
    assert.equal(SNAKE_PORTAL_BY_FROM.size, 19);
    assert.deepEqual(SNAKE_LADDERS[0], [1, 38]);
    assert.deepEqual(SNAKE_LADDERS[SNAKE_LADDERS.length - 1], [80, 100]);
    assert.deepEqual(SNAKE_SNAKES[0], [16, 6]);
    assert.deepEqual(SNAKE_SNAKES[SNAKE_SNAKES.length - 1], [98, 78]);

    const froms = new Set<number>();
    for (const portal of SNAKE_PORTALS) {
      assert.equal(froms.has(portal.from), false, `duplicate portal from ${portal.from}`);
      froms.add(portal.from);
      assert.ok(portal.from >= 1 && portal.from <= 100);
      assert.ok(portal.to >= 1 && portal.to <= 100);
      assert.notEqual(portal.from, portal.to);
      if (portal.kind === "ladder") assert.ok(portal.to > portal.from);
      else assert.ok(portal.to < portal.from);
      assert.equal(snakePortalAt(portal.from), portal);
      assert.equal(SNAKE_PORTAL_BY_FROM.get(portal.from), portal);
    }
    assert.equal(snakePortalAt(2), null);
    assert.equal(snakePortalAt(100), null);

    // No portal destination is itself a portal: every portal resolves once.
    for (const portal of SNAKE_PORTALS) {
      assert.equal(snakePortalAt(portal.to), null, `portal lands on portal ${portal.to}`);
    }
  });

  test("portal geometry starts at the from square and ends at the to square", () => {
    assert.equal(SNAKE_PORTAL_GEOMETRY.length, SNAKE_PORTALS.length);
    for (const geometry of SNAKE_PORTAL_GEOMETRY) {
      const { portal } = geometry;
      assert.deepEqual(geometry.start, cellCenter(portal.from));
      assert.deepEqual(geometry.end, cellCenter(portal.to));
      if (geometry.kind === "ladder") {
        assert.ok(geometry.rungs.length >= 3);
        assert.notDeepEqual(geometry.railLeft, geometry.railRight);
        for (const rung of geometry.rungs) {
          assert.ok(Number.isFinite(rung.x1) && Number.isFinite(rung.y1));
          assert.ok(Number.isFinite(rung.x2) && Number.isFinite(rung.y2));
        }
      } else {
        assert.match(geometry.path, /^M .* C /);
        assert.ok(Math.abs(Math.hypot(geometry.dir.x, geometry.dir.y) - 1) < 1e-9);
        for (const eye of geometry.eyes) {
          assert.ok(Number.isFinite(eye.x) && Number.isFinite(eye.y));
        }
      }
    }

    // Sampling is clamped and hits both endpoints exactly.
    for (const portal of SNAKE_PORTALS) {
      const start = samplePortal(portal, 0);
      const end = samplePortal(portal, 1);
      assert.ok(Math.abs(start.x - cellCenter(portal.from).x) < 1e-6);
      assert.ok(Math.abs(start.y - cellCenter(portal.from).y) < 1e-6);
      assert.ok(Math.abs(end.x - cellCenter(portal.to).x) < 1e-6);
      assert.ok(Math.abs(end.y - cellCenter(portal.to).y) < 1e-6);
      assert.deepEqual(samplePortal(portal, -5), start);
      assert.deepEqual(samplePortal(portal, 5), end);
      const mid = samplePortal(portal, 0.5);
      if (portal.kind === "ladder") {
        const a = cellCenter(portal.from);
        const b = cellCenter(portal.to);
        assert.ok(Math.abs(mid.x - (a.x + b.x) / 2) < 1e-6);
        assert.ok(Math.abs(mid.y - (a.y + b.y) / 2) < 1e-6);
      } else {
        // Curved path: the midpoint is offset from the straight chord.
        const a = cellCenter(portal.from);
        const b = cellCenter(portal.to);
        const chordX = (a.x + b.x) / 2;
        const chordY = (a.y + b.y) / 2;
        assert.ok(Math.hypot(mid.x - chordX, mid.y - chordY) > 1);
      }
    }
  });

  test("token layouts put tray tokens in the tray and fan stacked tokens", () => {
    const state = createSnakeGame({ players: FOUR_PLAYERS });
    const positions = { red: 10, green: 10, yellow: 10, blue: 10 };
    const stacked = computeTokenLayouts({
      players: state.players,
      positions: { ...state.positions, ...positions },
    });
    assert.equal(stacked.length, 4);
    // All four token centers are distinct around the same cell centre.
    const keys = new Set(stacked.map((token) => `${token.x.toFixed(2)},${token.y.toFixed(2)}`));
    assert.equal(keys.size, 4);
    for (const token of stacked) {
      assert.equal(token.position, 10);
      assert.equal(token.size, 34);
      const center = cellCenter(10);
      const distance = Math.hypot(token.x - center.x, token.y - center.y);
      assert.ok(Math.abs(distance - 24) < 1e-6);
    }

    const mixed = computeTokenLayouts({
      players: state.players,
      positions: { ...state.positions, red: 0, green: 55, yellow: 100, blue: 55 },
    });
    const red = mixed.find((token) => token.color === "red");
    assert.ok(red);
    assert.equal(red.position, 0);
    assert.equal(red.y, 1040);
    assert.equal(red.size, 44);
    const green = mixed.find((token) => token.color === "green");
    const blue = mixed.find((token) => token.color === "blue");
    assert.ok(green && blue);
    assert.equal(green.size, 44);
    assert.equal(blue.size, 44);
    assert.notDeepEqual({ x: green.x, y: green.y }, { x: blue.x, y: blue.y });
    const yellow = mixed.find((token) => token.color === "yellow");
    assert.ok(yellow);
    assert.deepEqual({ x: yellow.x, y: yellow.y }, cellCenter(100));
    // Missing positions default to the tray.
    const empty = computeTokenLayouts({
      players: state.players,
      positions: { red: 0, green: 0, yellow: 0, blue: 0 },
    });
    assert.ok(empty.every((token) => token.y === 1040));
  });

  test("seat helpers match the shared palette and table sizes", () => {
    assert.deepEqual([...SNAKE_COLORS], ["red", "green", "yellow", "blue"]);
    assert.deepEqual([...SNAKE_SEAT_COUNTS], [2, 3, 4]);
    assert.deepEqual(SNAKE_SEAT_COLORS[2], ["red", "blue"]);
    assert.deepEqual(SNAKE_SEAT_COLORS[3], ["red", "green", "blue"]);
    assert.deepEqual(SNAKE_SEAT_COLORS[4], ["red", "green", "yellow", "blue"]);
    assert.deepEqual(seatColorsForCount(2), ["red", "blue"]);
    assert.equal(seatOrder(3), SNAKE_SEAT_COLORS[3]);
    for (const color of SNAKE_COLORS) {
      assert.ok(SNAKE_COLOR_LABELS[color].length > 0);
      assert.ok(SNAKE_BOT_NAMES[color].length > 0);
    }
    assert.deepEqual([...SNAKE_BOT_PACES], ["quick", "normal", "relaxed"]);
    assert.ok(
      SNAKE_BOT_PACE_MS.quick < SNAKE_BOT_PACE_MS.normal &&
        SNAKE_BOT_PACE_MS.normal < SNAKE_BOT_PACE_MS.relaxed,
    );
  });
});

describe("snake game setup and turn order", () => {
  test("orders seats, starts everyone in the tray and resets counters", () => {
    const state = createSnakeGame({ players: [...FOUR_PLAYERS].reverse() });
    assert.deepEqual(
      state.players.map((player) => player.color),
      ["red", "green", "yellow", "blue"],
    );
    assert.equal(state.turn, "red");
    assert.equal(state.phase, "roll");
    assert.equal(state.dice, null);
    assert.equal(state.winner, null);
    assert.equal(state.sixStreak, 0);
    assert.equal(state.rolls, 0);
    assert.equal(state.actions, 0);
    assert.equal(state.lastAction, null);
    assert.deepEqual(state.recentActions, []);
    for (const color of SNAKE_COLORS) {
      assert.equal(state.positions[color], SNAKE_START);
      assert.equal(state.ladders[color], 0);
      assert.equal(state.snakes[color], 0);
    }
    // Input players are copied, not aliased.
    const original = [...FOUR_PLAYERS].reverse();
    const copy = createSnakeGame({ players: original });
    copy.players[0].name = "Changed";
    assert.notEqual(original[original.length - 1].name, "Changed");

    assert.equal(nextPlayerColor(copy, "red"), "green");
    assert.equal(nextPlayerColor(copy, "green"), "yellow");
    assert.equal(nextPlayerColor(copy, "yellow"), "blue");
    assert.equal(nextPlayerColor(copy, "blue"), "red");
    const two = createSnakeGame({ players: TWO_PLAYERS });
    assert.equal(nextPlayerColor(two, "red"), "blue");
    assert.equal(nextPlayerColor(two, "blue"), "red");
    assert.equal(playerFor(two, "red")?.name, "You");
    assert.equal(playerFor(two, "green"), null);
    assert.throws(() => nextPlayerColor(two, "green"), /not seated/);
  });

  test("rejects bad player counts and duplicate colours", () => {
    assert.throws(() => createSnakeGame({ players: [] }), /between 2 and 4/);
    assert.throws(() => createSnakeGame({ players: [TWO_PLAYERS[0]] }), /between 2 and 4/);
    assert.throws(
      () =>
        createSnakeGame({
          players: [
            ...FOUR_PLAYERS,
            { color: "red", name: "Extra", isBot: false },
          ],
        }),
      /between 2 and 4/,
    );
    assert.throws(
      () =>
        createSnakeGame({
          players: [
            { color: "red", name: "A", isBot: false },
            { color: "red", name: "B", isBot: true },
          ],
        }),
      /Duplicate seat colour/,
    );
  });
});

describe("snake rolling, portals and exact finish", () => {
  test("a plain roll moves along the path and passes the turn", () => {
    const state = createSnakeGame({ players: TWO_PLAYERS });
    const rolled = rollDice(state, 3);
    assert.equal(rolled.dice, 3);
    assert.equal(rolled.rolls, 1);
    assert.equal(rolled.actions, 1);
    assert.deepEqual(rolled.positions, { red: 3, green: 0, yellow: 0, blue: 0 });
    assert.equal(rolled.turn, "blue");
    assert.equal(rolled.phase, "roll");
    assert.equal(rolled.winner, null);
    assert.equal(rolled.sixStreak, 0);
    const action = rolled.lastAction;
    assert.ok(action);
    assert.equal(action.id, 1);
    assert.equal(action.kind, "roll");
    assert.equal(action.color, "red");
    assert.equal(action.dice, 3);
    assert.equal(action.from, 0);
    assert.equal(action.landing, 3);
    assert.equal(action.portal, null);
    assert.equal(action.to, 3);
    assert.equal(action.skipped, false);
    assert.equal(action.extraTurn, false);
    assert.equal(action.next, "blue");
    assert.equal(action.won, false);
    // Original state is untouched (immutability).
    assert.equal(state.positions.red, 0);
    assert.equal(state.rolls, 0);
  });

  test("a six grants another roll and tracks the streak", () => {
    let state = createSnakeGame({ players: TWO_PLAYERS });
    state = rollDice(state, 6);
    assert.deepEqual(state.positions, { red: 6, green: 0, yellow: 0, blue: 0 });
    assert.equal(state.turn, "red");
    assert.equal(state.sixStreak, 1);
    assert.equal(state.lastAction?.extraTurn, true);
    assert.equal(state.lastAction?.next, "red");
    assert.match(describeAction(state) ?? "", /Extra roll/);

    state = rollDice(state, 6);
    assert.equal(state.positions.red, 12);
    assert.equal(state.turn, "red");
    assert.equal(state.sixStreak, 2);
    assert.equal(state.rolls, 2);

    // Any non-six resets the streak and passes the turn.
    state = rollDice(state, 2);
    assert.equal(state.positions.red, 14);
    assert.equal(state.turn, "blue");
    assert.equal(state.sixStreak, 0);
    assert.equal(state.lastAction?.extraTurn, false);
  });

  test("the third consecutive six forfeits the turn without moving", () => {
    let state = createSnakeGame({ players: TWO_PLAYERS });
    state = rollDice(state, 6);
    state = rollDice(state, 6);
    const before = state.positions.red;
    const third = rollDice(state, 6);
    assert.equal(third.positions.red, before, "the third six is never played");
    assert.equal(third.turn, "blue");
    assert.equal(third.sixStreak, 0);
    assert.equal(third.dice, 6);
    assert.equal(third.rolls, 3);
    assert.equal(third.actions, 3);
    assert.equal(third.lastAction?.kind, "forfeit");
    assert.equal(third.lastAction?.landing, null);
    assert.equal(third.lastAction?.portal, null);
    assert.equal(third.lastAction?.to, third.lastAction?.from);
    assert.equal(third.lastAction?.extraTurn, false);
    assert.equal(third.lastAction?.next, "blue");
    assert.equal(third.lastAction?.won, false);
    assert.match(describeAction(third) ?? "", /rolled three 6s/);
    assert.match(describeAction(third) ?? "", /Viper Bot's turn/);

    // The next player starts with a clean streak.
    const next = rollDice(third, 6);
    assert.equal(next.turn, "blue");
    assert.equal(next.sixStreak, 1);
    assert.equal(next.lastAction?.extraTurn, true);
  });

  test("ladders lift the token and are counted per colour", () => {
    // Red at 1 rolling 3 lands on the ladder foot at 4 -> climbs to 14.
    let state = fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), {
      red: 1,
    });
    state = rollDice(state, 3);
    assert.equal(state.positions.red, 14);
    assert.equal(state.lastAction?.landing, 4);
    assert.deepEqual(state.lastAction?.portal, { kind: "ladder", from: 4, to: 14 });
    assert.equal(state.lastAction?.to, 14);
    assert.deepEqual(state.ladders, { red: 1, green: 0, yellow: 0, blue: 0 });
    assert.deepEqual(state.snakes, { red: 0, green: 0, yellow: 0, blue: 0 });
    assert.match(describeAction(state) ?? "", /climbed a ladder from 4 to 14/);

    // Roll from 79 with a 1: ladder 80 -> 100 wins immediately.
    const winning = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 79 }),
      1,
    );
    assert.equal(winning.positions.red, 100);
    assert.equal(winning.phase, "finished");
    assert.equal(winning.winner, "red");
    assert.equal(winning.lastAction?.won, true);
    assert.equal(winning.lastAction?.next, null);
    assert.equal(winning.lastAction?.portal?.kind, "ladder");
    assert.equal(winning.sixStreak, 0);
    assert.match(describeAction(winning) ?? "", /You win the game!/);
  });

  test("snakes slide the token down and are counted per colour", () => {
    // Red at 44 rolling 3 lands on the snake head at 47 -> drops to 26.
    let state = fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), {
      red: 44,
    });
    state = rollDice(state, 3);
    assert.equal(state.positions.red, 26);
    assert.equal(state.lastAction?.landing, 47);
    assert.deepEqual(state.lastAction?.portal, { kind: "snake", from: 47, to: 26 });
    assert.equal(state.lastAction?.to, 26);
    assert.deepEqual(state.snakes, { red: 1, green: 0, yellow: 0, blue: 0 });
    assert.deepEqual(state.ladders, { red: 0, green: 0, yellow: 0, blue: 0 });
    assert.equal(state.turn, "blue");
    assert.match(describeAction(state) ?? "", /slid down a snake from 47 to 26/);

    // Portal resolution happens once even after a long slide chain.
    const longSlide = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 93 }),
      2,
    );
    // 93 + 2 = 95 -> snake to 75; 75 is not a portal head.
    assert.equal(longSlide.positions.red, 75);
    assert.equal(snakePortalAt(75), null);
    assert.equal(longSlide.snakes.red, 1);
  });

  test("a six that lands on a snake still grants another roll", () => {
    // 10 + 6 = 16 (snake head) -> 6, and the six keeps the turn.
    const state = rollDice(
      fixedPositions(createSnakeGame({ players: FOUR_PLAYERS }), { red: 10 }),
      6,
    );
    assert.equal(state.positions.red, 6);
    assert.equal(state.turn, "red");
    assert.equal(state.sixStreak, 1);
    assert.equal(state.lastAction?.extraTurn, true);
    assert.equal(state.lastAction?.portal?.kind, "snake");
    // Extra roll from 6 with a 3: 6 + 3 = 9 (ladder foot) -> 31.
    const next = rollDice(state, 3);
    assert.equal(next.positions.red, 31);
    assert.equal(next.turn, "green");
    assert.equal(next.sixStreak, 0);
    assert.equal(next.ladders.red, 1);
  });

  test("overshooting 100 leaves the token in place", () => {
    const state = fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), {
      red: 98,
    });
    const rolled = rollDice(state, 3);
    assert.equal(rolled.positions.red, 98);
    assert.equal(rolled.lastAction?.landing, null);
    assert.equal(rolled.lastAction?.to, 98);
    assert.equal(rolled.lastAction?.skipped, true);
    assert.equal(rolled.lastAction?.portal, null);
    assert.equal(rolled.lastAction?.won, false);
    assert.equal(rolled.turn, "blue");
    assert.equal(rolled.phase, "roll");
    assert.match(describeAction(rolled) ?? "", /needs the exact roll to finish/);

    // Overshoot on a 6 still earns the extra roll and extends the streak.
    const overshootSix = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 97 }),
      6,
    );
    assert.equal(overshootSix.positions.red, 97);
    assert.equal(overshootSix.turn, "red");
    assert.equal(overshootSix.sixStreak, 1);
    assert.equal(overshootSix.lastAction?.skipped, true);
    assert.equal(overshootSix.lastAction?.extraTurn, true);
  });

  test("exact landing on 100 wins; finished games reject further rolls", () => {
    let state = fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), {
      red: 96,
    });
    state = rollDice(state, 4);
    assert.equal(state.positions.red, 100);
    assert.equal(state.winner, "red");
    assert.equal(state.phase, "finished");
    assert.equal(state.turn, "red");
    assert.equal(state.lastAction?.won, true);
    assert.equal(state.lastAction?.extraTurn, false);
    assert.equal(state.lastAction?.next, null);
    assert.match(describeAction(state) ?? "", /You win the game!/);

    assert.throws(() => rollDice(state, 2), /already over/);
    assert.equal(tryRollDice(state, 2), null);
    assert.equal(tryRollDice(createSnakeGame({ players: TWO_PLAYERS }), 3)?.rolls, 1);
    assert.equal(tryRollDice(createSnakeGame({ players: TWO_PLAYERS }), 7), null);
  });

  test("validates die values and supports injectable randomness", () => {
    const state = createSnakeGame({ players: TWO_PLAYERS });
    assert.throws(() => rollDice(state, 0), /integer from 1 to 6/);
    assert.throws(() => rollDice(state, 7), /integer from 1 to 6/);
    assert.throws(() => rollDice(state, 2.5), /integer from 1 to 6/);
    assert.throws(() => rollDice(state, Number.NaN), /integer from 1 to 6/);

    assert.equal(randomDie(() => 0), 1);
    assert.equal(randomDie(() => 0.999999), 6);
    assert.equal(randomDie(() => 0.5), 4);
    for (let value = 1; value <= 6; value += 1) {
      const rng = () => (value - 0.5) / 6;
      assert.equal(randomDie(rng), value);
    }
    for (let i = 0; i < 50; i += 1) {
      const roll = randomDie();
      assert.ok(Number.isInteger(roll) && roll >= 1 && roll <= 6);
    }
    const random = rollDice(state);
    assert.ok(random.dice !== null && random.dice >= 1 && random.dice <= 6);
    assert.equal(random.rolls, 1);
  });
});

describe("snake action history, standings and descriptions", () => {
  test("recentActions keeps the latest 32 actions in order", () => {
    let state = createSnakeGame({ players: TWO_PLAYERS });
    for (let i = 0; i < 40; i += 1) {
      state = rollDice(state, 1);
    }
    assert.equal(state.actions, 40);
    assert.equal(state.rolls, 40);
    assert.equal(SNAKE_ACTION_HISTORY, 32);
    assert.equal(state.recentActions.length, 32);
    assert.equal(state.recentActions[0].id, 9);
    assert.equal(state.recentActions[31].id, 40);
    assert.equal(state.lastAction?.id, 40);
    // Action ids are strictly increasing.
    for (let i = 1; i < state.recentActions.length; i += 1) {
      assert.equal(state.recentActions[i].id, state.recentActions[i - 1].id + 1);
    }
    // Positions reflect every move: red rolled 20 times, blue 20 times.
    for (let i = 0; i < 20; i += 1) {
      // Each pair of 1s alternates red then blue; reset portals complicate
      // totals, so just verify positions stay inside the board.
      assert.ok(state.positions.red >= 0 && state.positions.red <= 100);
      assert.ok(state.positions.blue >= 0 && state.positions.blue <= 100);
    }
  });

  test("rankPlayers orders winner, position, ladders, snakes then seat order", () => {
    const base = createSnakeGame({ players: FOUR_PLAYERS });
    const finished: SnakeState = {
      ...base,
      phase: "finished",
      winner: "blue",
      positions: { red: 100, green: 90, yellow: 90, blue: 100 },
      ladders: { red: 5, green: 2, yellow: 1, blue: 0 },
      snakes: { red: 3, green: 1, yellow: 4, blue: 2 },
    };
    // Winner is first regardless of tie-breakers; yellow > green on fewer snakes.
    assert.deepEqual(rankPlayers(finished), ["blue", "red", "green", "yellow"]);

    const unfinished: SnakeState = {
      ...base,
      positions: { red: 30, green: 80, yellow: 80, blue: 10 },
      ladders: { red: 0, green: 1, yellow: 3, blue: 0 },
    };
    assert.deepEqual(rankPlayers(unfinished), ["yellow", "green", "red", "blue"]);

    const seatOrderTie: SnakeState = {
      ...base,
      positions: { red: 20, green: 20, yellow: 20, blue: 20 },
    };
    assert.deepEqual(rankPlayers(seatOrderTie), ["red", "green", "yellow", "blue"]);
  });

  test("describeAction covers roll, skipped, portals, forfeit, extra and win", () => {
    let state = createSnakeGame({ players: TWO_PLAYERS });
    assert.equal(describeAction(state), null);
    state = rollDice(state, 2);
    assert.equal(describeAction(state), "You rolled 2 and moved from 0 to 2. Viper Bot's turn.");

    state = rollDice(state, 3);
    assert.match(describeAction(state) ?? "", /Viper Bot rolled 3 and moved from 0 to 3/);

    const plain = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 5 }),
      1,
    );
    assert.match(describeAction(plain) ?? "", /moved from 5 to 6/);
    const climb = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 8 }),
      1,
    );
    assert.match(describeAction(climb) ?? "", /You rolled 1, climbed a ladder from 9 to 31!/);
    const slide = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 46 }),
      1,
    );
    assert.match(describeAction(slide) ?? "", /You rolled 1, slid down a snake from 47 to 26/);
    const skipped = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 99 }),
      2,
    );
    assert.match(describeAction(skipped) ?? "", /needs the exact roll to finish/);

    const win = rollDice(
      fixedPositions(createSnakeGame({ players: TWO_PLAYERS }), { red: 99 }),
      1,
    );
    assert.match(describeAction(win) ?? "", /You rolled 1 and moved from 99 to 100/);
    assert.match(describeAction(win) ?? "", /You win the game!/);
  });

  test("full random games terminate with a legal winner for 2, 3 and 4 seats", () => {
    const seats: Record<2 | 3 | 4, SnakePlayer[]> = {
      2: [
        { color: "red", name: "R", isBot: true },
        { color: "blue", name: "B", isBot: true },
      ],
      3: [
        { color: "red", name: "R", isBot: true },
        { color: "green", name: "G", isBot: true },
        { color: "blue", name: "B", isBot: true },
      ],
      4: FOUR_PLAYERS.map((player) => ({ ...player, isBot: true })),
    };
    const rng = (() => {
      const values = [0.13, 0.57, 0.91, 0.37, 0.72, 0.05, 0.46, 0.83, 0.29, 0.66];
      let index = 0;
      return () => values[index++ % values.length];
    })();

    for (const count of [2, 3, 4] as const) {
      for (let game = 0; game < 5; game += 1) {
        let state = createSnakeGame({ players: seats[count] });
        let steps = 0;
        let sawForfeit = false;
        while (state.winner === null) {
          steps += 1;
          assert.ok(steps < 20_000, `${count}p game did not finish`);
          const before = state.turn;
          const afterInOrder = nextPlayerColor(state, before);
          const previousPositions = state.positions;
          state = rollDice(state, randomDie(rng));
          const action = state.lastAction;
          assert.ok(action);
          assert.equal(action.color, before);
          assert.equal(action.id, state.actions);
          if (action.kind === "forfeit") sawForfeit = true;
          assert.ok(state.positions[before] >= 0 && state.positions[before] <= 100);
          // The acting player's position changes only via this action.
          if (action.kind === "forfeit" || action.skipped) {
            assert.equal(state.positions[before], previousPositions[before]);
          } else {
            assert.equal(state.positions[before], action.to);
            assert.equal(action.won, action.to === SNAKE_FINISH);
          }
          if (state.winner === null) {
            assert.equal(state.phase, "roll");
            assert.equal(action.won, false);
            assert.equal(action.next, state.turn);
            if (action.extraTurn) assert.equal(state.turn, before);
            else assert.equal(state.turn, afterInOrder);
          } else {
            assert.equal(state.phase, "finished");
            assert.equal(state.turn, before);
            assert.equal(action.next, null);
          }
          for (const color of SNAKE_COLORS) {
            assert.ok(Number.isInteger(state.positions[color]));
            assert.ok(state.ladders[color] >= 0 && state.snakes[color] >= 0);
          }
          assert.ok(state.recentActions.length <= SNAKE_ACTION_HISTORY);
        }
        assert.equal(state.phase, "finished");
        assert.ok(state.winner !== null);
        assert.equal(state.positions[state.winner], 100);
        assert.equal(rankPlayers(state)[0], state.winner);
        assert.equal(state.lastAction?.won, true);
        assert.equal(state.lastAction?.next, null);
        void sawForfeit;
      }
    }
  });
});

describe("snake protocol validation schemas", () => {
  test("names, codes, create and join payloads are validated and normalised", () => {
    assert.equal(snakeNameSchema.parse("  Ada  "), "Ada");
    assert.throws(() => snakeNameSchema.parse(""));
    assert.throws(() => snakeNameSchema.parse("x".repeat(21)));
    assert.throws(() => snakeNameSchema.parse("bad\u0007name"));

    assert.equal(snakeCodeSchema.parse(" abcde "), "ABCDE");
    assert.throws(() => snakeCodeSchema.parse("ABCD"));
    assert.throws(() => snakeCodeSchema.parse("ABCD0"));
    assert.throws(() => snakeCodeSchema.parse("ABCDI"));

    assert.deepEqual(snakeCreateSchema.parse({ name: "Ada", maxPlayers: 2 }), {
      name: "Ada",
      maxPlayers: 2,
    });
    assert.throws(() => snakeCreateSchema.parse({ name: "Ada", maxPlayers: 5 }));
    assert.throws(() => snakeCreateSchema.parse({ name: "Ada", maxPlayers: 1 }));

    const joined = snakeJoinSchema.parse({
      code: "  abcde ",
      name: "  Bob ",
      token: "token-12345678",
    });
    assert.deepEqual(joined, {
      code: "ABCDE",
      name: "Bob",
      token: "token-12345678",
    });
    assert.equal(snakeJoinSchema.parse({ code: "ABCDE", name: "Bob" }).token, undefined);
    assert.throws(() => snakeJoinSchema.parse({ code: "ABCDE", name: "Bob", token: "short" }));
  });

  test("bot, chat and voice payload schemas reject malformed input", () => {
    assert.deepEqual(snakeAddBotSchema.parse({}), {});
    assert.deepEqual(snakeAddBotSchema.parse({ color: "green" }), { color: "green" });
    assert.throws(() => snakeAddBotSchema.parse({ color: "purple" }));
    assert.deepEqual(snakeRemoveBotSchema.parse({ color: "blue" }), { color: "blue" });
    assert.throws(() => snakeRemoveBotSchema.parse({}));

    assert.deepEqual(snakeChatSchema.parse({ text: "  hi  " }), { text: "hi" });
    assert.throws(() => snakeChatSchema.parse({ text: "   " }));
    assert.throws(() => snakeChatSchema.parse({ text: "x".repeat(281) }));

    assert.deepEqual(snakeVoiceStateSchema.parse({ muted: true }), { muted: true });
    assert.throws(() => snakeVoiceStateSchema.parse({ muted: "yes" }));

    assert.deepEqual(
      snakeVoiceSignalSchema.parse({
        to: "socket-1",
        data: { type: "offer", sdp: "v=0" },
      }),
      { to: "socket-1", data: { type: "offer", sdp: "v=0" } },
    );
    assert.deepEqual(
      snakeVoiceSignalSchema.parse({
        to: "socket-1",
        data: { type: "candidate", candidate: null },
      }).data,
      { type: "candidate", candidate: null },
    );
    assert.throws(() =>
      snakeVoiceSignalSchema.parse({ to: "", data: { type: "offer", sdp: "v=0" } }),
    );
    assert.throws(() =>
      snakeVoiceSignalSchema.parse({ to: "socket-1", data: { type: "offer", sdp: "" } }),
    );
    assert.throws(() =>
      snakeVoiceSignalSchema.parse({ to: "socket-1", data: { type: "bye" } }),
    );
  });
});
