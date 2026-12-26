import { NextRequest, NextResponse } from "next/server";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { ensureOwnerId, getOwnerId } from "@/lib/owner";
import { importPgnForOwner, listGamesForOwner } from "@/lib/api/games";
import {
  formatIssues,
  importGamesSchema,
  listGamesSchema,
} from "@/lib/validation/games";

/**
 * `/api/games` — create (PGN import) and list (filtered library page).
 *
 * Ownership comes from an httpOnly cookie minted by the server; the request
 * body never names an owner, and no position data is accepted from the client
 * (the PGN is re-parsed with chess.js here).
 */

function error(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return error(
      503,
      "MONGODB_URI is not set, so games cannot be saved yet. Add it to .env.local.",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "Request body must be JSON.");
  }

  const parsed = importGamesSchema.safeParse(body);
  if (!parsed.success) {
    return error(400, "Invalid import request.", formatIssues(parsed.error));
  }

  const ownerId = await ensureOwnerId();

  try {
    await connectDB();
    const outcome = await importPgnForOwner(ownerId, parsed.data.pgn);

    if (outcome.imported === 0 && outcome.games.length === 0 && outcome.duplicates === 0) {
      return error(
        400,
        outcome.errors.length > 0
          ? "No game in the submitted PGN could be parsed."
          : "No games were found in the submitted PGN.",
        outcome.errors,
      );
    }

    return NextResponse.json(outcome, { status: outcome.imported > 0 ? 201 : 200 });
  } catch (err) {
    console.error("[api/games] import failed", err);
    return error(500, "The games could not be saved. Nothing was written.");
  }
}

export async function GET(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return error(503, "MONGODB_URI is not set, so the library is unavailable.");
  }

  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsed = listGamesSchema.safeParse(params);
  if (!parsed.success) {
    return error(400, "Invalid query.", formatIssues(parsed.error));
  }

  const ownerId = await getOwnerId();
  if (!ownerId) {
    // Nothing has been saved on this device yet — an empty library, not an error.
    return NextResponse.json({
      games: [],
      total: 0,
      page: parsed.data.page ?? 1,
      limit: parsed.data.limit ?? 20,
    });
  }

  try {
    await connectDB();
    const result = await listGamesForOwner(ownerId, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[api/games] list failed", err);
    return error(500, "The library could not be read.");
  }
}
