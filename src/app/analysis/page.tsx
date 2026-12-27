import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { listGamesForOwner, type GameSummary } from "@/lib/api/games";
import type { EngineManifest } from "@/lib/engine/manifest";
import { AnalysisWorkbench } from "@/components/analysis/AnalysisWorkbench";

export const metadata: Metadata = { title: "Analysis" };

/**
 * Read the description of the installed engine files.
 *
 * `engine.json` is written by `scripts/install-engine.mjs` from the
 * `stockfish` package's own manifest, so the version and paths shown on this
 * page describe the files actually served — and `null` here means they were
 * never copied, which the workbench reports honestly instead of pretending
 * an engine is available.
 */
function readEngineManifest(): EngineManifest | null {
  try {
    const raw = readFileSync(
      join(process.cwd(), "public", "engine", "engine.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as EngineManifest;
    return parsed && typeof parsed.script === "string" ? parsed : null;
  } catch {
    return null;
  }
}

interface AnalysisPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Cheap deterministic key so a query change remounts the workbench state. */
function hashText(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * `/analysis` — Stockfish workbench.
 *
 * Everything the engine does happens in the browser; this page only supplies
 * the library picker (server-rendered from the owner's games) and the engine
 * manifest, so a missing database still leaves a fully working ad-hoc
 * analysis tool.
 *
 * Direct links from Play, Replay and Multiplayer arrive as
 * `?gameId=<id>&auto=1`, `?pgn=<encoded>&auto=1` or, for long PGNs parked in
 * sessionStorage, `?storedPgn=1&auto=1`; `AnalysisWorkbench` loads the source
 * and starts the run once the manifest and source are ready.
 */
export default async function AnalysisPage({ searchParams }: AnalysisPageProps) {
  const params = await searchParams;
  const manifest = readEngineManifest();
  const dbConfigured = isDatabaseConfigured();

  let games: GameSummary[] = [];
  let dbError: string | null = null;

  if (dbConfigured) {
    try {
      const ownerId = await getOwnerId();
      if (ownerId) {
        await connectDB();
        const result = await listGamesForOwner(ownerId, { limit: 24, page: 1 });
        games = result.games;
      }
    } catch (error) {
      dbError = error instanceof Error ? error.message : String(error);
    }
  }

  const rawGameId = typeof params.gameId === "string" ? params.gameId.trim() : "";
  const initialGameId = /^[0-9a-f]{24}$/i.test(rawGameId) ? rawGameId : null;
  const rawPgn = typeof params.pgn === "string" ? params.pgn : "";
  // The URL is not a database: cap absurd inputs instead of reflecting them.
  const initialPgn = rawPgn.trim() ? rawPgn.slice(0, 30_000) : null;
  const initialStoredPgn = params.storedPgn === "1";
  const autoStart = params.auto === "1";
  const linkKey = [
    initialGameId ?? "no-game",
    initialPgn ? hashText(initialPgn) : initialStoredPgn ? "stored" : "no-pgn",
    autoStart ? "auto" : "manual",
  ].join(":");

  return (
    <AnalysisWorkbench
      key={linkKey}
      games={games}
      dbConfigured={dbConfigured}
      dbError={dbError}
      manifest={manifest}
      initialGameId={initialGameId}
      initialPgn={initialPgn}
      initialStoredPgn={initialStoredPgn}
      autoStart={autoStart}
    />
  );
}
