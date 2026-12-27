"use client";

import { useEffect, useRef, useState } from "react";
import { EvalBar } from "@/components/analysis/EvalBar";
import { startEngine, ENGINE_SCRIPT, type EngineSession } from "@/lib/engine/stockfish";
import { scoreToWhite, type SearchInfo } from "@/lib/engine/uci";
import type { EngineManifest } from "@/lib/engine/manifest";

/** Search depth for the live bar — shallow enough to keep up with play. */
const LIVE_DEPTH = 12;

export interface LiveEvalProps {
  /** Position being shown on the board. */
  fen: string;
  /** Side to move in that position (engine scores arrive in these terms). */
  turn: "w" | "b";
  className?: string;
}

interface LiveSnapshot {
  /** Which position these numbers belong to. */
  key: string;
  score: { cp?: number; mate?: number; depth?: number } | null;
  searching: boolean;
}

const NO_RESULT: LiveSnapshot = { key: "", score: null, searching: false };

/**
 * Live Stockfish evaluation of the current position (Phase 5, D12).
 *
 * Runs entirely in this browser at a fixed depth and shows the same
 * White-perspective numbers as the analysis page (`scoreToWhite`). It is
 * only ever rendered when the room's host enabled live evaluation *and*
 * this player opted in — the engine is not started otherwise.
 *
 * Nothing here fabricates a value: the effect body never writes React
 * state (updates arrive from engine callbacks only), and a score is always
 * labelled with the position it was computed for — a position the engine
 * has not answered yet renders as "searching", never as a stale number.
 */
export function LiveEval({ fen, turn, className }: LiveEvalProps) {
  const sessionRef = useRef<EngineSession | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveSnapshot>(NO_RESULT);

  const positionKey = `${fen}#${turn}`;
  // A snapshot from another position is treated as "not answered yet": the
  // bar shows the searching state until this position's callbacks land.
  const shown = live.key === positionKey ? live : { ...NO_RESULT, key: positionKey, searching: ready };

  // Search effect is declared first so its cleanup (`stop`) runs before the
  // engine lifecycle's `dispose` on unmount — stopping a disposed worker is
  // not a thing we want to do.
  useEffect(() => {
    const session = sessionRef.current;
    if (!ready || !session) return;

    let stale = false;
    const record = (info: SearchInfo, searching: boolean): void => {
      if (stale) return;
      setLive({
        key: positionKey,
        score: info.score
          ? { ...scoreToWhite(info.score, turn), depth: info.depth }
          : null,
        searching,
      });
    };

    session
      .analyze(fen, { depth: LIVE_DEPTH, onInfo: (info) => record(info, true) })
      .then((result) => record(result.info, false))
      .catch(() => {
        if (!stale) setLive({ key: positionKey, score: null, searching: false });
      });

    return () => {
      stale = true;
      session.stop();
    };
  }, [ready, fen, turn, positionKey]);

  // Engine lifecycle: load once while the bar is shown, dispose on unmount.
  useEffect(() => {
    let alive = true;

    const boot = async (): Promise<void> => {
      // Credit the same files the analysis page credits (engine.json is
      // written by scripts/install-engine.mjs from the package itself).
      let script: string | undefined;
      try {
        // The manifest names cache-versioned worker files, so it must never
        // come from an old HTTP/CDN cache (Hostinger's edge caches static
        // files) — use a unique query plus `no-store`.
        const response = await fetch(`/engine/engine.json?t=${Date.now()}`, {
          cache: "no-store",
        });
        if (response.ok) {
          const manifest = (await response.json()) as EngineManifest;
          script = manifest.script;
        }
      } catch {
        // Fall through to the default path below.
      }
      const session = await startEngine(script ?? ENGINE_SCRIPT);
      if (!alive) {
        session.dispose();
        return;
      }
      sessionRef.current = session;
      setReady(true);
    };

    boot().catch((cause) => {
      if (!alive) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    });

    return () => {
      alive = false;
      sessionRef.current?.dispose();
      sessionRef.current = null;
    };
  }, []);

  if (error) {
    return (
      <p className={className} role="status">
        <span className="text-xs text-muted-foreground">
          Live evaluation unavailable: {error}
        </span>
      </p>
    );
  }

  return (
    <EvalBar
      cp={shown.score?.cp}
      mate={shown.score?.mate}
      live={shown.searching}
      caption={shown.score?.depth ? `depth ${shown.score.depth}` : "searching…"}
      className={className}
    />
  );
}
