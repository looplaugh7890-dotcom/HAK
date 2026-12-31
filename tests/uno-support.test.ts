/**
 * UNO bot AI, sound cues, validation and local stats tests.
 *
 * Bots are driven through complete games so every difficulty proves it only
 * ever produces legal actions and every table finishes. Sounds are derived
 * from real engine transitions; validation is checked against the same zod
 * schemas the socket server uses.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { chooseBotAction } from "@/lib/uno/bot";
import {
  applyUnoAction,
  createUnoGame,
  isUnoFinished,
  publicUnoState,
  UnoRuleError,
} from "@/lib/uno/engine";
import { unoSoundCues, unoSoundSnapshot } from "@/lib/uno/sounds";
import {
  unoActionSchema,
  unoAddBotSchema,
  unoChatSchema,
  unoCodeSchema,
  unoColorSchema,
  unoCreateSchema,
  unoJoinSchema,
  unoNameSchema,
  unoRemoveSeatSchema,
  unoUpdateBotSchema,
  unoVoiceSignalSchema,
  unoVoiceStateSchema,
} from "@/lib/uno/validation";
import { recordUnoResult, resetUnoStats } from "@/stores/uno-store";
import {
  UNO_BOT_LEVELS,
  UNO_COLORS,
  UNO_DEFAULT_SEED,
  type UnoAction,
  type UnoBotLevel,
  type UnoCard,
  type UnoCardColor,
  type UnoRank,
  type UnoState,
} from "@/lib/uno/types";

/* -------------------------------------------------------------------------
 * Helpers
 * ----------------------------------------------------------------------- */

function card(id: string, color: UnoCardColor, rank: UnoRank): UnoCard {
  return { id, color, rank };
}

const red = (rank: UnoRank, id = `red-${rank}`) => card(id, "red", rank);
const blue = (rank: UnoRank, id = `blue-${rank}`) => card(id, "blue", rank);
const green = (rank: UnoRank, id = `green-${rank}`) => card(id, "green", rank);
const yellow = (rank: UnoRank, id = `yellow-${rank}`) => card(id, "yellow", rank);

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

function fixedRng(...values: number[]): () => number {
  let index = 0;
  return () => values[index++ % values.length] ?? 0.5;
}

function totalCards(state: UnoState): number {
  return (
    state.hands.reduce((sum, hand) => sum + hand.length, 0) +
    state.drawPile.length +
    state.discard.length
  );
}

/* -------------------------------------------------------------------------
 * Bot AI
 * ----------------------------------------------------------------------- */

