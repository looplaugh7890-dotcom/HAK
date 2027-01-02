"use client";

import { useMemo, type CSSProperties } from "react";
import { Crown, Flag } from "lucide-react";
import { SnakeDice } from "@/components/snake/SnakeDice";
import type { SnakeAnimatorResult } from "@/hooks/useSnakeAnimator";
import {
  SNAKE_PORTAL_BY_FROM,
  SNAKE_PORTAL_GEOMETRY,
  cellCenter,
  cellTone,
  computeTokenLayouts,
  squareToCell,
  type PortalGeometry,
} from "@/lib/snake/board";
import type { SnakeState } from "@/lib/snake/types";
import { cn } from "@/lib/utils";

/**
 * The Snakes & Ladders board.
 *
 * The logical board is a 10 x 10 serpentine grid (1 bottom-left, 100
 * top-left) with an 80-unit Start tray underneath, laid out in a 1000 x 1080
 * viewBox. Tiles and tokens are HTML positioned in percentages derived from
 * that viewBox, while ladders and snakes are one SVG overlay drawn from the
 * same `SNAKE_PORTAL_GEOMETRY` the client animator samples, so a token glides
 * along exactly the line or curve the player sees.
 *
 * When `animator` (from `useSnakeAnimator`) is supplied, token positions,
 * portal glides and one-shot effects follow its replay instead of jumping to
 * the authoritative snapshot. The top dice band shows the side to move with
 * the 3D die: when `dice.canRoll` is true the whole dock is a roll button.
 * `decorative` renders a static, aria-hidden board for previews and rules.
 */

const TOTAL_COLUMNS = 10;
const TOTAL_ROWS = 10.8;
const TILE_HEIGHT = 100 / TOTAL_ROWS;
const TRAY_TOP = (10 / TOTAL_ROWS) * 100;

const LADDER_TONES = [
  { a: "#f7c948", b: "#9a5206" },
  { a: "#f4b56a", b: "#7f430b" },
] as const;

const SNAKE_TONES = [
  { a: "#37c77c", b: "#0d6b3c" },
  { a: "#3bb7d6", b: "#0d647e" },
  { a: "#a78bfa", b: "#5636b8" },
  { a: "#fb923c", b: "#a34508" },
] as const;

/** Dice band state for the side to move. */
export interface SnakeDiceControl {
  /** True when this browser may roll for the side to move right now. */
  canRoll: boolean;
  /** Disables the roll button while a roll command is in flight. */
  busy?: boolean;
  onRoll: () => void;
  /** Shown instead of the default prompt when this browser cannot roll. */
  waitingLabel?: string;
}

export interface SnakeBoardProps {
  state: SnakeState;
  /** Replay output from `useSnakeAnimator`; omit for an instant snapshot. */
  animator?: SnakeAnimatorResult | null;
  /** When supplied (and not `decorative`), the roll die appears above the board. */
  dice?: SnakeDiceControl;
  /** Static illustration: no band, no effects, hidden from assistive tech. */
  decorative?: boolean;
  className?: string;
}

