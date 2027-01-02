"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { samplePortal } from "@/lib/snake/board";
import type {
  SnakeAction,
  SnakeColor,
  SnakePortal,
  SnakeState,
} from "@/lib/snake/types";
import { SNAKE_COLORS } from "@/lib/snake/types";

/**
 * Client-side replay of Snakes & Ladders actions.
 *
 * The engine resolves a roll atomically (walk + portal + result), which is
 * ideal for the server and tests but too instant to watch. This hook keeps
 * its own display positions and replays each unseen entry of
 * `state.recentActions` in order:
 *
 *  1. the token hops square by square (CSS left/top transitions),
 *  2. on a portal it glides along the real ladder/curve via `requestAnimationFrame`
 *     using `samplePortal` (the same geometry the SVG overlay draws),
 *  3. it lands with a one-shot effect (pop, ladder sparkle, snake shake,
 *     skipped-roll wobble or win burst).
 *
 * Multiple actions that arrive while one is still playing are queued and
 * replayed in order. Rematch resets, the first snapshot after mount and
 * missed history snap straight to the authoritative positions. Every state
 * update happens in asynchronous callbacks (never synchronously in the
 * effect body) to keep the React Compiler lint rules happy.
 */

export type SnakeAnimatorEffectKind =
  | "move"
  | "ladder"
  | "snake"
  | "skipped"
  | "forfeit"
  | "win";

export interface SnakeAnimatorEffect {
  /** Action id — also used as the one-shot animation key. */
  id: number;
  color: SnakeColor;
  kind: SnakeAnimatorEffectKind;
  from: number;
  landing: number | null;
  to: number;
  portal: SnakePortal | null;
}

export interface SnakePortalPoint {
  color: SnakeColor;
  x: number;
  y: number;
}

export interface SnakeAnimatorResult {
  positions: Record<SnakeColor, number> | null;
  movingColor: SnakeColor | null;
  activePortal: SnakePortal | null;
  /** Free-floating token position while gliding along a portal (viewBox units). */
  portalPoint: SnakePortalPoint | null;
  effect: SnakeAnimatorEffect | null;
  /** True while any queued action is still being replayed. */
  busy: boolean;
}