describe("uno bot", () => {
  test("every level returns a legal action from the opening", () => {
    for (const level of UNO_BOT_LEVELS) {
      for (const value of [0, 0.25, 0.5, 0.75, 0.99]) {
        const state = createUnoGame({ players: 3, seed: 1717986918 });
        const action = chooseBotAction(state, level, fixedRng(value));
        assert.equal(action.player, 0);
        const next = applyUnoAction(state, action);
        assert.equal(next.actionSeq, 1);
        assert.equal(totalCards(next), 108);
      }
    }
  });

  test("medium and hard call UNO at two cards; easy sometimes forgets", () => {
    const base = makeState({
      hands: [[red("5", "h-red-5"), blue("7", "h-blue-7")], [green("1")]],
      discard: [red("3", "top-red-3")],
      activeColor: "red",
      turn: 0,
      drawPile: [yellow("1"), yellow("2"), yellow("3"), yellow("4")],
    });
    for (const level of ["medium", "hard"] as const) {
      const call = chooseBotAction(base, level);
      assert.deepEqual(call, { type: "call-uno", player: 0 });
      const afterCall = applyUnoAction(base, call);
      const play = chooseBotAction(afterCall, level);
      assert.equal(play.type, "play");
      const afterPlay = applyUnoAction(afterCall, play);
      assert.equal(afterPlay.hands[0].length, 1, "no penalty after calling");
      assert.equal(
        afterPlay.lastAction?.type === "play" ? afterPlay.lastAction.penalty : -1,
        0,
      );
    }

    // Easy with a high rng value forgets to call and takes the penalty.
    const forget = chooseBotAction(base, "easy", fixedRng(0.9));
    assert.equal(forget.type, "play");
    const penalised = applyUnoAction(base, forget);
    assert.equal(penalised.hands[0].length, 3);
    assert.equal(
      penalised.lastAction?.type === "play" ? penalised.lastAction.penalty : -1,
      2,
    );
    // Easy with a low rng value does call.
    assert.deepEqual(chooseBotAction(base, "easy", fixedRng(0.1)), {
      type: "call-uno",
      player: 0,
    });
  });

  test("choose-colour picks the dominant colour for medium/hard and rng for easy", () => {
    const pending = makeState({
      hands: [
        [red("1"), red("2"), blue("3")],
        [green("1")],
      ],
      discard: [card("h-wild", "wild", "wild")],
      activeColor: null,
      phase: "choose-color",
      pendingColor: { player: 0, cardType: "wild", fromPlay: true },
      turn: 0,
    });
    assert.deepEqual(chooseBotAction(pending, "medium"), {
      type: "choose-color",
      player: 0,
      color: "red",
    });
    assert.deepEqual(chooseBotAction(pending, "hard"), {
      type: "choose-color",
      player: 0,
      color: "red",
    });
    assert.deepEqual(chooseBotAction(pending, "easy", fixedRng(0.5)), {
      type: "choose-color",
      player: 0,
      color: UNO_COLORS[2],
    });
  });

  test("bots draw when nothing is playable and play the drawn card when possible", () => {
    const stuck = makeState({
      hands: [[blue("1"), blue("2")], [green("1")]],
      activeColor: "red",
      turn: 0,
    });
    for (const level of UNO_BOT_LEVELS) {
      assert.deepEqual(chooseBotAction(stuck, level), { type: "draw", player: 0 });
    }

    const drawn = makeState({
      hands: [[blue("4", "h-blue-4"), blue("9", "drawn-blue-9"), red("2")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      phase: "drawn",
      drawnCardId: "drawn-blue-9",
      turn: 0,
    });
    for (const level of UNO_BOT_LEVELS) {
      const action = chooseBotAction(drawn, level, fixedRng(0.9));
      assert.deepEqual(action, { type: "play", player: 0, cardId: "drawn-blue-9" });
    }

    // Two cards after drawing: medium/hard call UNO first, easy may forget.
    const drawnTwo = makeState({
      hands: [[blue("9", "drawn-blue-9"), red("2")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      phase: "drawn",
      drawnCardId: "drawn-blue-9",
      turn: 0,
      drawPile: [yellow("1"), yellow("2")],
    });
    for (const level of ["medium", "hard"] as const) {
      assert.deepEqual(chooseBotAction(drawnTwo, level), {
        type: "call-uno",
        player: 0,
      });
    }
    assert.deepEqual(chooseBotAction(drawnTwo, "easy", fixedRng(0.9)), {
      type: "play",
      player: 0,
      cardId: "drawn-blue-9",
    });
  });

  test("the bot throws only when the game is already over", () => {
    const finished = makeState({
      hands: [[red("1")], [green("1")]],
      phase: "finished",
      winner: 0,
      winReason: "empty-hand",
    });
    assert.throws(() => chooseBotAction(finished, "easy"), /already over/);
  });

  test("bot-only games with every level stay legal, conserve 108 cards and finish", () => {
    const scenarios: Array<{ players: number; levels: UnoBotLevel[] }> = [
      { players: 2, levels: ["easy", "easy"] },
      { players: 2, levels: ["medium", "medium"] },
      { players: 2, levels: ["hard", "hard"] },
      { players: 3, levels: ["easy", "medium", "hard"] },
      { players: 4, levels: ["hard", "easy", "medium", "hard"] },
      { players: 10, levels: Array.from({ length: 10 }, () => "medium") },
      { players: 10, levels: Array.from({ length: 10 }, () => "hard") },
    ];
    let seed = 1;
    for (const scenario of scenarios) {
      let state = createUnoGame({ players: scenario.players, seed });
      seed += 1;
      const rng = fixedRng(0.11, 0.37, 0.73, 0.29, 0.61, 0.83, 0.47, 0.95, 0.05, 0.68);
      let steps = 0;
      while (!isUnoFinished(state) && steps < 5000) {
        const actor =
          state.phase === "choose-color" && state.pendingColor
            ? state.pendingColor.player
            : state.turn;
        const level = scenario.levels[actor % scenario.levels.length];
        let action: UnoAction;
        try {
          action = chooseBotAction(state, level, rng);
        } catch (error) {
          assert.fail(`chooseBotAction threw: ${String(error)}`);
        }
        let next: UnoState;
        try {
          next = applyUnoAction(state, action);
        } catch (error) {
          const code = error instanceof UnoRuleError ? error.code : String(error);
          assert.fail(
            `illegal bot action ${action.type} at step ${steps} (${level}, ${code})`,
          );
        }
        assert.equal(next.actionSeq, state.actionSeq + 1);
        assert.equal(totalCards(next), 108, "cards are never created or lost");
        state = next;
        steps += 1;
      }
      assert.equal(
        isUnoFinished(state),
        true,
        `${scenario.players} players (${scenario.levels.join("/")}) finished in ${steps} steps`,
      );
      assert.notEqual(state.winner, null);
      assert.ok(state.winReason === "empty-hand" || state.winReason === "last-active");
    }
  });
});

/* -------------------------------------------------------------------------
 * Sound cues
 * ----------------------------------------------------------------------- */

describe("uno sound cues", () => {
  function transition(state: UnoState, action: UnoAction) {
    const next = applyUnoAction(state, action);
    const cues = unoSoundCues(
      unoSoundSnapshot(publicUnoState(state, 0)),
      publicUnoState(next, 0),
    );
    return { next, cues };
  }

  test("first snapshot is silent and a fresh deal / rematch reset is silent", () => {
    const start = createUnoGame({ players: 2, seed: 1717986918 });
    assert.equal(unoSoundSnapshot(null), null);
    assert.deepEqual(unoSoundCues(null, publicUnoState(start, 0)), []);
    assert.deepEqual(
      unoSoundCues({ actionSeq: -1, winner: null }, publicUnoState(start, 0)),
      [],
    );
    // Rematch: actionSeq drops back to zero.
    assert.deepEqual(
      unoSoundCues(
        { actionSeq: 8, winner: 1 },
        publicUnoState(start, 0),
      ),
      [],
    );
    // Re-evaluating the same action never repeats a cue.
    const moved = transition(start, {
      type: "play",
      player: 0,
      cardId: start.hands[0].find((c) => c.color === "red")?.id ?? start.hands[0][0].id,
    });
    const snapshot = unoSoundSnapshot(publicUnoState(moved.next, 0));
    assert.deepEqual(unoSoundCues(snapshot, publicUnoState(moved.next, 0)), []);
  });

  test("number plays cue play; action and Wild cards cue special", () => {
    const numeric = makeState({
      hands: [[red("5", "h-red-5"), blue("1"), blue("2")], [green("1")]],
      turn: 0,
    });
    assert.deepEqual(
      transition(numeric, { type: "play", player: 0, cardId: "h-red-5" }).cues,
      ["play"],
    );
    const skip = makeState({
      hands: [[red("skip", "h-skip"), blue("1"), blue("2")], [green("1")]],
      turn: 0,
    });
    assert.deepEqual(
      transition(skip, { type: "play", player: 0, cardId: "h-skip" }).cues,
      ["special"],
    );
    const reverse = makeState({
      hands: [
        [red("reverse", "h-rev"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
    });
    assert.deepEqual(
      transition(reverse, { type: "play", player: 0, cardId: "h-rev" }).cues,
      ["special"],
    );
    const drawTwo = makeState({
      hands: [
        [red("draw_two", "h-d2"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      discard: [red("5", "top-red-5")],
      activeColor: "red",
      turn: 0,
      drawPile: [blue("3"), blue("4")],
    });
    assert.deepEqual(
      transition(drawTwo, { type: "play", player: 0, cardId: "h-d2" }).cues,
      ["special", "penalty"],
    );
    const wild = makeState({
      hands: [
        [card("h-wild", "wild", "wild"), blue("1"), blue("2")],
        [green("1")],
      ],
      turn: 0,
    });
    assert.deepEqual(
      transition(wild, {
        type: "play",
        player: 0,
        cardId: "h-wild",
        color: "green",
      }).cues,
      ["special"],
    );
  });

  test("missed UNO cues penalty; calling UNO cues uno", () => {
    const base = makeState({
      hands: [[red("5", "h-red-5"), blue("7")], [green("1")]],
      discard: [red("3", "top-red-3")],
      activeColor: "red",
      turn: 0,
      drawPile: [yellow("1"), yellow("2"), yellow("3")],
    });
    assert.deepEqual(
      transition(base, { type: "play", player: 0, cardId: "h-red-5" }).cues,
      ["play", "penalty"],
    );
    const called = transition(base, { type: "call-uno", player: 0 });
    assert.deepEqual(called.cues, ["uno"]);
    assert.deepEqual(
      transition(called.next, { type: "play", player: 0, cardId: "h-red-5" }).cues,
      ["play"],
    );
  });

  test("Wild colour choice cues special and WDF also cues penalty", () => {
    const wild = makeState({
      hands: [
        [card("h-wild", "wild", "wild"), blue("1"), blue("2")],
        [green("1")],
      ],
      turn: 0,
    });
    const pending = transition(wild, { type: "play", player: 0, cardId: "h-wild" });
    assert.equal(pending.next.phase, "choose-color");
    assert.deepEqual(pending.cues, ["special"]);
    const chosen = transition(pending.next, {
      type: "choose-color",
      player: 0,
      color: "blue",
    });
    assert.deepEqual(chosen.cues, ["special"]);

    const wdf = makeState({
      hands: [
        [card("h-wdf", "wild", "wild_draw_four"), blue("1"), blue("2")],
        [green("1")],
        [yellow("1")],
      ],
      turn: 0,
      drawPile: [blue("3"), blue("4"), blue("5"), blue("6")],
    });
    const wdfPending = transition(wdf, { type: "play", player: 0, cardId: "h-wdf" });
    assert.deepEqual(wdfPending.cues, ["special"]);
    assert.deepEqual(
      transition(wdfPending.next, {
        type: "choose-color",
        player: 0,
        color: "green",
      }).cues,
      ["special", "penalty"],
    );
  });

  test("draws, passes, resignations and wins cue what happened", () => {
    const nonPlayableDraw = makeState({
      hands: [[red("1")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      turn: 0,
      drawPile: [yellow("7")],
    });
    assert.deepEqual(
      transition(nonPlayableDraw, { type: "draw", player: 0 }).cues,
      ["draw"],
    );
    const emptyDraw = makeState({
      hands: [[blue("2")], [green("3")]],
      discard: [red("1")],
      activeColor: "red",
      turn: 0,
      drawPile: [],
    });
    assert.deepEqual(transition(emptyDraw, { type: "draw", player: 0 }).cues, []);

    const drawnState = makeState({
      hands: [[blue("9", "drawn-blue-9"), blue("4")], [green("1")]],
      discard: [blue("2", "top-blue-2")],
      activeColor: "blue",
      phase: "drawn",
      drawnCardId: "drawn-blue-9",
      turn: 0,
    });
    assert.deepEqual(transition(drawnState, { type: "pass", player: 0 }).cues, []);

    const three = makeState({
      hands: [[red("1")], [green("1")], [yellow("1")]],
      turn: 0,
    });
    assert.deepEqual(transition(three, { type: "resign", player: 2 }).cues, []);
    const winByResign = transition(three, { type: "resign", player: 0 });
    assert.deepEqual(winByResign.cues, []);
    assert.deepEqual(
      transition(winByResign.next, { type: "resign", player: 2 }).cues,
      ["win"],
    );

    const lastCard = makeState({
      hands: [[red("5", "last-red-5")], [green("1")]],
      turn: 0,
    });
    assert.deepEqual(
      transition(lastCard, { type: "play", player: 0, cardId: "last-red-5" }).cues,
      ["play", "win"],
    );
    const lastWild = makeState({
      hands: [[card("last-wild", "wild", "wild")], [green("1")]],
      turn: 0,
    });
    assert.deepEqual(
      transition(lastWild, {
        type: "play",
        player: 0,
        cardId: "last-wild",
        color: "blue",
      }).cues,
      ["special", "win"],
    );
    const lastWildDeferred = transition(lastWild, {
      type: "play",
      player: 0,
      cardId: "last-wild",
    });
    assert.deepEqual(lastWildDeferred.cues, ["special"]);
    assert.deepEqual(
      transition(lastWildDeferred.next, {
        type: "choose-color",
        player: 0,
        color: "red",
      }).cues,
      ["special", "win"],
    );
  });
});

/* -------------------------------------------------------------------------
 * Validation
 * ----------------------------------------------------------------------- */

describe("uno validation", () => {
  test("names and room codes are trimmed, normalised and validated", () => {
    assert.equal(unoNameSchema.parse("  Ada  "), "Ada");
    assert.equal(unoNameSchema.safeParse("").success, false);
    assert.equal(unoNameSchema.safeParse("   ").success, false);
    assert.equal(unoNameSchema.safeParse("x".repeat(21)).success, false);
    assert.equal(unoNameSchema.safeParse("A\u0001B").success, false);

    assert.equal(unoCodeSchema.parse(" ab2cd "), "AB2CD");
    assert.equal(unoCodeSchema.safeParse("AB2CD").success, true);
    assert.equal(unoCodeSchema.safeParse("AB").success, false);
    assert.equal(unoCodeSchema.safeParse("ABCD0").success, false, "0 is excluded");
    assert.equal(unoCodeSchema.safeParse("ABCDI").success, false, "I is excluded");
    assert.equal(unoCodeSchema.safeParse("ABCDO").success, false, "O is excluded");

    assert.equal(unoCreateSchema.safeParse({ name: "Ada" }).success, true);
    assert.equal(unoCreateSchema.safeParse({ name: "" }).success, false);
    assert.equal(unoJoinSchema.safeParse({ code: "ab2cd", name: "Ada" }).success, true);
    assert.equal(
      unoJoinSchema.safeParse({ code: "ab2cd", name: "Ada", token: null }).success,
      true,
    );
    assert.equal(
      unoJoinSchema.safeParse({ code: "ab2cd", name: "Ada", token: "short" }).success,
      false,
    );
  });

  test("bot and seat commands validate levels and seat bounds", () => {
    assert.equal(unoAddBotSchema.safeParse({}).success, true);
    assert.equal(unoAddBotSchema.safeParse({ level: "hard" }).success, true);
    assert.equal(unoAddBotSchema.safeParse({ level: "insane" }).success, false);
    assert.equal(unoUpdateBotSchema.safeParse({ seat: 9, level: "easy" }).success, true);
    assert.equal(unoUpdateBotSchema.safeParse({ seat: 10, level: "easy" }).success, false);
    assert.equal(unoUpdateBotSchema.safeParse({ seat: -1, level: "easy" }).success, false);
    assert.equal(unoUpdateBotSchema.safeParse({ seat: 0, level: "normal" }).success, false);
    assert.equal(unoRemoveSeatSchema.safeParse({ seat: 0 }).success, true);
    assert.equal(unoRemoveSeatSchema.safeParse({ seat: 10 }).success, false);
    assert.equal(unoRemoveSeatSchema.safeParse({ seat: -1 }).success, false);
    for (const color of UNO_COLORS) {
      assert.equal(unoColorSchema.safeParse(color).success, true);
    }
    assert.equal(unoColorSchema.safeParse("purple").success, false);
  });

  test("action requests are a validated discriminated union", () => {
    assert.equal(
      unoActionSchema.safeParse({ action: { type: "play", cardId: "red-5" } }).success,
      true,
    );
    assert.equal(
      unoActionSchema.safeParse({
        action: { type: "play", cardId: "wild-a", color: "blue" },
      }).success,
      true,
    );
    assert.equal(
      unoActionSchema.safeParse({
        action: { type: "play", cardId: "wild-a", color: "purple" },
      }).success,
      false,
    );
    assert.equal(
      unoActionSchema.safeParse({ action: { type: "play", cardId: "" } }).success,
      false,
    );
    for (const action of [
      { type: "draw" },
      { type: "pass" },
      { type: "call-uno" },
      { type: "resign" },
      { type: "choose-color", color: "green" },
    ]) {
      assert.equal(unoActionSchema.safeParse({ action }).success, true);
    }
    assert.equal(
      unoActionSchema.safeParse({ action: { type: "choose-color" } }).success,
      false,
    );
    assert.equal(
      unoActionSchema.safeParse({ action: { type: "choose-color", color: "pink" } }).success,
      false,
    );
    assert.equal(
      unoActionSchema.safeParse({ action: { type: "bogus" } }).success,
      false,
    );
    assert.equal(
      unoActionSchema.safeParse({ type: "draw" }).success,
      false,
      "actions must be wrapped in { action }",
    );
  });

  test("chat and voice payloads are validated", () => {
    const chat = unoChatSchema.safeParse({ text: "  hello  " });
    assert.equal(chat.success, true);
    if (chat.success) assert.equal(chat.data.text, "hello");
    assert.equal(unoChatSchema.safeParse({ text: "   " }).success, false);
    assert.equal(unoChatSchema.safeParse({ text: "x".repeat(281) }).success, false);
    assert.equal(unoChatSchema.safeParse({ text: "x".repeat(280) }).success, true);

    assert.equal(unoVoiceStateSchema.safeParse({ muted: true }).success, true);
    assert.equal(unoVoiceStateSchema.safeParse({ muted: false }).success, true);
    assert.equal(unoVoiceStateSchema.safeParse({ muted: "yes" }).success, false);
    assert.equal(unoVoiceStateSchema.safeParse({}).success, false);

    assert.equal(
      unoVoiceSignalSchema.safeParse({
        to: "socket-1",
        data: { type: "offer", sdp: "v=0\r\n" },
      }).success,
      true,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({
        to: "socket-1",
        data: { type: "answer", sdp: "v=0\r\n" },
      }).success,
      true,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({
        to: "socket-1",
        data: { type: "candidate", candidate: null },
      }).success,
      true,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({
        to: "socket-1",
        data: {
          type: "candidate",
          candidate: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
        },
      }).success,
      true,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({
        to: "socket-1",
        data: { type: "offer", sdp: "" },
      }).success,
      false,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({ to: "", data: { type: "offer", sdp: "v=0" } })
        .success,
      false,
    );
    assert.equal(
      unoVoiceSignalSchema.safeParse({ to: "socket-1", data: { type: "bye" } }).success,
      false,
    );
  });
});

/* -------------------------------------------------------------------------
 * Local stats store
 * ----------------------------------------------------------------------- */

describe("uno local stats store", () => {
  test("recordUnoResult counts wins, bot wins, pass-and-play and per-level records", () => {
    const storage = new Map<string, string>();
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, String(value));
        },
        removeItem: (key: string) => {
          storage.delete(key);
        },
      },
    };
    const original = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    try {
      resetUnoStats();
      recordUnoResult({ passAndPlay: false, humanWon: true, level: "medium" });
      recordUnoResult({ passAndPlay: false, humanWon: false, level: "hard" });
      recordUnoResult({ passAndPlay: true, humanWon: true, level: "easy" });

      const raw = storage.get("chessverse_uno_stats");
      assert.ok(raw, "stats are stored under the chessverse_uno_stats key");
      const stats = JSON.parse(raw) as {
        totalGames: number;
        humanWins: number;
        botWins: number;
        passAndPlay: number;
        byLevel: Record<UnoBotLevel, { games: number; humanWins: number }>;
      };
      assert.equal(stats.totalGames, 3);
      assert.equal(stats.humanWins, 2);
      assert.equal(stats.botWins, 1);
      assert.equal(stats.passAndPlay, 1);
      assert.deepEqual(stats.byLevel, {
        easy: { games: 0, humanWins: 0 },
        medium: { games: 1, humanWins: 1 },
        hard: { games: 1, humanWins: 0 },
      });

      // Corrupt storage recovers to a clean record.
      storage.set("chessverse_uno_stats", "not json");
      recordUnoResult({ passAndPlay: false, humanWon: true, level: "easy" });
      const recovered = JSON.parse(storage.get("chessverse_uno_stats") ?? "{}") as {
        totalGames: number;
        humanWins: number;
        botWins: number;
        passAndPlay: number;
        byLevel: Record<UnoBotLevel, { games: number; humanWins: number }>;
      };
      assert.equal(recovered.totalGames, 1);
      assert.equal(recovered.humanWins, 1);
      assert.equal(recovered.botWins, 0);
      assert.equal(recovered.passAndPlay, 0);
      assert.deepEqual(recovered.byLevel.easy, { games: 1, humanWins: 1 });

      resetUnoStats();
      assert.equal(storage.has("chessverse_uno_stats"), false);
    } finally {
      if (original) Object.defineProperty(globalThis, "window", original);
      else delete (globalThis as { window?: unknown }).window;
    }
  });
});