function PortalShape({
  geometry,
  active,
  ladderIndex,
  snakeIndex,
}: {
  geometry: PortalGeometry;
  active: boolean;
  ladderIndex: number;
  snakeIndex: number;
}) {
  if (geometry.kind === "ladder") {
    const tone = LADDER_TONES[ladderIndex % LADDER_TONES.length];
    return (
      <g
        className={cn("snake-portal", "is-ladder", active && "is-active")}
        style={{ "--portal-a": tone.a, "--portal-b": tone.b } as CSSProperties}
      >
        {geometry.rungs.map((rung, index) => (
          <g key={`rung-${index}`}>
            <line
              className="snake-ladder-rung-outline"
              x1={rung.x1}
              y1={rung.y1}
              x2={rung.x2}
              y2={rung.y2}
            />
            <line
              className="snake-ladder-rung"
              x1={rung.x1}
              y1={rung.y1}
              x2={rung.x2}
              y2={rung.y2}
            />
          </g>
        ))}
        {[geometry.railLeft, geometry.railRight].map((rail, index) => (
          <g key={`rail-${index}`}>
            <line
              className="snake-ladder-rail-outline"
              x1={rail.x1}
              y1={rail.y1}
              x2={rail.x2}
              y2={rail.y2}
            />
            <line
              className="snake-ladder-rail"
              x1={rail.x1}
              y1={rail.y1}
              x2={rail.x2}
              y2={rail.y2}
            />
          </g>
        ))}
      </g>
    );
  }

  const tone = SNAKE_TONES[snakeIndex % SNAKE_TONES.length];
  return (
    <g
      className={cn("snake-portal", "is-snake", active && "is-active")}
      style={{ "--portal-a": tone.a, "--portal-b": tone.b } as CSSProperties}
    >
      <path className="snake-snake-outline" d={geometry.path} />
      <path className="snake-snake-body" d={geometry.path} />
      <path className="snake-snake-shine" d={geometry.path} />
      <circle
        className="snake-snake-tail"
        cx={geometry.end.x}
        cy={geometry.end.y}
        r={5}
      />
      <circle
        className="snake-snake-head"
        cx={geometry.start.x}
        cy={geometry.start.y}
        r={16}
      />
      {geometry.eyes.map((eye, index) => (
        <g key={`eye-${index}`}>
          <circle
            className="snake-snake-eye"
            cx={eye.x}
            cy={eye.y}
            r={5}
          />
          <circle
            className="snake-snake-pupil"
            cx={eye.x}
            cy={eye.y}
            r={2.4}
          />
        </g>
      ))}
    </g>
  );
}

