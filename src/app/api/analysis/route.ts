import { NextRequest, NextResponse } from "next/server";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { ensureOwnerId, getOwnerId } from "@/lib/owner";
import {
  getAnalysisForOwner,
  saveAnalysisForOwner,
} from "@/lib/api/analysis";
import { analysisQuerySchema, formatIssues, saveAnalysisSchema } from "@/lib/validation/analysis";

/**
 * `/api/analysis` — read and save the analysis of one owned game.
 *
 * The body carries evaluations only; every position, move and label is
 * derived server-side from the stored PGN (see `src/lib/api/analysis.ts`).
 * Ownership uses the same httpOnly cookie as the game library (D10).
 */

function error(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return error(
      503,
      "MONGODB_URI is not set, so analyses cannot be saved yet. Add it to .env.local.",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "Request body must be JSON.");
  }

  const parsed = saveAnalysisSchema.safeParse(body);
  if (!parsed.success) {
    return error(400, "Invalid analysis request.", formatIssues(parsed.error));
  }

  const ownerId = await ensureOwnerId();

  try {
    await connectDB();
    const result = await saveAnalysisForOwner(ownerId, parsed.data);
    if (!result.ok) {
      return error(result.status, result.error);
    }
    return NextResponse.json({ analysis: result.analysis }, { status: 201 });
  } catch (err) {
    console.error("[api/analysis] save failed", err);
    return error(500, "The analysis could not be saved.");
  }
}

export async function GET(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return error(
      503,
      "MONGODB_URI is not set, so stored analyses are unavailable.",
    );
  }

  const parsed = analysisQuerySchema.safeParse({
    gameId: request.nextUrl.searchParams.get("gameId") ?? "",
  });
  if (!parsed.success) {
    return error(400, "Invalid query.", formatIssues(parsed.error));
  }

  const ownerId = await getOwnerId();
  if (!ownerId) {
    // Nothing has ever been saved on this device: no analysis, not an error.
    return NextResponse.json({ analysis: null });
  }

  try {
    await connectDB();
    const analysis = await getAnalysisForOwner(ownerId, parsed.data.gameId);
    return NextResponse.json({ analysis });
  } catch (err) {
    console.error("[api/analysis] read failed", err);
    return error(500, "The analysis could not be read.");
  }
}
