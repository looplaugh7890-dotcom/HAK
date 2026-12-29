import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import {
  createMultiplayerGame,
  listMultiplayerGamesForOwner,
} from "@/lib/api/multiplayer";
import { ensureOwnerId } from "@/lib/owner";
import { createGameSchema, formatIssues } from "@/lib/validation/multiplayer";

/**
 * `/api/multiplayer` — create a private game (POST) and list mine (GET).
 *
 * Anyone can host: a signed-in user is the host by account id, a guest by
 * the anonymous owner cookie (`ensureOwnerId` mints it on the first write).
 * Guest-hosted rooms are claimed into the account on sign-in by
 * `POST /api/auth/claim` — until then they only live in this browser.
 * Listing (`GET`) stays account-only. All live mutation after creation
 * belongs to the socket server (D12).
 */

function error(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

export async function POST(request: NextRequest) {
  if (!isDatabaseConfigured()) {
    return error(
      503,
      "MONGODB_URI is not set, so multiplayer games cannot be created yet.",
    );
  }

  const session = await auth();
  const hostId = session?.user?.id ?? (await ensureOwnerId());

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return error(400, "Request body must be JSON.");
  }

  const parsed = createGameSchema.safeParse(body);
  if (!parsed.success) {
    return error(400, "Invalid game options.", formatIssues(parsed.error));
  }

  const hostName =
    session?.user?.name ?? session?.user?.email ?? "Guest";

  try {
    await connectDB();
    const { roomId, inviteToken, hostColor } = await createMultiplayerGame(
      hostId,
      hostName,
      parsed.data,
    );
    return NextResponse.json(
      { roomId, inviteToken, hostColor, guest: !session?.user?.id },
      { status: 201 },
    );
  } catch (err) {
    console.error("[api/multiplayer] create failed", err);
    return error(500, "The game could not be created. Nothing was written.");
  }
}

export async function GET() {
  if (!isDatabaseConfigured()) {
    return error(503, "MONGODB_URI is not set, so your games are unavailable.");
  }

  const session = await auth();
  const ownerId = session?.user?.id;
  if (!ownerId) {
    return error(401, "Sign in to see your multiplayer games.");
  }

  try {
    await connectDB();
    const games = await listMultiplayerGamesForOwner(ownerId);
    return NextResponse.json({ games });
  } catch (err) {
    console.error("[api/multiplayer] list failed", err);
    return error(500, "Your multiplayer games could not be read.");
  }
}
