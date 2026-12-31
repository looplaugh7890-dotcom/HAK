/**
 * UNO rules engine tests.
 *
 * The engine is pure and deterministic, so every rule — the 108-card deck,
 * opening-card rules, matching, action cards, Wild Draw Four legality, the
 * UNO call penalty, draw-one-and-play-or-pass, deck recycling, wins and
 * resignations — is exercised on hand-built states, plus descriptions and
 * viewer redaction.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  applyUnoAction,
  createUnoDeck,
  createUnoGame,
  describeUnoLastAction,
  describeUnoResult,
  getPlayableCardIds,
  getPublicPlayableCardIds,
  isCardPlayable,
  isUnoFinished,
  nextActivePlayer,
  pickDominantColor,
  publicUnoState,
  tryApplyUnoAction,
  unoCardLabel,
  unoCardPoints,
  unoRankLabel,
  UnoRuleError,
  UNO_DECK_SIZE,
} from "@/lib/uno/engine";
import {
  UNO_COLORS,
  UNO_DEFAULT_SEED,
  UNO_HAND_SIZE,
  UNO_MAX_PLAYERS,
  UNO_MIN_PLAYERS,
  type UnoAction,
  type UnoCard,
  type UnoCardColor,
  type UnoColor,
  type UnoRank,
  type UnoState,
} from "@/lib/uno/types";

/* -------------------------------------------------------------------------
 * Helpers
 * ----------------------------------------------------------------------- */

function card(id: string, color: UnoCardColor, rank: UnoRank): UnoCard {
  return { id, color, rank };
}

function red(rank: UnoRank, id = `red-${rank}`): UnoCard {
  return card(id, "red", rank);
}

function blue(rank: UnoRank, id = `blue-${rank}`): UnoCard {
  return card(id, "blue", rank);
}

function green(rank: UnoRank, id = `green-${rank}`): UnoCard {
  return card(id, "green", rank);
}

function yellow(rank: UnoRank, id = `yellow-${rank}`): UnoCard {
  return card(id, "yellow", rank);
}

function makeState(overrides: Partial<UnoState> & { hands: UnoCard[][] }): UnoState {
  const players = overrides.hands.length;
  return {
    players,
    drawPile: [],
    discard: [red("7", "top-red-7")],
    activeColor: "red",
    turn: 0,
    direction: 1,
    phase: "play",
    pendingColor: null,
    drawnCardId: null,
    unoCalled: false,
    active: Array.from({ length: players }, () => true),
    winner: null,
    winReason: null,
    lastAction: null,
    actionSeq: 0,
    rngState: UNO_DEFAULT_SEED,
    ...overrides,
  };
}

function totalCards(state: UnoState): number {
  return (
    state.hands.reduce((sum, hand) => sum + hand.length, 0) +
    state.drawPile.length +
    state.discard.length
  );
}

function findFirstSeed(
  players: number,
  rank: UnoRank,
): { seed: number; state: UnoState } {
  for (let seed = 0; seed < 4000; seed += 1) {
    const state = createUnoGame({ players, seed });
    if (state.discard[0].rank === rank) return { seed, state };
  }
  throw new Error(`no seed dealt an opening ${rank}`);
}

