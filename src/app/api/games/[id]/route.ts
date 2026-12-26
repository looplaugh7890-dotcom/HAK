import { NextRequest, NextResponse } from "next/server";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { deleteGameForOwner, getGameForOwner } from "@/lib/api/games";

/** `/api/games/[id]` — read or delete a single stored game. */

interface Context {
  params: Promise<{ id: string }>;
}

function error(status: number, message: string) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(_request: NextRequest, { params }: Context) {
  if (!isDatabaseConfigured()) {
    return error(503, "MONGODB_URI is not set, so the library is unavailable.");
  }

  const ownerId = await getOwnerId();
  if (!ownerId) return error(404, "Game not found.");

  const { id } = await params;

  try {
    await connectDB();
    const game = await getGameForOwner(ownerId, id);
    if (!game) return error(404, "Game not found.");
    return NextResponse.json({ game });
  } catch (err) {
    console.error("[api/games/:id] read failed", err);
    return error(500, "The game could not be read.");
  }
}

export async function DELETE(_request: NextRequest, { params }: Context) {
  if (!isDatabaseConfigured()) {
    return error(503, "MONGODB_URI is not set, so games cannot be deleted yet.");
  }

  const ownerId = await getOwnerId();
  // Same response as "does not exist": never reveal another owner's ids.
  if (!ownerId) return error(404, "Game not found.");

  const { id } = await params;

  try {
    await connectDB();
    const deleted = await deleteGameForOwner(ownerId, id);
    if (!deleted) return error(404, "Game not found.");
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("[api/games/:id] delete failed", err);
    return error(500, "The game could not be deleted.");
  }
}
