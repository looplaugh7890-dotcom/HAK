/**
 * Ludo sound-cue tests (D23 polish): the pure mapping from state transitions
 * to sound cues used by both local play and live rooms.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  applyMove,
  createLudoGame,
  getLegalMoves,
  rollDice,
} from "@/lib/ludo/engine";
import {
  ludoSoundCues,
  ludoSoundSnapshot,
} from "@/lib/ludo/sounds";
import type { LudoColor, LudoPlayer, LudoState } from "@/lib/ludo/types";

const TWO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "yellow", name: "Amber Bot", isBot: true },
];

function snapshotOf(state: LudoState | null) {
  return ludoSoundSnapshot(state);
}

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

describe("ludo sound cues", () => {
  test("first snapshot is silent and null states have no snapshot", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    assert.equal(snapshotOf(null), null);
    assert.deepEqual(ludoSoundCues(null, state), []);
    assert.deepEqual(snapshotOf(state), { rolls: 0, moves: 0, winner: null });
  });

  test("rolling the dice plays the dice cue once", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    const rolled = rollDice(state, 6);
    assert.deepEqual(ludoSoundCues(snapshotOf(state), rolled), ["dice"]);
  });

  test("a plain move plays the move cue", () => {
    const state = createLudoGame({ players: TWO_PLAYERS });
    const rolled = rollDice(state, 6);
    const moved = applyMove(rolled, 0);
    assert.equal(moved.lastAction?.kind, "move");
    assert.deepEqual(ludoSoundCues(snapshotOf(rolled), moved), ["move"]);
  });

  test("a capture plays the capture cue instead of move", () => {
    const base = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [5, -1, -1, -1],
      yellow: [32, -1, -1, -1],
    });
    const rolled = rollDice(base, 1);
    const move = getLegalMoves(rolled).find((m) => m.tokenIndex === 0);
    assert.ok(move && move.captures.length > 0, "expected a capturing move");
    const captured = applyMove(rolled, 0);
    assert.deepEqual(ludoSoundCues(snapshotOf(rolled), captured), ["capture"]);
  });

  test("reaching home plays the home cue", () => {
    const base = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [53, 20, -1, -1],
    });
    const rolled = rollDice(base, 3);
    const moved = applyMove(rolled, 0);
    assert.equal(moved.lastAction?.reachedHome, true);
    assert.equal(moved.winner, null);
    assert.deepEqual(ludoSoundCues(snapshotOf(rolled), moved), ["home"]);
  });

  test("winning plays the home cue then the win cue", () => {
    const base = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [56, 56, 56, 55],
    });
    const rolled = rollDice(base, 1);
    const won = applyMove(rolled, 3);
    assert.equal(won.winner, "red");
    assert.deepEqual(ludoSoundCues(snapshotOf(rolled), won), ["home", "win"]);
  });

  test("forfeit and no-move rolls only play the dice cue", () => {
    let state = createLudoGame({ players: TWO_PLAYERS });
    state = rollDice(state, 6);
    state = applyMove(state, 0);
    state = rollDice(state, 6);
    state = applyMove(state, 0);
    const before = snapshotOf(state);
    const forfeited = rollDice(state, 6);
    assert.equal(forfeited.lastAction?.kind, "forfeit");
    assert.equal(forfeited.moves, state.moves);
    assert.deepEqual(ludoSoundCues(before, forfeited), ["dice"]);

    // A roll with no legal move also only cues the dice.
    const stuck = createLudoGame({ players: TWO_PLAYERS });
    const noMoves = rollDice(stuck, 3);
    assert.deepEqual(ludoSoundCues(snapshotOf(stuck), noMoves), ["dice"]);
  });

  test("unchanged rebroadcasts and rematch resets are silent", () => {
    const base = withTokens(createLudoGame({ players: TWO_PLAYERS }), {
      red: [56, 56, 56, 55],
    });
    const rolled = rollDice(base, 1);
    const won = applyMove(rolled, 3);
    assert.equal(won.winner, "red");

    const wonSnapshot = snapshotOf(won);
    // Same state object (e.g. chat-driven room rebroadcast) -> no cues.
    assert.deepEqual(ludoSoundCues(wonSnapshot, won), []);
    // Rematch starts counters at zero; nothing should fire.
    const fresh = createLudoGame({ players: TWO_PLAYERS });
    assert.deepEqual(ludoSoundCues(wonSnapshot, fresh), []);
  });
});