function ruleError(code: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof UnoRuleError, `expected UnoRuleError, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  };
}

function expectCode(state: UnoState, action: UnoAction, code: string): void {
  assert.throws(() => applyUnoAction(state, action), ruleError(code));
}

/* -------------------------------------------------------------------------
 * Deck & setup
 * ----------------------------------------------------------------------- */

describe("uno deck & setup", () => {
  test("the deck is the classic 108 cards with unique ids", () => {
    const deck = createUnoDeck();
    assert.equal(deck.length, 108);
    assert.equal(deck.length, UNO_DECK_SIZE);
    assert.equal(new Set(deck.map((c) => c.id)).size, 108);
    for (const color of UNO_COLORS) {
      const own = deck.filter((c) => c.color === color);
      assert.equal(own.length, 25, `${color} has 25 cards`);
      assert.equal(own.filter((c) => c.rank === "0").length, 1);
      for (let value = 1; value <= 9; value += 1) {
        assert.equal(own.filter((c) => c.rank === String(value)).length, 2);
      }
      for (const rank of ["skip", "reverse", "draw_two"] as const) {
        assert.equal(own.filter((c) => c.rank === rank).length, 2);
      }
    }
    assert.equal(deck.filter((c) => c.rank === "wild").length, 4);
    assert.equal(deck.filter((c) => c.rank === "wild_draw_four").length, 4);
    assert.ok(
      deck
        .filter((c) => c.rank === "wild" || c.rank === "wild_draw_four")
        .every((c) => c.color === "wild"),
    );
  });

  test("card labels and points follow classic UNO", () => {
    assert.equal(UNO_HAND_SIZE, 7);
    assert.equal(UNO_MIN_PLAYERS, 2);
    assert.equal(UNO_MAX_PLAYERS, 10);
    assert.equal(unoCardLabel(red("7")), "Red 7");
    assert.equal(unoCardLabel(green("skip")), "Green Skip");
    assert.equal(unoCardLabel(blue("draw_two")), "Blue Draw Two");
    assert.equal(unoCardLabel(yellow("reverse")), "Yellow Reverse");
    assert.equal(unoCardLabel(card("wild-a", "wild", "wild")), "Wild");
    assert.equal(unoCardLabel(card("wdf-a", "wild", "wild_draw_four")), "Wild Draw Four");
    assert.equal(unoRankLabel("skip"), "Skip");
    for (const value of ["0", "1", "9"] as const) {
      assert.equal(unoCardPoints(red(value)), Number(value));
    }
    for (const rank of ["skip", "reverse", "draw_two"] as const) {
      assert.equal(unoCardPoints(red(rank)), 20);
    }
    assert.equal(unoCardPoints(card("wild-a", "wild", "wild")), 50);
    assert.equal(unoCardPoints(card("wdf-a", "wild", "wild_draw_four")), 50);
  });

  test("deals 7 cards each, deterministic by seed, for 2 to 10 players", () => {
    for (let players = 2; players <= 10; players += 1) {
      const state = createUnoGame({ players, seed: 424242 });
      const again = createUnoGame({ players, seed: 424242 });
      assert.deepEqual(state, again, "same seed is deterministic");
      assert.equal(state.players, players);
      assert.equal(state.hands.length, players);
      assert.equal(totalCards(state), 108);
      assert.equal(state.discard.length, 1);
      assert.notEqual(state.discard[0].rank, "wild_draw_four");
      assert.equal(state.actionSeq, 0);
      assert.equal(state.winner, null);
      assert.equal(state.active.every(Boolean), true);
      const dealt = state.hands.reduce((sum, hand) => sum + hand.length, 0);
      assert.ok(dealt >= players * 7);
      for (const hand of state.hands) assert.ok(hand.length >= 7);
      assert.deepEqual(state.lastAction, { type: "start", firstCard: state.discard[0] });
    }
    const other = createUnoGame({ players: 4, seed: 1 });
    const base = createUnoGame({ players: 4, seed: 2 });
    assert.notDeepEqual(other.hands, base.hands);
  });

  test("player counts outside 2–10 are rejected", () => {
    for (const players of [0, 1, 11, 2.5, Number.NaN]) {
      assert.throws(() => createUnoGame({ players }), ruleError("InvalidPlayers"));
    }
  });

  test("opening Wild: player 0 picks the colour and then plays", () => {
    const { state } = findFirstSeed(2, "wild");
    assert.equal(state.phase, "choose-color");
    assert.equal(state.activeColor, null);
    assert.equal(state.turn, 0);
    assert.deepEqual(state.pendingColor, {
      player: 0,
      cardType: "wild",
      fromPlay: false,
    });
    // Cards cannot be played until the colour is chosen.
    expectCode(
      state,
      { type: "play", player: 0, cardId: state.hands[0][0].id },
      "ChooseColor",
    );
    // Only player 0 may choose.
    expectCode(state, { type: "choose-color", player: 1, color: "green" }, "NotChoosingColor");
    const picked = applyUnoAction(state, { type: "choose-color", player: 0, color: "green" });
    assert.equal(picked.phase, "play");
    assert.equal(picked.activeColor, "green");
    assert.equal(picked.turn, 0, "player 0 still takes the first turn");
    assert.equal(picked.pendingColor, null);
    assert.equal(picked.actionSeq, 1);
    assert.equal(state.pendingColor?.player, 0, "input state is untouched");
    assert.deepEqual(picked.lastAction, {
      type: "choose-color",
      player: 0,
      color: "green",
      cardType: "wild",
      initial: true,
      target: null,
      drew: 0,
    });
  });

  test("opening Skip skips player 0", () => {
    const { state } = findFirstSeed(2, "skip");
    assert.equal(state.turn, 1);
    assert.equal(state.phase, "play");
    assert.equal(state.activeColor, state.discard[0].color);
  });

  test("opening Reverse flips direction; play starts with the next active seat", () => {
    const { state } = findFirstSeed(3, "reverse");
    assert.equal(state.direction, -1);
    assert.equal(state.turn, 2);
    assert.equal(state.phase, "play");
  });

  test("opening Draw Two makes player 0 draw 2 and skips them", () => {
    const { state } = findFirstSeed(2, "draw_two");
    assert.equal(state.turn, 1);
    assert.equal(state.hands[0].length, 9);
    assert.equal(state.hands[1].length, 7);
    assert.equal(totalCards(state), 108);
    assert.equal(state.phase, "play");
  });

  test("an opening Wild Draw Four is reshuffled and redrawn, never dealt", () => {
    for (let seed = 0; seed < 120; seed += 1) {
      for (const players of [2, 3, 4]) {
        const state = createUnoGame({ players, seed });
        assert.notEqual(state.discard[0].rank, "wild_draw_four");
        assert.equal(totalCards(state), 108);
        if (state.phase === "choose-color") {
          assert.deepEqual(state.pendingColor, {
            player: 0,
            cardType: "wild",
            fromPlay: false,
          });
        }
      }
    }
  });

  test("turn order skipping and direction helpers", () => {
    const state = makeState({
      hands: [[red("1")], [blue("1")], [green("1")], [yellow("1")]],
      active: [true, false, true, true],
      direction: 1,
    });
    assert.equal(nextActivePlayer(state, 0, 1), 2);
    assert.equal(nextActivePlayer(state, 2, 1), 3);
    assert.equal(nextActivePlayer(state, 3, 1), 0);
    assert.equal(nextActivePlayer(state, 0, 2), 3);
    assert.equal(nextActivePlayer({ ...state, direction: -1 }, 0, 1), 3);
    assert.equal(nextActivePlayer({ ...state, direction: -1 }, 0, 2), 2);
    assert.equal(pickDominantColor([red("1"), red("2"), blue("3")]), "red");
    assert.equal(pickDominantColor([blue("1"), blue("2"), green("3")]), "blue");
    assert.equal(pickDominantColor([card("wild-a", "wild", "wild")]), "red");
  });
});

/* -------------------------------------------------------------------------
 * Matching & card effects
 * ----------------------------------------------------------------------- */

describe("uno matching & action cards", () => {
  test("matching follows colour, rank and symbol; Wild always; WDF only without colour", () => {
    const top = red("7");
    assert.equal(isCardPlayable(red("5"), top, "red", [red("5")]), true);
    assert.equal(isCardPlayable(blue("5"), top, "red", [blue("5")]), false);
    assert.equal(isCardPlayable(blue("7"), top, "red", [blue("7")]), true);
    assert.equal(isCardPlayable(card("wild-a", "wild", "wild"), top, "red", []), true);
    assert.equal(
      isCardPlayable(blue("skip"), red("skip"), "red", [blue("skip")]),
      true,
      "symbol matches the top card's symbol",
    );
    assert.equal(
      isCardPlayable(card("wdf-a", "wild", "wild_draw_four"), top, "red", [
        card("wdf-a", "wild", "wild_draw_four"),
        blue("5"),
      ]),
      true,
      "no card of the active colour makes WDF legal",
    );
    assert.equal(
      isCardPlayable(card("wdf-a", "wild", "wild_draw_four"), top, "red", [
        card("wdf-a", "wild", "wild_draw_four"),
        red("2"),
      ]),
      false,
      "holding the active colour blocks WDF",
    );
    assert.equal(
      isCardPlayable(green("4"), card("wild-a", "wild", "wild"), "green", [green("4")]),
      true,
      "after a Wild, anything matching the chosen colour is legal",
    );
    assert.equal(
      isCardPlayable(red("4"), card("wild-a", "wild", "wild"), "green", [red("4")]),
      false,
    );
  });

  test("getPlayableCardIds lists legal cards only on the owner's turn", () => {
    const state = makeState({
      hands: [
        [
          red("5", "h-red-5"),
          blue("5", "h-blue-5"),
          red("7", "h-red-7"),
          blue("skip", "h-blue-skip"),
          card("h-wild", "wild", "wild"),
          card("h-wdf", "wild", "wild_draw_four"),
        ],
        [red("1", "o-red-1")],
      ],
      discard: [red("7", "top-red-7")],
      activeColor: "red",
      turn: 0,
    });
    assert.deepEqual(getPlayableCardIds(state), ["h-red-5", "h-red-7", "h-wild"]);
    assert.deepEqual(getPlayableCardIds(state, 1), []);
    assert.deepEqual(getPlayableCardIds({ ...state, turn: 1 }), ["o-red-1"]);
    assert.deepEqual(getPlayableCardIds({ ...state, phase: "finished" }), []);
    assert.deepEqual(getPlayableCardIds({ ...state, phase: "choose-color" }), []);
  });

  test("playing a number card applies it, keeps input immutable and passes the turn", () => {
    const state = makeState({
      hands: [
        [red("5", "h-red-5"), blue("3"), yellow("4")],
        [green("1")],
        [blue("2")],
      ],
      discard: [red("7", "top-red-7")],
      activeColor: "red",
      turn: 0,
      drawPile: [yellow("9")],
    });
    const before = structuredClone(state);
    const next = applyUnoAction(state, { type: "play", player: 0, cardId: "h-red-5" });
    assert.deepEqual(state, before, "original state is untouched");
    assert.equal(next.hands[0].length, 2);
    assert.equal(next.hands[0].some((c) => c.id === "h-red-5"), false);
    assert.equal(next.discard.at(-1)?.id, "h-red-5");
    assert.equal(next.activeColor, "red");
    assert.equal(next.turn, 1);
    assert.equal(next.phase, "play");
    assert.equal(next.actionSeq, 1);
    assert.deepEqual(next.lastAction, {
      type: "play",
      player: 0,
      card: red("5", "h-red-5"),
      color: null,
      calledUno: false,
      penalty: 0,
      target: null,
      effectDraw: 0,
    });
  });

  test("Skip skips the next active seat (and returns to the player with two)", () => {
    const three = makeState({
      hands: [
        [red("skip", "h-skip"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
    });
    const next = applyUnoAction(three, { type: "play", player: 0, cardId: "h-skip" });
    assert.equal(next.turn, 2);
    assert.equal(next.direction, 1);
    assert.equal(next.discard.at(-1)?.rank, "skip");

    const two = makeState({
      hands: [[red("skip", "h-skip"), blue("1"), blue("2")], [green("1")]],
      turn: 0,
    });
    const back = applyUnoAction(two, { type: "play", player: 0, cardId: "h-skip" });
    assert.equal(back.turn, 0, "two-player Skip returns the turn to the player");
  });

  test("Reverse flips direction; with two active players it acts as Skip", () => {
    const three = makeState({
      hands: [
        [green("reverse", "h-rev"), blue("1"), blue("2")],
        [yellow("1")],
        [red("1")],
      ],
      discard: [green("5", "top-green-5")],
      activeColor: "green",
      turn: 0,
    });
    const next = applyUnoAction(three, { type: "play", player: 0, cardId: "h-rev" });
    assert.equal(next.direction, -1);
    assert.equal(next.turn, 2);
    assert.equal(next.lastAction?.type, "play");

    const two = makeState({
      hands: [
        [green("reverse", "h-rev"), blue("1"), blue("2")],
        [yellow("1")],
      ],
      discard: [green("5", "top-green-5")],
      activeColor: "green",
      turn: 0,
    });
    const again = applyUnoAction(two, { type: "play", player: 0, cardId: "h-rev" });
    assert.equal(again.direction, -1);
    assert.equal(again.turn, 0, "with two players the same player goes again");
  });

  test("Draw Two makes the next seat draw 2 and skip; no stacking", () => {
    const three = makeState({
      hands: [
        [red("draw_two", "h-d2"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      discard: [red("5", "top-red-5")],
      activeColor: "red",
      turn: 0,
      drawPile: [blue("3"), blue("4"), yellow("9")],
    });
    const before = structuredClone(three);
    const next = applyUnoAction(three, { type: "play", player: 0, cardId: "h-d2" });
    assert.deepEqual(three, before);
    assert.equal(next.turn, 2, "seat 1 is skipped");
    assert.equal(next.hands[1].length, 3);
    assert.equal(next.hands[1].at(-1)?.id, "blue-4");
    assert.equal(next.hands[1].at(-2)?.id, "yellow-9");
    assert.deepEqual(next.lastAction, {
      type: "play",
      player: 0,
      card: red("draw_two", "h-d2"),
      color: null,
      calledUno: false,
      penalty: 0,
      target: 1,
      effectDraw: 2,
    });
    // The targeted player cannot answer with another Draw Two; it is seat 2's turn.
    expectCode(
      { ...next, hands: next.hands.map((h, i) => (i === 1 ? [yellow("draw_two")] : h)) },
      { type: "play", player: 1, cardId: "yellow-draw_two" },
      "NotYourTurn",
    );

    const two = makeState({
      hands: [[red("draw_two", "h-d2"), blue("1"), blue("2")], [green("1")]],
      discard: [red("5", "top-red-5")],
      activeColor: "red",
      turn: 0,
      drawPile: [blue("3"), blue("4")],
    });
    const back = applyUnoAction(two, { type: "play", player: 0, cardId: "h-d2" });
    assert.equal(back.turn, 0, "with two players the player goes again");
    assert.equal(back.hands[1].length, 3);
  });

  test("Wild can be played with a colour in one step", () => {
    const state = makeState({
      hands: [
        [card("h-wild", "wild", "wild"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
    });
    const next = applyUnoAction(state, {
      type: "play",
      player: 0,
      cardId: "h-wild",
      color: "green",
    });
    assert.equal(next.activeColor, "green");
    assert.equal(next.turn, 1);
    assert.equal(next.phase, "play");
    assert.equal(next.pendingColor, null);
    assert.deepEqual(next.lastAction, {
      type: "play",
      player: 0,
      card: card("h-wild", "wild", "wild"),
      color: "green",
      calledUno: false,
      penalty: 0,
      target: null,
      effectDraw: 0,
    });
  });

  test("Wild without a colour waits for the chooser and blocks other actions", () => {
    const state = makeState({
      hands: [
        [card("h-wild", "wild", "wild"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
    });
    const pending = applyUnoAction(state, { type: "play", player: 0, cardId: "h-wild" });
    assert.equal(pending.phase, "choose-color");
    assert.equal(pending.activeColor, null);
    assert.equal(pending.turn, 0);
    assert.equal(pending.discard.at(-1)?.id, "h-wild");
    assert.deepEqual(pending.pendingColor, {
      player: 0,
      cardType: "wild",
      fromPlay: true,
    });
    assert.equal(pending.lastAction?.type, "play");
    assert.equal(pending.lastAction?.type === "play" ? pending.lastAction.color : "x", null);

    expectCode(pending, { type: "play", player: 0, cardId: "blue-1" }, "ChooseColor");
    expectCode(pending, { type: "draw", player: 0 }, "ChooseColor");
    expectCode(pending, { type: "call-uno", player: 0 }, "ChooseColor");
    expectCode(pending, { type: "choose-color", player: 1, color: "green" }, "NotChoosingColor");

    const resolved = applyUnoAction(pending, {
      type: "choose-color",
      player: 0,
      color: "blue",
    });
    assert.equal(resolved.phase, "play");
    assert.equal(resolved.activeColor, "blue");
    assert.equal(resolved.turn, 1);
    assert.equal(resolved.pendingColor, null);
    assert.deepEqual(resolved.lastAction, {
      type: "choose-color",
      player: 0,
      color: "blue",
      cardType: "wild",
      initial: false,
      target: null,
      drew: 0,
    });
  });

  test("Wild Draw Four draws 4 and skips, and is illegal while holding the active colour", () => {
    const illegal = makeState({
      hands: [
        [card("h-wdf", "wild", "wild_draw_four"), red("3", "h-red-3")],
        [green("1")],
      ],
      turn: 0,
      drawPile: [blue("1"), blue("2"), blue("3"), blue("4")],
    });
    assert.deepEqual(getPlayableCardIds(illegal), ["h-red-3"]);
    expectCode(
      illegal,
      { type: "play", player: 0, cardId: "h-wdf", color: "green" },
      "IllegalWildDrawFour",
    );

    const legal = makeState({
      hands: [
        [card("h-wdf", "wild", "wild_draw_four"), blue("3", "h-blue-3"), blue("4", "h-blue-4")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
      drawPile: [blue("1"), blue("2"), blue("3"), blue("4"), blue("5"), blue("6")],
    });
    const next = applyUnoAction(legal, {
      type: "play",
      player: 0,
      cardId: "h-wdf",
      color: "green",
    });
    assert.equal(next.activeColor, "green");
    assert.equal(next.turn, 2, "seat 1 draws and is skipped");
    assert.equal(next.hands[1].length, 5);
    assert.deepEqual(next.lastAction, {
      type: "play",
      player: 0,
      card: card("h-wdf", "wild", "wild_draw_four"),
      color: "green",
      calledUno: false,
      penalty: 0,
      target: 1,
      effectDraw: 4,
    });

    const deferred = applyUnoAction(legal, { type: "play", player: 0, cardId: "h-wdf" });
    assert.equal(deferred.phase, "choose-color");
    assert.deepEqual(deferred.pendingColor, {
      player: 0,
      cardType: "wild_draw_four",
      fromPlay: true,
    });
    const resolved = applyUnoAction(deferred, {
      type: "choose-color",
      player: 0,
      color: "yellow",
    });
    assert.equal(resolved.phase, "play");
    assert.equal(resolved.activeColor, "yellow");
    assert.equal(resolved.turn, 2);
    assert.equal(resolved.hands[1].length, 5);
    assert.deepEqual(resolved.lastAction, {
      type: "choose-color",
      player: 0,
      color: "yellow",
      cardType: "wild_draw_four",
      initial: false,
      target: 1,
      drew: 4,
    });

    const two = makeState({
      hands: [
        [card("h-wdf", "wild", "wild_draw_four"), blue("3"), blue("4")],
        [green("1")],
      ],
      turn: 0,
      drawPile: [blue("1"), blue("2"), blue("3"), blue("4")],
    });
    const back = applyUnoAction(two, {
      type: "play",
      player: 0,
      cardId: "h-wdf",
      color: "red",
    });
    assert.equal(back.turn, 0, "two players: the WDF player goes again");
    assert.equal(back.hands[1].length, 5);
  });
});

/* -------------------------------------------------------------------------
 * Drawing, UNO call, wins and resignations
 * ----------------------------------------------------------------------- */

describe("uno drawing, UNO call, wins & resignation", () => {
  test("drawing an unplayable card ends the turn automatically", () => {
    const state = makeState({
      hands: [[red("1"), red("2")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      turn: 0,
      drawPile: [yellow("7")],
    });
    const next = applyUnoAction(state, { type: "draw", player: 0 });
    assert.equal(next.hands[0].length, 3);
    assert.equal(next.hands[0].at(-1)?.id, "yellow-7");
    assert.equal(next.phase, "play");
    assert.equal(next.turn, 1);
    assert.equal(next.drawnCardId, null);
    assert.equal(next.actionSeq, 1);
    assert.deepEqual(next.lastAction, {
      type: "draw",
      player: 0,
      count: 1,
      playable: false,
    });
  });

  test("drawing a playable card allows playing only that card or passing", () => {
    const state = makeState({
      hands: [[blue("4", "h-blue-4"), red("1", "h-red-1")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      turn: 0,
      drawPile: [blue("9", "drawn-blue-9")],
    });
    const drawn = applyUnoAction(state, { type: "draw", player: 0 });
    assert.equal(drawn.phase, "drawn");
    assert.equal(drawn.drawnCardId, "drawn-blue-9");
    assert.equal(drawn.turn, 0);
    assert.equal(drawn.hands[0].length, 3);
    assert.deepEqual(drawn.lastAction, {
      type: "draw",
      player: 0,
      count: 1,
      playable: true,
    });
    assert.deepEqual(getPlayableCardIds(drawn), ["drawn-blue-9"]);

    // Drawing again, passing out of turn, or playing another card is refused.
    expectCode(drawn, { type: "draw", player: 0 }, "MustPlayDrawn");
    expectCode(drawn, { type: "pass", player: 1 }, "NotYourTurn");
    expectCode(drawn, { type: "play", player: 0, cardId: "h-blue-4" }, "MustPlayDrawn");
    expectCode(drawn, { type: "play", player: 0, cardId: "h-red-1" }, "MustPlayDrawn");

    const passed = applyUnoAction(drawn, { type: "pass", player: 0 });
    assert.equal(passed.phase, "play");
    assert.equal(passed.drawnCardId, null);
    assert.equal(passed.turn, 1);
    assert.equal(passed.hands[0].length, 3);
    assert.deepEqual(passed.lastAction, { type: "pass", player: 0 });

    const played = applyUnoAction(drawn, {
      type: "play",
      player: 0,
      cardId: "drawn-blue-9",
    });
    assert.equal(played.phase, "play");
    assert.equal(played.drawnCardId, null);
    assert.equal(played.turn, 1);
    assert.equal(played.discard.at(-1)?.id, "drawn-blue-9");
    assert.equal(played.hands[0].length, 2);
  });

  test("pass without drawing is refused", () => {
    const state = makeState({ hands: [[red("1")], [blue("1")]], turn: 0 });
    expectCode(state, { type: "pass", player: 0 }, "NothingToPass");
  });

  test("an empty draw pile recycles the discard pile except its top card", () => {
    const state = makeState({
      hands: [[red("4", "h-red-4")], [yellow("5")]],
      discard: [red("1", "old-1"), blue("2", "old-2"), green("3", "top-green-3")],
      activeColor: "green",
      turn: 0,
      drawPile: [],
      rngState: 99,
    });
    const next = applyUnoAction(state, { type: "draw", player: 0 });
    assert.equal(next.discard.length, 1);
    assert.equal(next.discard[0].id, "top-green-3");
    assert.equal(next.hands[0].length, 2);
    assert.equal(next.drawPile.length, 1);
    assert.ok(["old-1", "old-2"].includes(next.drawPile[0].id));
    assert.equal(totalCards(next), totalCards(state));
    // Deterministic for a given rngState.
    const again = applyUnoAction(state, { type: "draw", player: 0 });
    assert.deepEqual(again.hands[0], next.hands[0]);
  });

  test("an empty pile with only the top card draws nothing", () => {
    const state = makeState({
      hands: [[blue("2")], [green("3")]],
      discard: [red("1", "only-red-1")],
      activeColor: "red",
      turn: 0,
      drawPile: [],
    });
    const next = applyUnoAction(state, { type: "draw", player: 0 });
    assert.equal(next.hands[0].length, 1);
    assert.equal(next.turn, 1);
    assert.deepEqual(next.lastAction, {
      type: "draw",
      player: 0,
      count: 0,
      playable: false,
    });
  });

  test("an effect draws only as many cards as remain available", () => {
    const state = makeState({
      hands: [[red("draw_two", "h-d2"), blue("1"), blue("2")], [green("1")]],
      discard: [red("9", "old-red-9")],
      activeColor: "red",
      turn: 0,
      drawPile: [],
    });
    // Only old-red-9 can be recycled (the played Draw Two stays on top).
    const next = applyUnoAction(state, { type: "play", player: 0, cardId: "h-d2" });
    assert.equal(next.hands[1].length, 2);
    assert.equal(next.hands[1].at(-1)?.id, "old-red-9");
    assert.equal(next.lastAction?.type === "play" ? next.lastAction.effectDraw : -1, 1);
    assert.equal(totalCards(next), totalCards(state));
  });

  test("forgetting to call UNO before playing down to one card draws 2", () => {
    const state = makeState({
      hands: [[red("5", "h-red-5"), blue("7")], [green("1")]],
      discard: [red("3", "top-red-3")],
      activeColor: "red",
      turn: 0,
      drawPile: [yellow("1"), yellow("2"), yellow("3")],
    });
    const next = applyUnoAction(state, { type: "play", player: 0, cardId: "h-red-5" });
    assert.equal(next.hands[0].length, 3, "one card left plus two penalty cards");
    assert.equal(next.unoCalled, false);
    assert.deepEqual(next.lastAction, {
      type: "play",
      player: 0,
      card: red("5", "h-red-5"),
      color: null,
      calledUno: false,
      penalty: 2,
      target: null,
      effectDraw: 0,
    });
    assert.equal(next.turn, 1);
  });

  test("calling UNO with two cards protects the second-to-last card", () => {
    const state = makeState({
      hands: [[red("5", "h-red-5"), blue("7")], [green("1"), green("2")]],
      discard: [red("3", "top-red-3")],
      activeColor: "red",
      turn: 0,
      drawPile: [yellow("1"), yellow("2"), yellow("3")],
    });
    const called = applyUnoAction(state, { type: "call-uno", player: 0 });
    assert.equal(called.unoCalled, true);
    assert.equal(called.actionSeq, 1);
    assert.deepEqual(called.lastAction, { type: "call-uno", player: 0 });
    expectCode(called, { type: "call-uno", player: 0 }, "AlreadyCalled");

    const played = applyUnoAction(called, { type: "play", player: 0, cardId: "h-red-5" });
    assert.equal(played.hands[0].length, 1, "no penalty after calling UNO");
    assert.equal(played.unoCalled, false);
    assert.deepEqual(played.lastAction, {
      type: "play",
      player: 0,
      card: red("5", "h-red-5"),
      color: null,
      calledUno: true,
      penalty: 0,
      target: null,
      effectDraw: 0,
    });
    // The call belongs to that turn only: the next player has not called.
    assert.equal(played.turn, 1);
  });

  test("call-uno requires exactly two cards and the player's own turn", () => {
    const three = makeState({
      hands: [[red("1"), red("2"), red("3")], [blue("1")]],
      turn: 0,
    });
    expectCode(three, { type: "call-uno", player: 0 }, "CannotCallUno");
    const offTurn = makeState({
      hands: [[red("1"), red("2")], [blue("1"), blue("2")]],
      turn: 1,
    });
    expectCode(offTurn, { type: "call-uno", player: 0 }, "NotYourTurn");
    const one = makeState({
      hands: [[red("1")], [blue("1")]],
      turn: 0,
    });
    expectCode(one, { type: "call-uno", player: 0 }, "CannotCallUno");
  });

  test("calling UNO is lost again after drawing", () => {
    const state = makeState({
      hands: [[red("1"), red("2")], [green("1")]],
      discard: [blue("2")],
      activeColor: "blue",
      turn: 0,
      drawPile: [yellow("7")],
    });
    const called = applyUnoAction(state, { type: "call-uno", player: 0 });
    const drawn = applyUnoAction(called, { type: "draw", player: 0 });
    assert.equal(drawn.unoCalled, false);
    assert.equal(drawn.hands[0].length, 3);
    assert.equal(drawn.turn, 1);
  });

  test("emptying the hand wins immediately; finished games reject actions", () => {
    const state = makeState({
      hands: [[red("5", "last-red-5")], [green("1")]],
      turn: 0,
    });
    const won = applyUnoAction(state, { type: "play", player: 0, cardId: "last-red-5" });
    assert.equal(won.phase, "finished");
    assert.equal(won.winner, 0);
    assert.equal(won.winReason, "empty-hand");
    assert.equal(won.unoCalled, false);
    assert.equal(isUnoFinished(won), true);
    assert.equal(isUnoFinished(state), false);
    expectCode(won, { type: "draw", player: 1 }, "Finished");
    expectCode(won, { type: "resign", player: 1 }, "Finished");
  });

  test("a Wild as the last card wins at once with a colour or after choosing", () => {
    const withColor = makeState({
      hands: [[card("h-wild", "wild", "wild")], [green("1")]],
      turn: 0,
    });
    const immediate = applyUnoAction(withColor, {
      type: "play",
      player: 0,
      cardId: "h-wild",
      color: "blue",
    });
    assert.equal(immediate.phase, "finished");
    assert.equal(immediate.winner, 0);
    assert.equal(immediate.winReason, "empty-hand");

    const deferred = applyUnoAction(withColor, { type: "play", player: 0, cardId: "h-wild" });
    assert.equal(deferred.phase, "choose-color");
    assert.equal(deferred.winner, null);
    assert.equal(deferred.hands[0].length, 0);
    const finished = applyUnoAction(deferred, {
      type: "choose-color",
      player: 0,
      color: "green",
    });
    assert.equal(finished.phase, "finished");
    assert.equal(finished.winner, 0);
    assert.equal(finished.winReason, "empty-hand");
    assert.equal(finished.activeColor, "green");
    assert.equal(finished.lastAction?.type, "choose-color");
  });

  test("a Wild that empties the hand after calling UNO also wins", () => {
    const state = makeState({
      hands: [[red("5", "h-red-5"), card("h-wild", "wild", "wild")], [green("1")]],
      turn: 0,
      drawPile: [blue("9")],
    });
    const called = applyUnoAction(state, { type: "call-uno", player: 0 });
    const played = applyUnoAction(called, { type: "play", player: 0, cardId: "h-red-5" });
    assert.equal(played.hands[0].length, 1);
    assert.equal(played.turn, 1);
    // Seat 1 cannot play and draws; the turn returns to seat 0 with one card.
    const back = applyUnoAction(played, { type: "draw", player: 1 });
    assert.equal(back.turn, 0);
    const won = applyUnoAction(back, {
      type: "play",
      player: 0,
      cardId: "h-wild",
      color: "green",
    });
    assert.equal(won.phase, "finished");
    assert.equal(won.winner, 0);
    assert.equal(won.winReason, "empty-hand");
    assert.equal(won.lastAction?.type === "play" ? won.lastAction.color : null, "green");
  });

  test("resigning returns the hand to the draw pile and advances the turn", () => {
    const state = makeState({
      hands: [
        [red("1", "p0-a"), blue("2", "p0-b")],
        [green("3")],
        [yellow("4")],
      ],
      turn: 0,
      drawPile: [blue("5", "pile-blue-5")],
      phase: "drawn",
      drawnCardId: "p0-a",
      unoCalled: true,
    });
    const next = applyUnoAction(state, { type: "resign", player: 0 });
    assert.deepEqual(next.active, [false, true, true]);
    assert.deepEqual(next.hands[0], []);
    assert.equal(next.drawPile.length, 3, "returned cards join the draw pile");
    assert.equal(next.turn, 1);
    assert.equal(next.phase, "play");
    assert.equal(next.drawnCardId, null);
    assert.equal(next.unoCalled, false);
    assert.equal(next.actionSeq, 1);
    assert.deepEqual(next.lastAction, { type: "resign", player: 0 });
    assert.equal(totalCards(next), totalCards(state));
    expectCode(next, { type: "draw", player: 0 }, "Eliminated");
  });

  test("resigning off-turn leaves the active player's drawn card and flags intact", () => {
    const state = makeState({
      hands: [[red("1")], [green("2", "g2"), blue("3", "g3")], [yellow("4")]],
      turn: 1,
      phase: "drawn",
      drawnCardId: "g3",
      unoCalled: true,
      drawPile: [blue("5")],
    });
    const next = applyUnoAction(state, { type: "resign", player: 2 });
    assert.deepEqual(next.active, [true, true, false]);
    assert.equal(next.turn, 1);
    assert.equal(next.phase, "drawn");
    assert.equal(next.drawnCardId, "g3");
    assert.equal(next.unoCalled, true);
    assert.deepEqual(next.hands[2], []);
  });

  test("resigning while choosing a Wild colour resolves the card first", () => {
    const state = makeState({
      hands: [
        [blue("3", "p0-blue-3")],
        [green("1")],
        [yellow("2")],
      ],
      turn: 0,
      phase: "choose-color",
      pendingColor: { player: 0, cardType: "wild", fromPlay: true },
      activeColor: null,
      discard: [card("h-wild", "wild", "wild")],
    });
    const next = applyUnoAction(state, { type: "resign", player: 0 });
    assert.equal(next.pendingColor, null);
    assert.equal(next.phase, "play");
    assert.equal(next.activeColor, "blue", "dominant colour of the resigning hand");
    assert.deepEqual(next.active, [false, true, true]);
    assert.equal(next.turn, 1);
    assert.equal(next.phase, "play");
    assert.deepEqual(next.lastAction, { type: "resign", player: 0 });
    assert.equal(next.drawPile.length, 1, "hand returned after resolving the wild");
  });

  test("the last player standing wins when everyone else resigns", () => {
    const two = makeState({
      hands: [[red("1")], [green("2")]],
      turn: 0,
    });
    const next = applyUnoAction(two, { type: "resign", player: 0 });
    assert.equal(next.phase, "finished");
    assert.equal(next.winner, 1);
    assert.equal(next.winReason, "last-active");
    assert.equal(next.turn, 1);
    assert.deepEqual(next.active, [false, true]);
    assert.equal(isUnoFinished(next), true);
    expectCode(next, { type: "draw", player: 1 }, "Finished");

    const three = makeState({
      hands: [[red("1")], [green("2")], [yellow("3")]],
      turn: 0,
    });
    const afterOne = applyUnoAction(three, { type: "resign", player: 2 });
    assert.equal(afterOne.phase, "play");
    assert.equal(afterOne.winner, null);
    const afterTwo = applyUnoAction(afterOne, { type: "resign", player: 0 });
    assert.equal(afterTwo.phase, "finished");
    assert.equal(afterTwo.winner, 1);
    assert.equal(afterTwo.winReason, "last-active");
  });

  test("error codes cover invalid seats, turns, cards, colours and actions", () => {
    const state = makeState({
      hands: [
        [red("1", "h-red-1"), blue("1", "h-blue-1"), card("h-wild", "wild", "wild")],
        [green("2")],
      ],
      discard: [red("7", "top-red-7")],
      activeColor: "red",
      turn: 0,
      drawPile: [blue("9")],
    });
    expectCode(state, { type: "play", player: 5, cardId: "h-red-1" }, "InvalidPlayer");
    expectCode(state, { type: "play", player: -1, cardId: "h-red-1" }, "InvalidPlayer");
    expectCode(state, { type: "play", player: 1, cardId: "green-2" }, "NotYourTurn");
    expectCode(state, { type: "draw", player: 1 }, "NotYourTurn");
    expectCode(state, { type: "play", player: 0, cardId: "missing" }, "NotInHand");
    expectCode(state, { type: "play", player: 0, cardId: "h-blue-1" }, "IllegalPlay");
    expectCode(
      state,
      { type: "play", player: 0, cardId: "h-wild", color: "purple" as unknown as UnoColor },
      "InvalidColor",
    );
    expectCode(state, { type: "choose-color", player: 0, color: "red" }, "NoColorChoice");
    expectCode(
      state,
      { type: "bogus", player: 0 } as unknown as UnoAction,
      "InvalidAction",
    );
    const corrupted = { ...state, discard: [] };
    expectCode(corrupted, { type: "draw", player: 0 }, "CorruptState");
    assert.equal(tryApplyUnoAction(state, { type: "draw", player: 1 }), null);
    const legal = tryApplyUnoAction(state, { type: "play", player: 0, cardId: "h-red-1" });
    assert.ok(legal);
    assert.equal(legal?.actionSeq, 1);
  });
});

/* -------------------------------------------------------------------------
 * Redaction
 * ----------------------------------------------------------------------- */

describe("uno redaction", () => {
  test("publicUnoState exposes only the viewer's hand and public counts", () => {
    const state = createUnoGame({ players: 3, seed: 1717986918 });
    const pub0 = publicUnoState(state, 0);
    const pub1 = publicUnoState(state, 1);
    const spect = publicUnoState(state, null);
    const invalid = publicUnoState(state, 99);

    assert.equal(pub0.yourIndex, 0);
    assert.equal(pub1.yourIndex, 1);
    assert.deepEqual(pub0.yourHand, state.hands[0]);
    assert.deepEqual(pub1.yourHand, state.hands[1]);
    assert.notEqual(pub0.yourHand, state.hands[0], "hands are copied");
    assert.deepEqual(pub0.handCounts, [7, 7, 7]);
    assert.equal(pub0.players, 3);
    assert.equal(pub0.drawPileCount, state.drawPile.length);
    assert.equal(pub0.discardCount, 1);
    assert.deepEqual(pub0.topCard, state.discard[0]);
    assert.equal(pub0.turn, state.turn);
    assert.equal(pub0.phase, state.phase);
    for (const snapshot of [pub0, pub1, spect]) {
      assert.equal("hands" in snapshot, false);
      assert.equal("drawPile" in snapshot, false);
      assert.equal("rngState" in snapshot, false);
    }
    // No other hand's card id leaks into the serialized snapshot.
    const serialized = JSON.stringify(pub0);
    for (const other of [state.hands[1], state.hands[2]]) {
      const ownOrTop = new Set([
        ...state.hands[0].map((card) => card.id),
        state.discard[0].id,
      ]);
      for (const card of other) {
        if (!ownOrTop.has(card.id) && !state.drawPile.some((c) => c.id === card.id)) {
          assert.equal(serialized.includes(card.id), false);
        }
      }
    }
    assert.equal(spect.yourIndex, null);
    assert.deepEqual(spect.yourHand, []);
    assert.equal(invalid.yourIndex, null);
    assert.deepEqual(invalid.yourHand, []);
    // Mutating the snapshot never touches the engine state.
    pub0.yourHand.pop();
    assert.equal(state.hands[0].length, 7);
  });

  test("drawnCardId is only visible to the player who drew it", () => {
    const state = makeState({
      hands: [
        [blue("4", "h-blue-4"), blue("9", "h-blue-9")],
        [green("1", "secret-green-1")],
      ],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      turn: 0,
      phase: "drawn",
      drawnCardId: "h-blue-9",
    });
    const own = publicUnoState(state, 0);
    const other = publicUnoState(state, 1);
    const spectator = publicUnoState(state, null);
    assert.equal(own.drawnCardId, "h-blue-9");
    assert.equal(other.drawnCardId, null);
    assert.equal(spectator.drawnCardId, null);
    assert.equal(JSON.stringify(other).includes("secret-green-1"), true, "own card is shown");
    assert.equal(JSON.stringify(own).includes("secret-green-1"), false, "other hand stays hidden");
  });

  test("getPublicPlayableCardIds matches engine legality from the redacted view", () => {
    const state = makeState({
      hands: [
        [red("5", "h-red-5"), blue("3", "h-blue-3"), card("h-wild", "wild", "wild")],
        [green("1")],
      ],
      discard: [red("7", "top-red-7")],
      activeColor: "red",
      turn: 0,
    });
    assert.deepEqual(getPublicPlayableCardIds(publicUnoState(state, 0)), [
      "h-red-5",
      "h-wild",
    ]);
    assert.deepEqual(getPublicPlayableCardIds(publicUnoState(state, 1)), []);
    assert.deepEqual(getPublicPlayableCardIds(publicUnoState(state, null)), []);
    const drawn = { ...state, turn: 0, phase: "drawn" as const, drawnCardId: "h-red-5" };
    assert.deepEqual(getPublicPlayableCardIds(publicUnoState(drawn, 0)), ["h-red-5"]);
    const unplayableDrawn = { ...drawn, drawnCardId: "h-blue-3" };
    assert.deepEqual(getPublicPlayableCardIds(publicUnoState(unplayableDrawn, 0)), []);
    assert.deepEqual(
      getPublicPlayableCardIds(publicUnoState({ ...state, phase: "finished" }, 0)),
      [],
    );
    assert.deepEqual(
      getPublicPlayableCardIds(publicUnoState({ ...state, phase: "choose-color" }, 0)),
      [],
    );
  });
});

/* -------------------------------------------------------------------------
 * Descriptions
 * ----------------------------------------------------------------------- */

describe("uno descriptions", () => {
  const names = ["Ada", "Bob", "Cy"];

  test("action descriptions cover opening cards, plays, effects and penalties", () => {
    assert.equal(describeUnoLastAction(null, names), null);
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("7") }, names),
      "First card: Red 7.",
    );
    assert.equal(
      describeUnoLastAction(
        { type: "start", firstCard: card("wild-a", "wild", "wild") },
        names,
      ),
      "First card: Wild. Ada chooses the starting colour.",
    );
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("skip") }, names),
      "First card: Red Skip. Ada is skipped.",
    );
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("reverse") }, names),
      "First card: Red Reverse. Play reverses direction.",
    );
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("draw_two") }, names),
      "First card: Red Draw Two. Ada draws 2 and is skipped.",
    );

    const play = (
      rank: UnoRank,
      extra: Partial<Extract<NonNullable<UnoState["lastAction"]>, { type: "play" }>> = {},
    ) =>
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: red(rank, `c-${rank}`),
          color: null,
          calledUno: false,
          penalty: 0,
          target: null,
          effectDraw: 0,
          ...extra,
        },
        names,
      );
    assert.equal(play("7"), "Ada played Red 7.");
    assert.equal(play("7", { calledUno: true }), "Ada played Red 7. UNO!");
    assert.equal(play("7", { penalty: 2 }), "Ada played Red 7. Forgot to call UNO — drew 2.");
    assert.equal(play("skip"), "Ada played Red Skip. Next player is skipped.");
    assert.equal(play("reverse"), "Ada played Red Reverse. Direction reverses.");
    assert.equal(
      play("draw_two", { target: 1, effectDraw: 2 }),
      "Ada played Red Draw Two. Bob drew 2 and is skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: card("c-wild", "wild", "wild"),
          color: "blue",
          calledUno: false,
          penalty: 0,
          target: null,
          effectDraw: 0,
        },
        names,
      ),
      "Ada played Wild. Colour is Blue.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: card("c-wild", "wild", "wild"),
          color: null,
          calledUno: false,
          penalty: 0,
          target: null,
          effectDraw: 0,
        },
        names,
      ),
      "Ada played Wild.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: card("c-wdf", "wild", "wild_draw_four"),
          color: "green",
          calledUno: false,
          penalty: 0,
          target: 1,
          effectDraw: 4,
        },
        names,
      ),
      "Ada played Wild Draw Four. Colour is Green. Bob drew 4 and is skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: card("c-wdf", "wild", "wild_draw_four"),
          color: null,
          calledUno: false,
          penalty: 0,
          target: null,
          effectDraw: 0,
        },
        names,
      ),
      "Ada played Wild Draw Four.",
    );
  });

  test("descriptions cover draws, passes, calls, colours and resignations", () => {
    assert.equal(
      describeUnoLastAction({ type: "draw", player: 0, count: 1, playable: false }, names),
      "Ada drew a card.",
    );
    assert.equal(
      describeUnoLastAction({ type: "draw", player: 0, count: 1, playable: true }, names),
      "Ada drew a card. The drawn card can be played.",
    );
    assert.equal(
      describeUnoLastAction({ type: "draw", player: 0, count: 0, playable: false }, names),
      "Ada drew no card (the pile is empty).",
    );
    assert.equal(
      describeUnoLastAction({ type: "draw", player: 0, count: 2, playable: false }, names),
      "Ada drew 2 cards.",
    );
    assert.equal(
      describeUnoLastAction({ type: "pass", player: 0 }, names),
      "Ada passed.",
    );
    assert.equal(
      describeUnoLastAction({ type: "call-uno", player: 0 }, names),
      "Ada called UNO!",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "choose-color",
          player: 0,
          color: "red",
          cardType: "wild",
          initial: true,
          target: null,
          drew: 0,
        },
        names,
      ),
      "Ada chose Red to start.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "choose-color",
          player: 0,
          color: "blue",
          cardType: "wild",
          initial: false,
          target: null,
          drew: 0,
        },
        names,
      ),
      "Ada chose Blue.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "choose-color",
          player: 0,
          color: "green",
          cardType: "wild_draw_four",
          initial: false,
          target: 1,
          drew: 4,
        },
        names,
      ),
      "Ada chose Green. Bob drew 4 and is skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "choose-color",
          player: 0,
          color: "green",
          cardType: "wild_draw_four",
          initial: false,
          target: null,
          drew: 0,
        },
        names,
        2,
      ),
      "Ada chose Green. The next player is skipped.",
    );
    assert.equal(
      describeUnoLastAction({ type: "resign", player: 2 }, names),
      "Cy resigned.",
    );
    // Missing names fall back to seat numbers.
    assert.equal(
      describeUnoLastAction({ type: "pass", player: 4 }, names.slice(0, 2)),
      "Player 5 passed.",
    );
  });

  test("result descriptions name the winner and reason", () => {
    assert.equal(
      describeUnoResult(
        { winner: 0, winReason: "empty-hand", players: 3 },
        names,
      ),
      "Ada wins — first to empty their hand.",
    );
    assert.equal(
      describeUnoResult(
        { winner: 1, winReason: "last-active", players: 3 },
        names,
      ),
      "Bob wins — last player standing.",
    );
    assert.equal(
      describeUnoResult({ winner: null, winReason: null, players: 3 }, names),
      "Game over.",
    );
    assert.equal(
      describeUnoResult({ winner: 2, winReason: "empty-hand", players: 3 }, ["A"]),
      "Player 3 wins — first to empty their hand.",
    );
  });

  test("the viewer seat named You uses second-person grammar", () => {
    const youNames = ["You", "Bob"];
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("draw_two") }, youNames),
      "First card: Red Draw Two. You draw 2 and are skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        { type: "start", firstCard: card("wild-a", "wild", "wild") },
        youNames,
      ),
      "First card: Wild. You choose the starting colour.",
    );
    assert.equal(
      describeUnoLastAction({ type: "start", firstCard: red("skip") }, youNames),
      "First card: Red Skip. You are skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 0,
          card: red("draw_two", "c-draw-two"),
          color: null,
          calledUno: false,
          penalty: 0,
          target: 1,
          effectDraw: 2,
        },
        youNames,
      ),
      "You played Red Draw Two. Bob drew 2 and is skipped.",
    );
    assert.equal(
      describeUnoLastAction(
        {
          type: "play",
          player: 1,
          card: red("draw_two", "c-draw-two"),
          color: null,
          calledUno: false,
          penalty: 0,
          target: 0,
          effectDraw: 2,
        },
        youNames,
      ),
      "Bob played Red Draw Two. You drew 2 and are skipped.",
    );
    assert.equal(
      describeUnoResult(
        { winner: 0, winReason: "empty-hand", players: 2 },
        youNames,
      ),
      "You win — first to empty your hand.",
    );
    assert.equal(
      describeUnoResult(
        { winner: 0, winReason: "last-active", players: 2 },
        youNames,
      ),
      "You win — last player standing.",
    );
  });
});
