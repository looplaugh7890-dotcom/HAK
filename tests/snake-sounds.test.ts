/**
 * Snakes & Ladders sound-cue tests: the pure mapping from state transitions
 * to cues shared by local play and live rooms.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createSnakeGame, rollDice } from "@/lib/snake/engine";
import {
  snakeSoundCues,
  snakeSoundSnapshot,
} from "@/lib/snake/sounds";
import type { SnakePlayer, SnakeState } from "@/lib/snake/types";

const TWO_PLAYERS: SnakePlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "blue", name: "Viper Bot", isBot: true },
];

function withRedPosition(state: SnakeState, position: number): SnakeState {
  return {
    ...state,
    positions: { ...state.positions, red: position },
  };
}

describe("snake sound cues", () => {
  test("first snapshot is silent and null states have no snapshot", () => {
    const state = createSnakeGame({ players: TWO_PLAYERS });
    assert.equal(snakeSoundSnapshot(null), null);
    assert.deepEqual(snakeSoundCues(null, state), []);
    assert.deepEqual(snakeSoundSnapshot(state), { rolls: 0, winner: null });
  });

  test("a plain roll cues the dice then the move", () => {
    const state = createSnakeGame({ players: TWO_PLAYERS });
    const rolled = rollDice(state, 3);
    assert.equal(rolled.lastAction?.portal, null);
    assert.equal(rolled.lastAction?.skipped, false);
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(state), rolled), [
      "dice",
      "move",
    ]);
  });

  test("a ladder climb cues the dice then the ladder", () => {
    const state = withRedPosition(createSnakeGame({ players: TWO_PLAYERS }), 8);
    const climbed = rollDice(state, 1);
    assert.equal(climbed.lastAction?.portal?.kind, "ladder");
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(state), climbed), [
      "dice",
      "ladder",
    ]);
  });

  test("a snake slide cues the dice then the snake", () => {
    const state = withRedPosition(createSnakeGame({ players: TWO_PLAYERS }), 46);
    const slid = rollDice(state, 1);
    assert.equal(slid.lastAction?.portal?.kind, "snake");
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(state), slid), [
      "dice",
      "snake",
    ]);
  });

  test("skipped overshoots and forfeits only cue the dice", () => {
    const overshootBase = withRedPosition(
      createSnakeGame({ players: TWO_PLAYERS }),
      98,
    );
    const overshoot = rollDice(overshootBase, 3);
    assert.equal(overshoot.lastAction?.skipped, true);
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(overshootBase), overshoot), [
      "dice",
    ]);

    let streak = createSnakeGame({ players: TWO_PLAYERS });
    streak = rollDice(streak, 6);
    streak = rollDice(streak, 6);
    const forfeited = rollDice(streak, 6);
    assert.equal(forfeited.lastAction?.kind, "forfeit");
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(streak), forfeited), [
      "dice",
    ]);
  });

  test("winning appends the win cue after the move or portal cue", () => {
    const plainBase = withRedPosition(
      createSnakeGame({ players: TWO_PLAYERS }),
      99,
    );
    const plainWin = rollDice(plainBase, 1);
    assert.equal(plainWin.winner, "red");
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(plainBase), plainWin), [
      "dice",
      "move",
      "win",
    ]);

    const ladderBase = withRedPosition(
      createSnakeGame({ players: TWO_PLAYERS }),
      79,
    );
    const ladderWin = rollDice(ladderBase, 1);
    assert.equal(ladderWin.winner, "red");
    assert.equal(ladderWin.lastAction?.portal?.kind, "ladder");
    assert.deepEqual(snakeSoundCues(snakeSoundSnapshot(ladderBase), ladderWin), [
      "dice",
      "ladder",
      "win",
    ]);
  });

  test("unchanged snapshots and rematch resets are silent", () => {
    const base = withRedPosition(createSnakeGame({ players: TWO_PLAYERS }), 99);
    const won = rollDice(base, 1);
    assert.equal(won.winner, "red");
    const snapshot = snakeSoundSnapshot(won);
    assert.deepEqual(snapshot, { rolls: 1, winner: "red" });
    assert.deepEqual(snakeSoundCues(snapshot, won), []);

    const fresh = createSnakeGame({ players: TWO_PLAYERS });
    assert.deepEqual(snakeSoundSnapshot(fresh), { rolls: 0, winner: null });
    assert.deepEqual(snakeSoundCues(snapshot, fresh), []);
  });
});
