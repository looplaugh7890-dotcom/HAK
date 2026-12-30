"use client";

import { useMemo } from "react";
import { Crown } from "lucide-react";
import { Dice } from "@/components/ludo/Dice";
import {
  LUDO_COLOR_LABELS,
  LUDO_HOME_LANES,
  LUDO_TRACK,
  LUDO_YARD_ORIGINS,
  isSafeRingIndex,
  startColorAtRingIndex,
} from "@/lib/ludo/board";
import { getLegalMoves } from "@/lib/ludo/engine";
import { computeTokenLayouts, type TokenLayout } from "@/lib/ludo/layout";
import { dockDiceValue } from "@/lib/ludo/roll";
import {
  LUDO_COLORS,
  type LudoColor,
  type LudoMove,
  type LudoPlayer,
  type LudoState,
} from "@/lib/ludo/types";
import { cn } from "@/lib/utils";

/**
 * The Ludo board (D22, visual overhaul D23).
 *
 * A 15 × 15 grid drawn with absolutely positioned cells: four saturated
 * corner yards (with each player's label), the 52-cell ring (start squares
 * carry an arrow matching the direction of travel, star squares mark the
 * safe cells) and the four private home lanes meeting in the centre. Token
 * positions come from `computeTokenLayouts`, the same pure layout used by
 * tests and hit targets, so stacked tokens spread out instead of hiding each
 * other.
 *
 * When `dice` is supplied (and the board is not `decorative`), each seated
 * team gets a dock on its own side of the frame — Red/Green above, Blue/
 * Yellow below. Only the side to move shows the die and prompt; when it is
 * this browser's turn to roll, the whole dock is a single large button.
 * The active dock shows the rolled face only while that player owes a move
 * and a blank waiting die otherwise (D25), so a no-move roll never leaks
 * onto the next player's die. Passing `onMove` makes the legal tokens
 * pulsing buttons and the destination squares dashed hints. `decorative`
 * renders a static, aria-hidden board for illustration slots.
 */

const START_GLYPH: Record<LudoColor, string> = {
  red: "→",
  green: "↓",
  yellow: "←",
  blue: "↑",
};

const CENTRE_GRADIENT =
  "conic-gradient(from -45deg, var(--ludo-green) 0 25%, var(--ludo-yellow) 0 50%, var(--ludo-blue) 0 75%, var(--ludo-red) 0 100%)";

/** Grid units (15 per board) → CSS percentage. */
function gridPercent(value: number): string {
  return `${(value / 15) * 100}%`;
}

const leftPercent = gridPercent;
const topPercent = gridPercent;

function zoneDescription(layout: TokenLayout): string {
  if (layout.zone === "yard") return "in the yard";
  if (layout.zone === "home") return "home";
  if (layout.zone === "lane") return "in the home lane";
  if (layout.progress === 0) return "on its start square";
  return `on the track, ${layout.progress} of 50`;
}

interface HintSpot {
  key: string;
  row: number;
  col: number;
  color: LudoColor;
}

/** Dice dock state for the side to move (D23). */
export interface LudoDiceControl {
  /** True when this browser may act for the side to move. */
  canAct: boolean;
  /** Disables the roll button while a command is in flight. */
  busy?: boolean;
  onRoll: () => void;
  /** Status line shown for the active side when it is not this browser's turn. */
  waitingLabel?: string;
}

export interface LudoBoardProps {
  state: LudoState;
  /** Legal moves for the side to move; computed from `state` when omitted. */
  legalMoves?: LudoMove[];
  /** Enables token and hint interactivity. Defaults to true. */
  interactive?: boolean;
  /** Called with the token index when a legal token is chosen. */
  onMove?: (tokenIndex: number) => void;
  /** When supplied, the turn die appears on the active team's side. */
  dice?: LudoDiceControl;
  /** Static illustration: no buttons or dice docks, hidden from assistive tech. */
  decorative?: boolean;
  className?: string;
}

