import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getGameForViewer } from "@/lib/api/multiplayer";
import { getAnonymousOwnerId } from "@/lib/owner";
import { loadFromDoc, toPublicState } from "@/lib/multiplayer/gameState";

/**
 * `GET /api/multiplayer/[roomId]` — read one game's authoritative state.
 *
 * Authorization is "session **or** invite token": a signed-in player (host
 * or seated guest) reads with their cookie, and a holder of the raw invite
 * token may preview the room before joining over the socket. Anyone else
 * gets 404 (never 403) so room ids cannot be probed.
 *
 * Read-only by design: the socket process owns every mutation after
 * creation, so this route can never race it for a position.
 */

function error(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, details }, { status });
}

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  if (!isDatabaseConfigured()) {
    return error(503, "MONGODB_URI is not set, so games cannot be read.");
  }

  const { roomId } = await context.params;
  const session = await auth();
  // A guest host is identified by the anonymous owner cookie, the same id
  // the socket server accepts on its handshake.
  const viewerId = session?.user?.id ?? (await getAnonymousOwnerId());
  const inviteToken = request.nextUrl.searchParams.get("token");

  if (!viewerId && !inviteToken) {
    return error(401, "Sign in, or open this room through its invite link.");
  }

  try {
    await connectDB();
    const doc = await getGameForViewer(roomId, viewerId, inviteToken);
    if (!doc) {
      // Missing and unauthorized look identical on purpose.
      return error(404, "This game does not exist, or you do not have access.");
    }

    const state = toPublicState(loadFromDoc(doc));

    // Which colour this viewer occupies (null = spectator/guest not seated).
    // The host may sit on either side (D23), so the slots decide first.
    let viewerColor: "w" | "b" | null = null;
    if (viewerId) {
      if (doc.whitePlayer && viewerId === doc.whitePlayer.id) viewerColor = "w";
      else if (doc.blackPlayer && viewerId === doc.blackPlayer.id) viewerColor = "b";
      else if (viewerId === doc.hostId) viewerColor = doc.whitePlayer ? "w" : "b";
    }

    return NextResponse.json({ state, viewerColor });
  } catch (err) {
    console.error("[api/multiplayer/[roomId]] read failed", err);
    return error(500, "This game could not be read.");
  }
}
