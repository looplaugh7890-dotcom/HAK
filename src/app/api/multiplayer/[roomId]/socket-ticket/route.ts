import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getAnonymousOwnerId } from "@/lib/owner";
import {
  issueSocketTicket,
  SOCKET_TICKET_TTL_SECONDS,
} from "@/lib/multiplayer/socketTicket";
import { roomIdSchema } from "@/lib/validation/multiplayer";

/**
 * `POST /api/multiplayer/[roomId]/socket-ticket` — short-lived live-play
 * ticket for this browser's identity (D16).
 *
 * The browser calls this on the web app's own origin, so the Auth.js session
 * or anonymous owner cookie is available even when the Socket.IO server lives
 * on another domain (Render). The signed ticket is then sent in the socket
 * handshake; the socket server checks it and still authorizes the room itself.
 *
 * Guests holding only an invite token do not need a ticket — the raw invite
 * token already authorizes their handshake — so this returns 401 for a browser
 * with neither a session nor an owner cookie, and the client falls back to the
 * invite token.
 */

interface RouteContext {
  params: Promise<{ roomId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const { roomId } = await context.params;
  if (!roomIdSchema.safeParse(roomId).success) {
    return NextResponse.json({ error: "Invalid room id." }, { status: 400 });
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Live play is not configured: AUTH_SECRET is missing." },
      { status: 503 },
    );
  }

  try {
    const session = await auth();
    const accountId = session?.user?.id ?? null;
    const userId = accountId ?? (await getAnonymousOwnerId());
    if (!userId) {
      return NextResponse.json(
        { error: "Sign in, or open this room through its invite link." },
        { status: 401 },
      );
    }

    const ticket = await issueSocketTicket({
      secret,
      userId,
      userName: accountId
        ? (session?.user?.name ?? session?.user?.email ?? null)
        : null,
      roomId,
    });

    return NextResponse.json(
      { ticket, expiresIn: SOCKET_TICKET_TTL_SECONDS },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[api/multiplayer/socket-ticket] issue failed", error);
    return NextResponse.json(
      { error: "A live-play ticket could not be issued." },
      { status: 500 },
    );
  }
}