/** Docks sit beside each team's own corner yard: Red/Green top, Blue/Yellow bottom. */
const TOP_DOCKS: readonly LudoColor[] = ["red", "green"];
const BOTTOM_DOCKS: readonly LudoColor[] = ["blue", "yellow"];

const DOCK_ALIGN: Record<LudoColor, "left" | "right"> = {
  red: "left",
  green: "right",
  blue: "left",
  yellow: "right",
};

export function LudoBoard({
  state,
  legalMoves,
  interactive = true,
  onMove,
  dice,
  decorative = false,
  className,
}: LudoBoardProps) {
  const activeColors = useMemo(
    () => new Set(state.players.map((player) => player.color)),
    [state.players],
  );

  const playerByColor = useMemo(() => {
    const map = new Map<LudoColor, LudoPlayer>();
    for (const player of state.players) map.set(player.color, player);
    return map;
  }, [state.players]);

  const layouts = useMemo(() => computeTokenLayouts(state), [state]);

  const moves = useMemo(() => {
    if (legalMoves) return legalMoves;
    if (!interactive || decorative) return [];
    return getLegalMoves(state);
  }, [legalMoves, interactive, decorative, state]);

  const legalByColor = useMemo(() => {
    const map = new Map<LudoColor, Set<number>>();
    if (!onMove || decorative) return map;
    for (const move of moves) {
      let set = map.get(move.color);
      if (!set) {
        set = new Set<number>();
        map.set(move.color, set);
      }
      set.add(move.tokenIndex);
    }
    return map;
  }, [moves, onMove, decorative]);

  const hints = useMemo<HintSpot[]>(() => {
    if (decorative || !onMove || moves.length === 0) return [];
    const seen = new Set<string>();
    const spots: HintSpot[] = [];
    for (const move of moves) {
      const tokens = {
        ...state.tokens,
        [move.color]: state.tokens[move.color].map((progress, index) =>
          index === move.tokenIndex ? move.to : progress,
        ),
      };
      const destination = computeTokenLayouts({ ...state, tokens }).find(
        (layout) =>
          layout.color === move.color && layout.tokenIndex === move.tokenIndex,
      );
      if (!destination) continue;
      const key = `${move.color}:${destination.row.toFixed(2)}:${destination.col.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      spots.push({
        key,
        row: destination.row,
        col: destination.col,
        color: move.color,
      });
    }
    return spots;
  }, [decorative, onMove, moves, state]);

  const lastMove = state.lastAction?.kind === "move" ? state.lastAction : null;
  // Keyed one-shot celebration overlay: capture shockwave or home glow.
  let fxKind: "capture" | "home" | null = null;
  if (!decorative && lastMove) {
    if ((lastMove.capturedCount ?? 0) > 0) fxKind = "capture";
    else if (lastMove.reachedHome) fxKind = "home";
  }
  const finished = state.winner !== null || state.phase === "finished";
  const activeColor = finished ? null : state.turn;
  const showDice = !decorative && dice !== undefined;
  const dockFace = dockDiceValue(state);

  const renderDock = (color: LudoColor) => {
    const player = playerByColor.get(color);
    const align = DOCK_ALIGN[color];
    if (!player) {
      // Keep the two-column alignment even when a corner is not seated.
      return (
        <div
          key={`dock-${color}`}
          className={cn("ludo-dice-slot", align === "right" && "is-right")}
          aria-hidden="true"
        />
      );
    }
    const isActive = activeColor === color;

    if (!isActive) {
      return (
        <div
          key={`dock-${color}`}
          className={cn("ludo-dice-slot", align === "right" && "is-right")}
        >
          <div className="ludo-dice-dock is-idle" data-ludo-color={color}>
            <span className="ludo-dice-idle-dot" aria-hidden="true" />
            <span className="ludo-dice-name">
              {player.name}
              {player.isBot ? <span className="ludo-dice-tag">Bot</span> : null}
            </span>
          </div>
        </div>
      );
    }

    const mine = Boolean(dice?.canAct);
    const canRoll = mine && state.phase === "roll" && !finished;
    const busy = Boolean(dice?.busy);
    let prompt: string;
    if (state.phase === "roll") {
      if (mine) {
        prompt = busy ? "Rolling…" : "Tap to roll the dice";
      } else {
        prompt = dice?.waitingLabel ?? `${player.name} is rolling…`;
      }
    } else {
      prompt = mine
        ? "Tap a glowing token to move"
        : (dice?.waitingLabel ?? `${player.name} is choosing a move…`);
    }
    const promptId = `ludo-dice-prompt-${color}`;
    const dockClass = cn(
      "ludo-dice-dock is-active",
      canRoll && !busy && "is-can-roll",
      state.phase === "move" && "is-moving",
      canRoll && "is-roll-button",
    );
    const die = (
      <Dice
        size="lg"
        value={dockFace}
        rollKey={state.rolls}
        color={color}
        label={
          dockFace === null
            ? canRoll
              ? "Die ready to roll"
              : `${player.name} is rolling`
            : `Die showing ${dockFace}`
        }
        className="ludo-dice-in-dock"
      />
    );
    const copy = (
      <span className="ludo-dice-copy">
        <span className="ludo-dice-name">
          {player.name}
          {player.isBot ? <span className="ludo-dice-tag">Bot</span> : null}
        </span>
        <span
          id={promptId}
          className={cn("ludo-dice-prompt", canRoll && !busy && "is-cta")}
        >
          {prompt}
        </span>
      </span>
    );

    if (canRoll) {
      return (
        <div
          key={`dock-${color}`}
          className={cn("ludo-dice-slot", align === "right" && "is-right")}
        >
          <button
            type="button"
            className={dockClass}
            data-ludo-color={color}
            onClick={dice?.onRoll}
            disabled={busy}
            aria-label="Roll the die"
            aria-describedby={promptId}
          >
            {die}
            {copy}
          </button>
        </div>
      );
    }

    return (
      <div
        key={`dock-${color}`}
        className={cn("ludo-dice-slot", align === "right" && "is-right")}
      >
        <div className={dockClass} data-ludo-color={color}>
          {die}
          {copy}
        </div>
      </div>
    );
  };

  return (
    <div
      className={cn(
        "ludo-board-frame",
        showDice && "has-dice",
        className,
      )}
    >
      {showDice ? (
        <div className="ludo-dice-band ludo-dice-band-top">
          {TOP_DOCKS.map(renderDock)}
        </div>
      ) : null}

      <div
        className="ludo-board"
        role={decorative ? undefined : "group"}
        aria-label={decorative ? undefined : "Ludo board"}
        aria-hidden={decorative ? true : undefined}
      >
        {/* Yards: four 6 × 6 saturated corners with a white plate and team label. */}
        {LUDO_COLORS.map((color) => {
          const [row, col] = LUDO_YARD_ORIGINS[color];
          const muted = !activeColors.has(color);
          const isTurn = activeColor === color && !muted;
          const player = playerByColor.get(color);
          const position = {
            left: leftPercent(col),
            top: topPercent(row),
          } as const;
          return (
            <div key={`yard-${color}`}>
              <div
                className={cn(
                  "ludo-yard",
                  muted && "is-muted",
                  isTurn && "is-turn",
                )}
                data-ludo-color={color}
                style={position}
                aria-hidden="true"
              >
                <span className="ludo-yard-plate" />
                {player ? (
                  <span className="ludo-yard-label">{player.name}</span>
                ) : null}
              </div>
              <div
                className={cn("ludo-yard-halo", isTurn && "is-turn")}
                data-ludo-color={color}
                style={position}
                aria-hidden="true"
              />
            </div>
          );
        })}

        {/* Main ring: 52 cells; starts carry arrows, the other safe cells stars. */}
        {LUDO_TRACK.map(([row, col], ringIndex) => {
          const startColor = startColorAtRingIndex(ringIndex);
          const star = startColor === null && isSafeRingIndex(ringIndex);
          const muted = startColor !== null && !activeColors.has(startColor);
          let glyph: string | null = null;
          if (startColor) glyph = START_GLYPH[startColor];
          else if (star) glyph = "★";
          return (
            <div
              key={`track-${ringIndex}`}
              className={cn(
                "ludo-cell",
                startColor && "ludo-cell-start",
                star && "ludo-cell-star",
                muted && "is-muted",
              )}
              data-ludo-color={startColor ?? undefined}
              data-ring={ringIndex}
              style={{ left: leftPercent(col), top: topPercent(row) }}
              aria-hidden="true"
            >
              {glyph ? <span className="ludo-cell-glyph">{glyph}</span> : null}
            </div>
          );
        })}

        {/* Private home lanes, five cells per colour. */}
        {LUDO_COLORS.map((color) => {
          const muted = !activeColors.has(color);
          return LUDO_HOME_LANES[color].map(([row, col], laneIndex) => (
            <div
              key={`lane-${color}-${laneIndex}`}
              className={cn("ludo-cell ludo-cell-lane", muted && "is-muted")}
              data-ludo-color={color}
              data-lane={laneIndex}
              style={{ left: leftPercent(col), top: topPercent(row) }}
              aria-hidden="true"
            />
          ));
        })}

        {/* Centre: four home triangles and the crown badge. */}
        <div
          className="ludo-centre"
          style={{ background: CENTRE_GRADIENT }}
          aria-hidden="true"
        >
          <span className="ludo-centre-badge">
            <Crown className="ludo-centre-crown" strokeWidth={2.2} />
          </span>
        </div>

        {/* Move celebration overlay (under the tokens, over the cells). */}
        {fxKind ? (
          <span
            key={`ludo-fx-${state.moves}-${fxKind}`}
            className={cn("ludo-fx", fxKind === "capture" ? "is-capture" : "is-home")}
            data-ludo-color={lastMove?.color}
            aria-hidden="true"
          />
        ) : null}

        {/* Destination hints (under the tokens). */}
        {hints.map((hint) => (
          <span
            key={`hint-${hint.key}`}
            className="ludo-move-hint"
            data-ludo-color={hint.color}
            style={{
              left: leftPercent(hint.col),
              top: topPercent(hint.row),
            }}
            aria-hidden="true"
          />
        ))}

        {/* Tokens. */}
        {layouts.map((layout) => {
          const legalSet = legalByColor.get(layout.color);
          const isLegal =
            !decorative &&
            legalSet !== undefined &&
            legalSet.has(layout.tokenIndex);
          const isMoved =
            lastMove !== null &&
            lastMove.color === layout.color &&
            lastMove.tokenIndex === layout.tokenIndex;
          const label = `${LUDO_COLOR_LABELS[layout.color]} token ${
            layout.tokenIndex + 1
          }, ${zoneDescription(layout)}${
            isLegal ? ". Choose to move it." : ""
          }`;
          const style = {
            left: gridPercent(layout.col),
            top: gridPercent(layout.row),
            width: gridPercent(layout.size),
            aspectRatio: "1 / 1",
          } as React.CSSProperties;

          if (decorative) {
            return (
              <span
                key={`token-${layout.color}-${layout.tokenIndex}`}
                className={cn("ludo-token", isMoved && "is-moved")}
                data-ludo-color={layout.color}
                data-zone={layout.zone}
                style={style}
                aria-hidden="true"
              />
            );
          }

          return (
            <button
              key={`token-${layout.color}-${layout.tokenIndex}`}
              type="button"
              className={cn(
                "ludo-token",
                isLegal && "is-legal",
                isMoved && "is-moved",
              )}
              data-ludo-color={layout.color}
              data-zone={layout.zone}
              data-token={layout.tokenIndex}
              style={style}
              disabled={!isLegal}
              aria-label={label}
              title={isLegal ? label : undefined}
              onClick={() => {
                if (isLegal) onMove?.(layout.tokenIndex);
              }}
            />
          );
        })}
      </div>

      {showDice ? (
        <div className="ludo-dice-band ludo-dice-band-bottom">
          {BOTTOM_DOCKS.map(renderDock)}
        </div>
      ) : null}
    </div>
  );
}
