import { GameAnalysis, type MoveAnalysisDocument } from "@/models/GameAnalysis";
import { getGameForOwner } from "@/lib/api/games";
import { parsePgnGame } from "@/lib/chess/pgn";
import { buildPositions } from "@/lib/chess/positions";
import { uciToSan } from "@/lib/chess/uci-move";
import { deriveAnalysis } from "@/lib/analysis/rows";
import { terminalEval } from "@/lib/engine/analyse";
import type { SaveAnalysisInput } from "@/lib/validation/analysis";

/**
 * Analysis persistence and server-side derivation.
 *
 * The browser runs Stockfish and sends back **evaluations only**. Nothing
 * positional comes from the client: this module re-parses the stored PGN,
 * rebuilds every position with chess.js, checks that the engine's best move
 * is legal *in those positions*, and then runs the same pure derivation the
 * UI uses (`deriveAnalysis`) to produce rows, accuracies and critical
 * positions. A client that posts an illegal best move or the wrong number of
 * evaluations gets a 400 and nothing is written.
 *
 * Why the engine does not run here: Stockfish is GPL-3.0 (D2) and loading it
 * into the Next.js server process would mix it with application code, which
 * the worker/UCI boundary deliberately avoids. Evaluations are therefore
 * produced in the browser and stored as data, labelled with the engine name,
 * the engine-reported version and the depth they were searched at.
 */

export type { StoredAnalysis } from "@/lib/analysis/types";
import type { StoredAnalysis } from "@/lib/analysis/types";

export type SaveAnalysisResult =
  | { ok: true; analysis: StoredAnalysis }
  | { ok: false; status: number; error: string };

function serialize(doc: {
  _id: unknown;
  gameId: string;
  engineName: string;
  engineVersion: string;
  analysisDepth: number;
  /** Absent on records written before versioning; those are version 1. */
  classificationVersion?: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  moveAnalyses: MoveAnalysisDocument[];
  criticalPositions: Array<{ ply: number; swing: number; fen: string }>;
  openingInformation?: { eco?: string; name?: string; variation?: string };
  createdAt: Date;
}): StoredAnalysis {
  return {
    id: String(doc._id),
    gameId: doc.gameId,
    engineName: doc.engineName,
    engineVersion: doc.engineVersion,
    analysisDepth: doc.analysisDepth,
    classificationVersion: doc.classificationVersion ?? 1,
    whiteAccuracy: doc.whiteAccuracy,
    blackAccuracy: doc.blackAccuracy,
    moveAnalyses: doc.moveAnalyses,
    criticalPositions: doc.criticalPositions,
    openingInformation: doc.openingInformation,
    createdAt: doc.createdAt.toISOString(),
  };
}

/**
 * Validate an evaluation run against a stored game and persist it.
 *
 * Returns `{ ok: false }` with an HTTP status for anything that does not
 * add up; the caller turns that into a JSON error response.
 */
export async function saveAnalysisForOwner(
  ownerId: string,
  input: SaveAnalysisInput,
): Promise<SaveAnalysisResult> {
  const game = await getGameForOwner(ownerId, input.gameId);
  if (!game) {
    return { ok: false, status: 404, error: "Game not found." };
  }

  let parsed;
  try {
    parsed = parsePgnGame(game.pgn);
  } catch {
    return {
      ok: false,
      status: 409,
      error: "The stored game could not be parsed, so it cannot be analysed.",
    };
  }

  const sans = parsed.sans;
  const expectedPositions = sans.length + 1;

  if (input.evals.length !== expectedPositions) {
    return {
      ok: false,
      status: 400,
      error: `Expected ${expectedPositions} evaluations (one per position), received ${input.evals.length}.`,
    };
  }
  if (input.evals.some((point, index) => point.ply !== index)) {
    return {
      ok: false,
      status: 400,
      error: "Evaluations must be sent in ply order starting at 0.",
    };
  }

  // Rebuild every position from the stored PGN — the client never supplies one.
  const positions = buildPositions(sans, parsed.initialFen);

  // The engine's first choice must be legal in the position it claims to be.
  // Terminal positions (checkmate / stalemate) have no legal move at all:
  // they must instead carry the exact rule-determined score with no move,
  // no variation and no search depth. Every other ply must carry a legal move.
  for (let ply = 0; ply < expectedPositions; ply++) {
    const point = input.evals[ply];
    const terminal = terminalEval(positions[ply]);

    if (terminal) {
      const expectedMate = terminal.mate ?? null;
      const claimedMate = point.mate ?? null;
      if (
        point.bestMove !== "" ||
        point.cp !== terminal.cp ||
        claimedMate !== expectedMate ||
        point.depth !== 0 ||
        point.pv.length > 0 ||
        (point.lines?.length ?? 0) > 0
      ) {
        return {
          ok: false,
          status: 400,
          error: `Ply ${ply} is already decided by the rules; its evaluation must be the rule-determined result, with no best move.`,
        };
      }
      continue;
    }

    const claimed = point.bestMove;
    if (!claimed || !uciToSan(positions[ply].fen, claimed)) {
      return {
        ok: false,
        status: 400,
        error: `The engine's best move for ply ${ply} (${claimed}) is not legal in that position.`,
      };
    }
    // Alternative lines feed the brilliant/great uniqueness checks, so they
    // get the same legality treatment — an illegal line would silently
    // distort classifications the server is supposed to vouch for.
    for (const line of point.lines ?? []) {
      if (!uciToSan(positions[ply].fen, line.move)) {
        return {
          ok: false,
          status: 400,
          error: `An alternative line move for ply ${ply} (${line.move}) is not legal in that position.`,
        };
      }
    }
  }

  const derived = deriveAnalysis(input.evals, sans, parsed.initialFen);
  const opening = derived.opening;

  try {
    const $set: Record<string, unknown> = {
      engineName: input.engineName,
      engineVersion: input.engineVersion,
      analysisDepth: input.depth,
      analysisSettings: input.settings ?? {},
      classificationVersion: derived.classificationVersion,
      whiteAccuracy: derived.whiteAccuracy,
      blackAccuracy: derived.blackAccuracy,
      moveAnalyses: derived.rows,
      criticalPositions: derived.criticalPositions,
    };
    if (opening) {
      $set.openingInformation = {
        eco: opening.eco,
        name: opening.name,
        variation: opening.variation,
      };
    }

    const updated = await GameAnalysis.findOneAndUpdate(
      { gameId: input.gameId, userId: ownerId },
      { $set },
      { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
    )
      .lean()
      .exec();

    if (!updated) {
      return { ok: false, status: 500, error: "The analysis could not be saved." };
    }
    return { ok: true, analysis: serialize(updated) };
  } catch (error) {
    console.error("[api/analysis] save failed", error);
    return { ok: false, status: 500, error: "The analysis could not be saved." };
  }
}

/** One stored analysis for an owned game, or `null`. */
export async function getAnalysisForOwner(
  ownerId: string,
  gameId: string,
): Promise<StoredAnalysis | null> {
  const doc = await GameAnalysis.findOne({ gameId, userId: ownerId })
    .lean()
    .exec();
  return doc ? serialize(doc) : null;
}

/** Convenience for pages: does this game already have a stored analysis? */
export async function hasAnalysisForGame(
  ownerId: string,
  gameId: string,
): Promise<boolean> {
  const doc = await GameAnalysis.exists({ gameId, userId: ownerId });
  return Boolean(doc);
}
