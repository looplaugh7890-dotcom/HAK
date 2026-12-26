import { decode, encode } from "next-auth/jwt";

/**
 * Short-lived signed socket tickets (D16).
 *
 * The web app issues a ticket for the current browser identity after checking
 * its Auth.js session or anonymous owner cookie. The browser then presents
 * that ticket in the Socket.IO handshake, which works across origins where
 * cookies would not be sent. Tickets are encrypted with `AUTH_SECRET` under a
 * socket-only salt, so an Auth.js session cookie can never be replayed as a
 * ticket and the socket server needs no shared cookie jar with the web host.
 *
 * A ticket proves identity only; the socket server still checks that the
 * identity owns or plays in the requested room before seating it.
 */

/** Ticket lifetime — long enough for a cold start, short enough to limit replay. */
export const SOCKET_TICKET_TTL_SECONDS = 300;

/** HKDF salt for ticket encryption (must match on web app and socket server). */
export const SOCKET_TICKET_SALT = "hak.socket-ticket";

const SOCKET_TICKET_PURPOSE = "socket";

export interface SocketTicketInput {
  secret: string;
  userId: string;
  userName: string | null;
  roomId: string;
}

export interface SocketTicketIdentity {
  userId: string;
  userName: string | null;
}

/** Mint a room-scoped ticket carrying only the browser's proven identity. */
export async function issueSocketTicket({
  secret,
  userId,
  userName,
  roomId,
}: SocketTicketInput): Promise<string> {
  return encode({
    token: {
      sub: userId,
      name: userName ? userName.slice(0, 128) : null,
      roomId,
      purpose: SOCKET_TICKET_PURPOSE,
    },
    secret,
    salt: SOCKET_TICKET_SALT,
    maxAge: SOCKET_TICKET_TTL_SECONDS,
  });
}

/**
 * Verify a ticket for one room. Returns null for missing, tampered, expired
 * or wrong-room tickets; callers fall back to other identity proofs.
 */
export async function verifySocketTicket({
  token,
  secret,
  roomId,
}: {
  token: string | null | undefined;
  secret: string;
  roomId: string;
}): Promise<SocketTicketIdentity | null> {
  if (!token || !secret) return null;
  try {
    const payload = await decode({ token, secret, salt: SOCKET_TICKET_SALT });
    if (!payload) return null;
    if (payload.purpose !== SOCKET_TICKET_PURPOSE) return null;
    if (payload.roomId !== roomId) return null;
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      return null;
    }
    if (payload.name !== null && typeof payload.name !== "string") return null;
    return {
      userId: payload.sub,
      userName: typeof payload.name === "string" ? payload.name : null,
    };
  } catch {
    return null;
  }
}
