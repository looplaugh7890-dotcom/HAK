import type { AnalysisRow } from "./rows";

/**
 * The analysis record as the API returns it.
 *
 * This lives apart from `src/lib/api/analysis.ts` (which pulls in Mongoose)
 * so the browser can type its fetch responses without ever importing a
 * server module into the client bundle.
 */
export interface StoredAnalysis {
  id: string;
  gameId: string;
  engineName: string;
  engineVersion: string;
  analysisDepth: number;
  /**
   * Classification rules version that produced these rows. Records written
   * before versioning existed read as 1 (no brilliant/great); a value below
   * the current `CLASSIFICATION_VERSION` means re-analysis would re-grade.
   */
  classificationVersion: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  moveAnalyses: AnalysisRow[];
  criticalPositions: Array<{ ply: number; swing: number; fen: string }>;
  openingInformation?: { eco?: string; name?: string; variation?: string };
  createdAt: string;
}
