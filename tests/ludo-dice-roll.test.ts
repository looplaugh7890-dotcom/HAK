/**
 * Ludo dice presentation tests (D25): skin id resolution and the pure roll
 * presentation helpers that keep a rolled number visible even when it has no
 * legal move, without leaking it onto the next player's board dock.
 */

import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DICE_SKIN,
  LUDO_DICE_SKINS,
  LUDO_DICE_SKIN_IDS,
  diceSkinName,
  isLudoDiceSkin,
  resolveDiceSkin,
} from "@/lib/ludo/diceSkins";
import {
  applyMove,
  createLudoGame,
  rollDice,
} from "@/lib/ludo/engine";
import { dockDiceValue, rollPresentation } from "@/lib/ludo/roll";
import {
  LUDO_HOME,
  type LudoPlayer,
  type LudoState,
} from "@/lib/ludo/types";

const TWO_PLAYERS: LudoPlayer[] = [
  { color: "red", name: "You", isBot: false },
  { color: "yellow", name: "Amber Bot", isBot: true },
];

function freshState(): LudoState {
  return createLudoGame({ players: TWO_PLAYERS });
}

function withRedTokens(state: LudoState, tokens: number[]): LudoState {
  return {
    ...state,
    tokens: {
      ...state.tokens,
      red: tokens,
      yellow: state.tokens.yellow,
      green: state.tokens.green,
      blue: state.tokens.blue,
    },
  };
}

describe("dice skins", () => {
  test("golden is the default and every listed skin resolves to itself", () => {
    assert.equal(DEFAULT_DICE_SKIN, "golden");
    assert.equal(LUDO_DICE_SKIN_IDS.length, LUDO_DICE_SKINS.length);
    for (const skin of LUDO_DICE_SKINS) {
      assert.equal(isLudoDiceSkin(skin.id), true);
      assert.equal(resolveDiceSkin(skin.id), skin.id);
      assert.equal(diceSkinName(skin.id), skin.name);
    }
    // Shared HAK skin list includes the classic gold plus extra choices.
    assert.ok(LUDO_DICE_SKIN_IDS.length >= 6);
  });

  test("unknown or malformed stored values fall back to golden", () => {
    assert.equal(resolveDiceSkin(undefined), "golden");
    assert.equal(resolveDiceSkin(null), "golden");
    assert.equal(resolveDiceSkin(""), "golden");
    assert.equal(resolveDiceSkin("gold"), "golden");
    assert.equal(resolveDiceSkin("GOLDEN"), "golden");
    assert.equal(resolveDiceSkin(42), "golden");
    assert.equal(isLudoDiceSkin("nope"), false);
    assert.equal(diceSkinName("nope"), "Golden");
  });
});

describe("roll presentation", () => {
  test("idle, move-phase and finished states have no roll result", () => {
    const fresh = freshState();
    assert.equal(rollPresentation(fresh), null);
    assert.equal(dockDiceValue(fresh), null);

    const moving = rollDice(fresh, 6);
    assert.equal(moving.phase, "move");
    // The active dock shows the rolled face while the player is choosing.
    assert.equal(dockDiceValue(moving), 6);
    const duringMove = rollPresentation(moving);
    assert.equal(duringMove?.outcome, "move");
    assert.equal(duringMove?.value, 6);
    assert.equal(duringMove?.shownInDock, true);
    assert.equal(duringMove?.rollAgain, false);
    assert.equal(duringMove?.passed, false);

    const afterMove = applyMove(moving, 0);
    assert.equal(rollPresentation(afterMove), null);
    assert.equal(dockDiceValue(afterMove), null);

    const finished: LudoState = {
      ...fresh,
      winner: "red",
      phase: "finished",
      lastAction: { kind: "roll", color: "red", dice: 4 },
    };
    assert.equal(rollPresentation(finished), null);
  });

  test("a no-move roll passes the turn and stays visible as a result", () => {
    // All tokens in the yard: a 3 cannot move.
    const rolled = rollDice(freshState(), 3);
    assert.equal(rolled.phase, "roll");
    assert.equal(rolled.turn, "yellow");
    assert.equal(rolled.dice, 3);

    // The board dock belongs to yellow now, so it must not show 3.
    assert.equal(dockDiceValue(rolled), null);

    const result = rollPresentation(rolled);
    assert.equal(result?.color, "red");
    assert.equal(result?.value, 3);
    assert.equal(result?.outcome, "no-moves");
    assert.equal(result?.shownInDock, false);
    assert.equal(result?.rollAgain, false);
    assert.equal(result?.passed, true);
    assert.match(result?.note ?? "", /turn passes/i);
  });

  test("a no-move six keeps the turn and asks the same player to roll again", () => {
    // All four red tokens are home: a 6 has no legal move.
    const homeState = withRedTokens(freshState(), [
      LUDO_HOME,
      LUDO_HOME,
      LUDO_HOME,
      LUDO_HOME,
    ]);
    const rolled = rollDice(homeState, 6);
    assert.equal(rolled.phase, "roll");
    assert.equal(rolled.turn, "red");

    // No dock face in the roll phase even though the same player is up again.
    assert.equal(dockDiceValue(rolled), null);

    const result = rollPresentation(rolled);
    assert.equal(result?.color, "red");
    assert.equal(result?.value, 6);
    assert.equal(result?.outcome, "no-moves");
    assert.equal(result?.rollAgain, true);
    assert.equal(result?.passed, false);
    assert.equal(result?.shownInDock, false);
    assert.match(result?.note ?? "", /roll again/i);
  });

  test("a third consecutive six forfeits the turn and still shows the 6", () => {
    const first = rollDice(freshState(), 6);
    assert.equal(first.phase, "move");
    // Move token 0 out, then spend two more sixes.
    const afterFirstMove = applyMove(first, 0);
    assert.equal(afterFirstMove.turn, "red");
    assert.equal(afterFirstMove.sixStreak, 1);

    const second = rollDice(afterFirstMove, 6);
    assert.equal(second.phase, "move");
    const afterSecondMove = applyMove(second, 0);
    assert.equal(afterSecondMove.turn, "red");
    assert.equal(afterSecondMove.sixStreak, 2);

    const forfeited = rollDice(afterSecondMove, 6);
    assert.equal(forfeited.phase, "roll");
    assert.equal(forfeited.turn, "yellow");
    assert.equal(dockDiceValue(forfeited), null);

    const result = rollPresentation(forfeited);
    assert.equal(result?.color, "red");
    assert.equal(result?.value, 6);
    assert.equal(result?.outcome, "forfeit");
    assert.equal(result?.shownInDock, false);
    assert.equal(result?.passed, true);
    assert.match(result?.note ?? "", /forfeit/i);
  });
});
