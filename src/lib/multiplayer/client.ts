"use client";

import { io, type Socket } from "socket.io-client";
import type { PublicGameState } from "@/lib/multiplayer/gameState";

/**
 * Browser-side socket plumbing for a multiplayer room (Phase 5, D12).
 *
 * The server is a separate process (`npm run socket`), so the URL comes from
 * `NEXT_PUBLIC_SOCKET_URL` — if it is missing the UI says so honestly instead
 * of silently failing to connect.
 *
 * Identity travels with the handshake, never in the payload:
 * - a signed-in browser or guest host first fetches a short-lived socket
 *   ticket from the web app's same-origin API (`/api/multiplayer/[roomId]/
 *   socket-ticket`), which can see its Auth.js session/owner cookie, and
 *   sends that ticket on every connect attempt (so a cross-domain socket host
 *   such as Render never needs those cookies);
 * - a guest holding an invite link sends the raw invite token from the link
 *   they opened (the token alone authorizes that seat).
 * The server verifies the ticket or token before the socket joins a room.
 */

export type ConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "failed";

/** `game:you` — this socket's own seat (never broadcast to others). */
export interface RoomIdentity {
  color: "w" | "b" | null;
  displayName: string | null;
  spectator: boolean;
}

/** `game:error` — an honest failure plus the authoritative state to roll back to. */
export interface RoomError {
  code: string;
  message: string;
  state: PublicGameState | null;
}

export function socketUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_SOCKET_URL;
  return url && url.length > 0 ? url : null;
}

/**
 * Fetch a fresh socket ticket for this browser, if it has a session or
 * anonymous owner cookie. Returns null for invite-only guests and on any
 * failure — the handshake then carries only the invite token, if present.
 */
export async function fetchSocketTicket(roomId: string): Promise<string | null> {
  try {
    const response = await fetch(
      `/api/multiplayer/${encodeURIComponent(roomId)}/socket-ticket`,
      {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { ticket?: unknown };
    return typeof data.ticket === "string" && data.ticket.length > 0
      ? data.ticket
      : null;
  } catch {
    return null;
  }
}

/** Open (or reopen) the socket for one room. Does not connect automatically. */
export function createRoomSocket(
  roomId: string,
  inviteToken: string | null,
): Socket {
  const url = socketUrl();
  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_SOCKET_URL is not set, so live play is unavailable. Set it in your deployment environment (or .env.local for local dev).",
    );
  }
  return io(url, {
    autoConnect: false,
    // Same-origin deployments can still send cookies; cross-domain ticket and
    // invite-token auth work without them.
    withCredentials: true,
    // Runs before every connect/reconnect attempt, so an expired ticket is
    // replaced automatically after a sleep, restart or network drop.
    auth: (cb) => {
      void fetchSocketTicket(roomId).then((ticket) => {
        cb({
          roomId,
          ...(inviteToken ? { inviteToken } : {}),
          ...(ticket ? { ticket } : {}),
        });
      });
    },
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 400,
    reconnectionDelayMax: 3000,
  });
}

/** Milliseconds left on `color`'s clock at `now`, derived from the server state. */
export function remainingMs(
  clock: PublicGameState["clock"],
  color: "w" | "b",
  now: number,
): number {
  const bank = color === "w" ? clock.whiteMs : clock.blackMs;
  if (clock.activeColor !== color || clock.startedAt === null) {
    return Math.max(0, bank);
  }
  return Math.max(0, bank - (now - clock.startedAt));
}

/** `4:05`, `0:45`, and `0:04.7` once inside the last 20 seconds. */
export function formatClock(ms: number): string {
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  if (total < 20_000) {
    const tenths = Math.floor((total % 1000) / 100);
    return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Promotion piece encoded in a SAN (`e8=Q` → `q`), if this ply promotes. */
export function promotionFromSan(san: string): "q" | "r" | "b" | "n" | undefined {
  const match = /=([QRBN])/.exec(san);
  if (!match) return undefined;
  return match[1].toLowerCase() as "q" | "r" | "b" | "n";
}

/** Stable fingerprint of a move list, for cheap equality checks. */
export function sansKey(sans: readonly string[]): string {
  return sans.join(" ");
}

/* --------------------------------------------------------------------------
 * sessionStorage keys (browser only, never sent to the server)
 * -------------------------------------------------------------------------- */

/** Invite token a guest opened this room with, so a reload can reconnect. */
export function roomTokenKey(roomId: string): string {
  return `chessverse_room_${roomId}`;
}

/** Display name a guest chose, so the room can finish joining after redirect. */
export function roomNameKey(roomId: string): string {
  return `chessverse_room_${roomId}_name`;
}

/**
 * Raw invite token of a game this browser created.
 *
 * The database stores only its SHA-256, so this tab is the only place the
 * shareable link can be shown again — after it is gone the lobby says so
 * honestly instead of pretending the link can be recovered.
 */
export function inviteKey(roomId: string): string {
  return `chessverse_invite_${roomId}`;
}