function emptyPositions(): Record<SnakeColor, number> {
  return { red: 0, green: 0, yellow: 0, blue: 0 };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const WALK_CAP_MS = 600;
const STEP_MIN_MS = 70;
const STEP_MAX_MS = 120;
const LADDER_TRAVEL_MS = 560;
const SNAKE_TRAVEL_MS = 660;
const SKIPPED_HOLD_MS = 520;
const LADDER_HOLD_MS = 420;
const SNAKE_HOLD_MS = 520;
const WIN_HOLD_MS = 420;
const MOVE_HOLD_MS = 140;

export function useSnakeAnimator(state: SnakeState | null): SnakeAnimatorResult {
  const [positions, setPositions] = useState<Record<SnakeColor, number> | null>(null);
  const [movingColor, setMovingColor] = useState<SnakeColor | null>(null);
  const [activePortal, setActivePortal] = useState<SnakePortal | null>(null);
  const [portalPoint, setPortalPoint] = useState<SnakePortalPoint | null>(null);
  const [effect, setEffect] = useState<SnakeAnimatorEffect | null>(null);
  const [busy, setBusy] = useState(false);

  const stateRef = useRef<SnakeState | null>(state);
  const seenRef = useRef<number | null>(null);
  const queueRef = useRef<SnakeAction[]>([]);
  const runningRef = useRef(false);
  const tokenRef = useRef(0);
  const displayRef = useRef<Record<SnakeColor, number>>(emptyPositions());

  const applyPositions = useCallback((next: Record<SnakeColor, number>) => {
    displayRef.current = { ...next };
    setPositions({ ...next });
  }, []);

  const animateAction = useCallback(
    async (action: SnakeAction, token: number): Promise<void> => {
      const current = () => tokenRef.current === token;
      const emitEffect = (kind: SnakeAnimatorEffectKind) => {
        setEffect({
          id: action.id,
          color: action.color,
          kind,
          from: action.from,
          landing: action.landing,
          to: action.to,
          portal: action.portal,
        });
      };

      setEffect(null);
      setActivePortal(null);
      setPortalPoint(null);
      setMovingColor(action.color);

      // Forfeit (third six) and overshoot rolls never move the token.
      if (action.kind === "forfeit" || action.skipped) {
        await sleep(60);
        if (!current()) return;
        emitEffect(action.kind === "forfeit" ? "forfeit" : "skipped");
        setMovingColor(null);
        await sleep(SKIPPED_HOLD_MS);
        return;
      }

      // Step-by-step walk from `from` to the square the die reached.
      if (action.landing !== null) {
        const steps = action.landing - action.from;
        if (steps > 0) {
          const stepMs = Math.min(
            STEP_MAX_MS,
            Math.max(STEP_MIN_MS, Math.round(WALK_CAP_MS / steps)),
          );
          for (let step = 1; step <= steps; step += 1) {
            if (!current()) return;
            const next = {
              ...displayRef.current,
              [action.color]: action.from + step,
            };
            displayRef.current = next;
            setPositions(next);
            await sleep(stepMs);
          }
          if (!current()) return;
        }
      }

      const landed = action.landing ?? action.from;
      if (displayRef.current[action.color] !== landed) {
        applyPositions({ ...displayRef.current, [action.color]: landed });
      }

      if (action.portal) {
        const portal = action.portal;
        // A short beat on the portal square before the ride.
        await sleep(portal.kind === "snake" ? 170 : 120);
        if (!current()) return;
        setActivePortal(portal);
        const duration = portal.kind === "ladder" ? LADDER_TRAVEL_MS : SNAKE_TRAVEL_MS;
        await new Promise<void>((resolve) => {
          const start =
            typeof performance !== "undefined" ? performance.now() : Date.now();
          const frame = (now: number) => {
            if (!current()) {
              resolve();
              return;
            }
            const progress = Math.min(1, Math.max(0, (now - start) / duration));
            const point = samplePortal(portal, easeInOutCubic(progress));
            setPortalPoint({ color: action.color, x: point.x, y: point.y });
            if (progress < 1) requestAnimationFrame(frame);
            else resolve();
          };
          requestAnimationFrame(frame);
        });
        if (!current()) return;
        setPortalPoint(null);
        applyPositions({ ...displayRef.current, [action.color]: action.to });
        emitEffect(action.won ? "win" : portal.kind);
        await sleep(
          action.won
            ? WIN_HOLD_MS
            : portal.kind === "ladder"
              ? LADDER_HOLD_MS
              : SNAKE_HOLD_MS,
        );
        if (!current()) return;
        setActivePortal(null);
        setMovingColor(null);
        return;
      }

      if (action.won) {
        emitEffect("win");
        await sleep(WIN_HOLD_MS);
      } else {
        emitEffect("move");
        await sleep(MOVE_HOLD_MS);
      }
      if (current()) setMovingColor(null);
    },
    [applyPositions],
  );

  const drain = useCallback(
    async (token: number): Promise<void> => {
      if (runningRef.current) return;
      runningRef.current = true;
      setBusy(true);
      while (queueRef.current.length > 0 && tokenRef.current === token) {
        const action = queueRef.current.shift();
        if (!action) break;
        await animateAction(action, token);
        if (tokenRef.current !== token) return;
      }
      if (tokenRef.current !== token) return;

      // Reconcile any drift (e.g. a snapshot that arrived mid-animation).
      const latest = stateRef.current;
      if (latest) {
        let drift = false;
        for (const color of SNAKE_COLORS) {
          if (displayRef.current[color] !== latest.positions[color]) {
            drift = true;
            break;
          }
        }
        if (drift) applyPositions(latest.positions);
      }
      runningRef.current = false;
      setBusy(false);
      setMovingColor(null);
      setActivePortal(null);
      setPortalPoint(null);
    },
    [animateAction, applyPositions],
  );

  useEffect(() => {
    stateRef.current = state;

    const resetDisplay = (next: Record<SnakeColor, number> | null) => {
      tokenRef.current += 1;
      runningRef.current = false;
      queueRef.current = [];
      if (next) displayRef.current = { ...next };
      else displayRef.current = emptyPositions();
      queueMicrotask(() => {
        setPositions(next ? { ...next } : null);
        setMovingColor(null);
        setActivePortal(null);
        setPortalPoint(null);
        setEffect(null);
        setBusy(false);
      });
    };

    if (!state) {
      seenRef.current = null;
      resetDisplay(null);
      return;
    }

    const seen = seenRef.current;
    // First snapshot (mount, reconnect) or a rematch / restart reset: snap.
    if (seen === null || state.actions < seen) {
      seenRef.current = state.actions;
      resetDisplay(state.positions);
      return;
    }
    if (state.actions === seen) return;

    const unseen = state.recentActions.filter((action) => action.id > seen);
    const missedTooMany = state.actions - seen > queueRef.current.length + unseen.length;
    if (unseen.length === 0 || missedTooMany) {
      seenRef.current = state.actions;
      resetDisplay(state.positions);
      return;
    }

    seenRef.current = state.actions;
    queueRef.current.push(...unseen);
    const token = tokenRef.current;
    queueMicrotask(() => {
      void drain(token);
    });
  }, [state, drain]);

  const shownPositions = positions ?? state?.positions ?? null;

  return {
    positions: shownPositions,
    movingColor,
    activePortal,
    portalPoint,
    effect,
    busy,
  };
}