export function SnakeBoard({
  state,
  animator,
  dice,
  decorative = false,
  className,
}: SnakeBoardProps) {
  const displayPositions = animator?.positions ?? state.positions;
  const layouts = useMemo(
    () =>
      computeTokenLayouts({
        players: state.players,
        positions: displayPositions,
      }),
    [state.players, displayPositions],
  );

  const tiles = useMemo(
    () =>
      Array.from({ length: 100 }, (_, index) => {
        const square = index + 1;
        const { row, col } = squareToCell(square);
        const portal = SNAKE_PORTAL_BY_FROM.get(square) ?? null;
        return {
          square,
          row,
          col,
          tone: cellTone(row, col),
          portalKind: portal?.kind ?? null,
        };
      }),
    [],
  );

  const portalShapes = useMemo(() => {
    const ladderGeometries = SNAKE_PORTAL_GEOMETRY.filter(
      (geometry) => geometry.kind === "ladder",
    );
    const snakeGeometries = SNAKE_PORTAL_GEOMETRY.filter(
      (geometry) => geometry.kind === "snake",
    );
    return SNAKE_PORTAL_GEOMETRY.map((geometry) =>
      geometry.kind === "ladder"
        ? {
            geometry,
            ladderIndex: ladderGeometries.indexOf(geometry),
            snakeIndex: 0,
          }
        : {
            geometry,
            ladderIndex: 0,
            snakeIndex: snakeGeometries.indexOf(geometry),
          },
    );
  }, []);

  const activePortal = animator?.activePortal ?? null;
  const effect = animator?.effect ?? null;
  const movingColor = animator?.movingColor ?? null;
  const finished = state.winner !== null || state.phase === "finished";
  const activeColor = finished ? (state.winner ?? state.turn) : state.turn;
  const activePlayer =
    state.players.find((player) => player.color === activeColor) ?? null;
  const showDice = !decorative && dice !== undefined;

  const canRoll =
    showDice &&
    Boolean(dice?.canRoll) &&
    !finished &&
    state.phase === "roll";
  const rollBusy = Boolean(dice?.busy);
  const showDiceButton = canRoll && !rollBusy;

  let promptText: string;
  if (finished) {
    promptText = `${activePlayer?.name ?? "Winner"} reached 100!`;
  } else if (canRoll) {
    if (rollBusy) promptText = "Rolling…";
    else if (state.sixStreak >= 2) promptText = "Roll again — another 6 forfeits!";
    else if (state.sixStreak === 1) promptText = "Rolled a 6 — roll again!";
    else promptText = "Tap to roll the die";
  } else {
    promptText =
      dice?.waitingLabel ?? `${activePlayer?.name ?? "Player"} is rolling…`;
  }
  const promptId = `snake-dice-prompt-${activeColor}`;

  const effectAnchor = (() => {
    if (!effect) return null;
    const anchorPosition =
      effect.kind === "skipped" || effect.kind === "forfeit"
        ? effect.from
        : effect.to;
    if (anchorPosition > 0) return cellCenter(anchorPosition);
    const layout = layouts.find((entry) => entry.color === effect.color);
    return layout ? { x: layout.x, y: layout.y } : null;
  })();

  let effectLabel: string | null = null;
  if (effect) {
    if (effect.kind === "ladder") effectLabel = "Ladder!";
    else if (effect.kind === "snake") effectLabel = "Snake!";
    else if (effect.kind === "skipped") effectLabel = "Exact roll needed";
    else if (effect.kind === "forfeit") effectLabel = "Three 6s — forfeit";
    else if (effect.kind === "win") effectLabel = "Winner!";
  }

  return (
    <div
      className={cn(
        "snake-board-frame",
        showDice && "has-dice",
        finished && "is-finished",
        className,
      )}
    >
      {showDice ? (
        <div className="snake-dice-band">
          {showDiceButton ? (
            <button
              type="button"
              className="snake-dice-dock is-active is-can-roll is-roll-button"
              data-snake-color={activeColor}
              onClick={dice?.onRoll}
              disabled={rollBusy}
              aria-label="Roll the die"
              aria-describedby={promptId}
            >
              <SnakeDice
                size="lg"
                value={state.dice}
                rollKey={state.rolls > 0 ? state.rolls : undefined}
                color={activeColor}
                label={
                  state.dice === null
                    ? "Die ready to roll"
                    : `Die showing ${state.dice}`
                }
                className="snake-dice-in-band"
              />
              <span className="snake-dice-copy">
                <span className="snake-dice-name">
                  {activePlayer?.name ?? "Player"}
                  {activePlayer?.isBot ? (
                    <span className="snake-dice-tag">Bot</span>
                  ) : null}
                </span>
                <span
                  id={promptId}
                  className="snake-dice-prompt is-cta"
                >
                  {promptText}
                </span>
              </span>
            </button>
          ) : (
            <div
              className={cn(
                "snake-dice-dock is-active",
                finished && "is-finished",
                canRoll && rollBusy && "is-busy",
              )}
              data-snake-color={activeColor}
            >
              <SnakeDice
                size="lg"
                value={state.dice}
                rollKey={state.rolls > 0 ? state.rolls : undefined}
                color={activeColor}
                label={
                  state.dice === null
                    ? "Die ready to roll"
                    : `Die showing ${state.dice}`
                }
                className="snake-dice-in-band"
              />
              <span className="snake-dice-copy">
                <span className="snake-dice-name">
                  {activePlayer?.name ?? "Player"}
                  {activePlayer?.isBot ? (
                    <span className="snake-dice-tag">Bot</span>
                  ) : null}
                </span>
                <span id={promptId} className="snake-dice-prompt">
                  {promptText}
                </span>
              </span>
            </div>
          )}
        </div>
      ) : null}

      <div
        className="snake-board"
        role={decorative ? undefined : "group"}
        aria-label={decorative ? undefined : "Snakes and Ladders board"}
        aria-hidden={decorative ? true : undefined}
      >
        {/* Tiles: 10 x 10 serpentine grid, four-tone pastel checker. */}
        {tiles.map((tile) => (
          <div
            key={tile.square}
            className={cn(
              "snake-tile",
              tile.square === 1 && "is-start",
              tile.square === 100 && "is-finish",
              tile.portalKind === "ladder" && "is-ladder-foot",
              tile.portalKind === "snake" && "is-snake-head",
            )}
            data-tone={tile.tone}
            style={{
              left: `${(tile.col / TOTAL_COLUMNS) * 100}%`,
              top: `${(tile.row / TOTAL_ROWS) * 100}%`,
              width: `${100 / TOTAL_COLUMNS}%`,
              height: `${TILE_HEIGHT}%`,
            }}
            aria-hidden="true"
          >
            <span className="snake-tile-number">{tile.square}</span>
            {tile.square === 100 ? (
              <Crown
                className="snake-tile-crown"
                strokeWidth={2.4}
                aria-hidden="true"
              />
            ) : null}
            {tile.square === 1 ? (
              <Flag
                className="snake-tile-start-flag"
                strokeWidth={2.4}
                aria-hidden="true"
              />
            ) : null}
          </div>
        ))}

        {/* Start tray under the board for tokens that have not rolled out yet. */}
        <div
          className="snake-tray"
          style={{ top: `${TRAY_TOP}%`, height: `${TILE_HEIGHT}%` }}
          aria-hidden="true"
        >
          <span className="snake-tray-label">Start</span>
          <span className="snake-tray-hint">
            {decorative ? "" : "Roll the die to leave the Start tray on your first turn"}
          </span>
        </div>

        {/* Portals: ladders and snakes drawn from the shared geometry. */}
        <svg
          className="snake-portals"
          viewBox="0 0 1000 1080"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          {portalShapes.map(({ geometry, ladderIndex, snakeIndex }) => {
            const active =
              activePortal !== null &&
              activePortal.kind === geometry.portal.kind &&
              activePortal.from === geometry.portal.from &&
              activePortal.to === geometry.portal.to;
            return (
              <PortalShape
                key={`${geometry.kind}-${geometry.portal.from}-${geometry.portal.to}`}
                geometry={geometry}
                active={active}
                ladderIndex={ladderIndex}
                snakeIndex={snakeIndex}
              />
            );
          })}
        </svg>

        {/* One-shot celebration / surprise overlay anchored on the token. */}
        {!decorative && effect && effectAnchor ? (
          <div
            key={`snake-fx-${effect.id}-${effect.kind}`}
            className={cn("snake-fx", `is-${effect.kind}`)}
            data-snake-color={effect.color}
            style={{
              left: `${(effectAnchor.x / 1000) * 100}%`,
              top: `${(effectAnchor.y / 1080) * 100}%`,
            }}
            aria-hidden="true"
          >
            <span className="snake-fx-ring" />
            {effect.kind === "win" ? (
              <span className="snake-fx-sparks">
                {Array.from({ length: 12 }, (_, index) => (
                  <span
                    key={index}
                    className="snake-fx-spark"
                    style={
                      {
                        "--spark-angle": `${index * 30}deg`,
                        "--spark-delay": `${(index % 4) * 40}ms`,
                      } as CSSProperties
                    }
                  />
                ))}
              </span>
            ) : null}
            {effect.kind === "ladder" ? (
              <span className="snake-fx-arrow is-up">↑</span>
            ) : null}
            {effect.kind === "snake" ? (
              <span className="snake-fx-arrow is-down">↓</span>
            ) : null}
            {effectLabel ? (
              <span className="snake-fx-badge">{effectLabel}</span>
            ) : null}
          </div>
        ) : null}

        {/* Tokens: glossy discs, one per seated player. */}
        {layouts.map((layout) => {
          const gliding =
            animator?.portalPoint != null &&
            animator.portalPoint.color === layout.color;
          const x = gliding && animator?.portalPoint ? animator.portalPoint.x : layout.x;
          const y = gliding && animator?.portalPoint ? animator.portalPoint.y : layout.y;
          const isWinner = state.winner === layout.color;
          const label =
            layout.position <= 0
              ? `${layout.name} token in the Start tray`
              : layout.position >= 100
                ? `${layout.name} token home on 100`
                : `${layout.name} token on square ${layout.position}`;
          return (
            <span
              key={layout.color}
              className={cn(
                "snake-token",
                layout.position <= 0 && "is-tray",
                movingColor === layout.color && "is-moving",
                gliding && "is-portal-gliding",
                isWinner && "is-winner",
              )}
              data-snake-color={layout.color}
              data-position={layout.position}
              style={{
                left: `${(x / 1000) * 100}%`,
                top: `${(y / 1080) * 100}%`,
                width: `${(layout.size / 1000) * 100}%`,
              }}
              role={decorative ? undefined : "img"}
              aria-label={decorative ? undefined : label}
              title={decorative ? undefined : label}
            />
          );
        })}
      </div>
    </div>
  );
}
