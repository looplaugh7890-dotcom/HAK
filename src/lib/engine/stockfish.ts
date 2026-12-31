/**
 * Stockfish Web Worker client.
 *
 * The engine ships as an unmodified build of `stockfish` (npm, GPL-3.0) in
 * `public/engine/` and is spoken to **only** over the UCI protocol through
 * `postMessage` — see docs/DECISIONS.md D2 for why that keeps the
 * application's own licence separate.
 *
 * This module is client-only: it constructs a `Worker`, so it must never be
 * imported from a server component.
 */

import {
  parseBestMove,
  parseId,
  parseInfo,
  type BestMoveResult,
  type EngineScore,
  type SearchInfo,
} from "./uci";
import type { EngineManifest } from "./manifest";

/** Default worker URL; callers that have the installed manifest pass its `script` instead. */
export const ENGINE_SCRIPT = "/engine/stockfish-19-lite-single.v2.js";

/**
 * Resolve the cache-versioned worker URL from the installed manifest.
 *
 * The manifest is fetched with a unique query and `no-store` because hosts
 * such as Hostinger cache static files for days (D18). Falls back to the
 * default script path when the manifest cannot be read.
 */
export async function resolveEngineScript(): Promise<string> {
  try {
    const response = await fetch(`/engine/engine.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (response.ok) {
      const manifest = (await response.json()) as Partial<EngineManifest>;
      if (typeof manifest.script === "string" && manifest.script.length > 0) {
        return manifest.script;
      }
    }
  } catch {
    // Fall through to the default path.
  }
  return ENGINE_SCRIPT;
}

export interface EngineIdentity {
  name: string;
  author: string;
}

/** Upper bound on MultiPV — more lines cost search time for little evidence. */
const MAX_MULTIPV = 5;

export interface AnalyzeOptions {
  /** Search depth in plies — the number shown in the UI comes from here. */
  depth: number;
  /**
   * How many lines to search (`setoption name MultiPV`). Defaults to 1.
   * The classification engine asks for 3 so it can measure how unique the
   * best move is; `info` callbacks still only ever see the primary line.
   */
  multiPv?: number;
  /** Called for every scored `info` line of the primary line, so the UI can update live. */
  onInfo?: (info: SearchInfo) => void;
}

/** One searched root move with its score, still in side-to-move terms. */
export interface EngineLine {
  /** Root move of the line, UCI notation. */
  move: string;
  /** The engine's score for the line, exactly as reported (side to move). */
  score: EngineScore;
  /** Depth this line was last reported at. */
  depth: number;
}

export interface AnalysisResult extends BestMoveResult {
  /**
   * Last scored info line of the **primary** line (multipv 1); may be empty
   * on an immediate stop. Never one of the alternates, so callers that
   * predate MultiPV keep seeing the engine's first choice.
   */
  info: SearchInfo;
  /**
   * Every line of the search, best first. Empty when the search stopped
   * before reporting any line; entries exist only for root moves the engine
   * actually scored — nothing here is inferred.
   */
  lines: EngineLine[];
}

export interface EngineSession {
  /** From the engine's own `id name` / `id author` — never hardcoded. */
  identity: EngineIdentity;
  analyze(fen: string, options: AnalyzeOptions): Promise<AnalysisResult>;
  /** Set a UCI option that persists across searches (e.g. Skill Level). */
  option(name: string, value: string | number): void;
  /** Ask the engine to stop the current search; the promise still resolves. */
  stop(): void;
  /** Terminate the worker and reject anything still running. */
  dispose(): void;
}

/** Raised when the engine cannot be loaded or dies mid-session. */
export class EngineLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineLoadError";
  }
}

const READY_TIMEOUT_MS = 30_000;

interface PendingSearch {
  resolve: (result: AnalysisResult) => void;
  reject: (error: Error) => void;
  onInfo?: (info: SearchInfo) => void;
  /** Primary-line (multipv 1) info only — keeps `info` stable under MultiPV. */
  lastInfo: SearchInfo;
  /** Lines requested for this search. */
  multiPv: number;
  /** Lines collected during the search, keyed by their multipv index. */
  lines: Map<number, EngineLine>;
}

/**
 * Start the engine and resolve once it has answered `uci` + `isready`.
 *
 * `script` defaults to the standard location under `public/engine/`; the
 * analysis page passes the URL recorded in `engine.json` so the file that is
 * loaded is the same one the page credits.
 */
export function startEngine(script: string = ENGINE_SCRIPT): Promise<EngineSession> {
  if (typeof Worker === "undefined") {
    return Promise.reject(
      new EngineLoadError("Web Workers are not available in this browser."),
    );
  }

  let worker: Worker;
  try {
    worker = new Worker(script);
  } catch (cause) {
    return Promise.reject(
      new EngineLoadError(
        `The engine could not be started: ${cause instanceof Error ? cause.message : String(cause)}`,
      ),
    );
  }

  const identity: EngineIdentity = { name: "Stockfish", author: "unknown" };
  let current: PendingSearch | null = null;
  let disposed = false;

  // Serialise searches: one engine, one position at a time.
  let chain: Promise<unknown> = Promise.resolve();

  const uciWaiters: Array<() => void> = [];
  const readyWaiters: Array<() => void> = [];

  const fail = (error: Error) => {
    if (current) {
      current.reject(error);
      current = null;
    }
    for (const resolve of [...uciWaiters, ...readyWaiters]) resolve();
    uciWaiters.length = 0;
    readyWaiters.length = 0;
  };

  const handleLine = (line: string) => {
    if (disposed) return;

    const id = parseId(line);
    if (id) {
      if (id.key === "name") identity.name = id.value;
      else identity.author = id.value;
      return;
    }

    if (line.startsWith("uciok")) {
      while (uciWaiters.length) uciWaiters.shift()?.();
      return;
    }

    if (line.startsWith("readyok")) {
      while (readyWaiters.length) readyWaiters.shift()?.();
      return;
    }

    if (line.startsWith("info ")) {
      const info = parseInfo(line);
      if (info && current) {
        const index = info.multipv ?? 1;
        // Only the primary line drives `lastInfo` and `onInfo`: live UI and
        // the stored evaluation always describe the engine's first choice,
        // regardless of how many lines were requested.
        if (index === 1) {
          current.lastInfo = info;
          current.onInfo?.(info);
        }
        // Collect every scored line with a root move for the result's `lines`.
        if (index >= 1 && index <= current.multiPv && info.score && info.pv?.length) {
          current.lines.set(index, {
            move: info.pv[0],
            score: info.score,
            depth: info.depth ?? 0,
          });
        }
      }
      return;
    }

    const best = parseBestMove(line);
    if (best && current) {
      const pending = current;
      current = null;
      // Only keep lines reported at the primary line's final depth. A line
      // left over from a shallower iteration (or one the engine did not finish
      // re-reporting before `bestmove`) is not directly comparable with the
      // final evaluation and must not become a uniqueness margin.
      const finalDepth = pending.lastInfo.depth;
      const lines = [...pending.lines.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, value]) => value)
        .filter(
          (value) =>
            finalDepth === undefined || value.depth === finalDepth,
        );
      pending.resolve({ ...best, info: pending.lastInfo, lines });
    }
  };

  worker.onmessage = (event: MessageEvent<unknown>) => {
    const data = event.data;
    if (typeof data === "string") {
      // The engine emits one UCI line per message; a chunk may hold several.
      for (const line of data.split("\n")) {
        if (line.trim()) handleLine(line.trim());
      }
    } else if (data && typeof data === "object" && "line" in data) {
      const line = (data as { line?: unknown }).line;
      if (typeof line === "string" && line.trim()) handleLine(line.trim());
    }
  };

  worker.onerror = (event: ErrorEvent) => {
    fail(
      new EngineLoadError(
        `The engine failed to load: ${event.message || "unknown worker error"}`,
      ),
    );
  };

  const send = (command: string) => worker.postMessage(command);

  const ready = (async (): Promise<void> => {
    const timeout = new Promise<void>((_, reject) =>
      setTimeout(
        () => reject(new EngineLoadError("The engine did not respond in time.")),
        READY_TIMEOUT_MS,
      ),
    );

    const uci = new Promise<void>((resolve) => uciWaiters.push(resolve));
    send("uci");
    await Promise.race([uci, timeout]);

    send("setoption name MultiPV value 1");
    const isready = new Promise<void>((resolve) => readyWaiters.push(resolve));
    send("isready");
    await Promise.race([isready, timeout]);
  })();

  // Surface startup failures to the first caller instead of hanging.
  ready.catch(() => undefined);

  const session: EngineSession = {
    identity,
    analyze(fen, options) {
      const run = async (): Promise<AnalysisResult> => {
        await ready;
        if (disposed) throw new EngineLoadError("The engine was stopped.");

        return new Promise<AnalysisResult>((resolve, reject) => {
          const multiPv = Math.max(
            1,
            Math.min(MAX_MULTIPV, Math.floor(options.multiPv ?? 1)),
          );
          current = {
            resolve,
            reject,
            onInfo: options.onInfo,
            lastInfo: {},
            multiPv,
            lines: new Map(),
          };
          // Per-search MultiPV: searches are serialised, so the option is
          // set while the engine is idle between `bestmove` and `position`.
          send(`setoption name MultiPV value ${multiPv}`);
          send(`position fen ${fen}`);
          send(`go depth ${Math.max(1, Math.floor(options.depth))}`);
        });
      };

      const result = chain.then(run, run);
      // Keep the chain alive even when a search fails.
      chain = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
    stop() {
      if (current) send("stop");
    },
    option(name, value) {
      send(`setoption name ${name} value ${value}`);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      fail(new EngineLoadError("The engine was stopped."));
      worker.terminate();
    },
  };

  return ready.then(() => session);
}
