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

/**
 * `/analysis` — Stockfish workbench.
 *
 * Everything the engine does happens in the browser; this page only supplies
 * the library picker (server-rendered from the owner's games) and the engine
 * manifest, so a missing database still leaves a fully working ad-hoc
 * analysis tool.
 */
export default async function AnalysisPage() {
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

  return (
    <AnalysisWorkbench
      games={games}
      dbConfigured={dbConfigured}
      dbError={dbError}
      manifest={manifest}
    />
  );
}
