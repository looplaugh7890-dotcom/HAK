"use client";

import { io, type Socket } from "socket.io-client";
import { socketUrl } from "@/lib/multiplayer/client";
import { DOODLE_NAMESPACE } from "./protocol";
import {
  DOODLE_AVATAR_OPTIONS,
  type DoodleAvatar,
} from "./types";

/**
 * Browser-side plumbing for DoodleRush live rooms: the `/doodlerush`
 * namespace socket, per-room seat and invitation tokens, remembered profile
 * (name + avatar) and the last-room pointer. No account is required.
 */

const TOKEN_PREFIX = "chessverse_doodlerush_token_";
const INVITE_PREFIX = "chessverse_doodlerush_invite_";
const NAME_KEY = "chessverse_doodlerush_name";
const AVATAR_KEY = "chessverse_doodlerush_avatar";
const LAST_ROOM_KEY = "chessverse_doodlerush_last_room";
const MUTE_KEY = "chessverse_doodlerush_mute";

export function doodleSocketUrl(): string | null {
  return socketUrl();
}

export function createDoodleSocket(
  url?: string,
  namespace = DOODLE_NAMESPACE,
): Socket {
  const base = (url ?? socketUrl() ?? "").replace(/\/+$/, "");
  if (!base) {
    throw new Error(
      "NEXT_PUBLIC_SOCKET_URL is not set, so live DoodleRush rooms are unavailable. Set it in the deployment environment (or .env.local for local dev).",
    );
  }
  const target = namespace ? `${base}${namespace}` : base;
  return io(target, {
    autoConnect: false,
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 400,
    reconnectionDelayMax: 3000,
    timeout: 8000,
  });
}

/** Promisified socket acknowledgement with a timeout so UI never hangs. */
export function emitWithAck<T>(
  socket: Socket,
  event: string,
  payload?: unknown,
  timeoutMs = 7000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("The server did not answer in time."));
    }, timeoutMs);
    const callback = (response: T): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(response);
    };
    try {
      if (payload === undefined) socket.emit(event, callback);
      else socket.emit(event, payload, callback);
    } catch (error) {
      settled = true;
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** Connect a socket and resolve once it is live (rejects on error/timeout). */
export function connectSocket(socket: Socket, timeoutMs = 8000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (socket.connected) {
      resolve();
      return;
    }
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
    };
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };
    const onConnect = () => finish(() => resolve());
    const onError = (error: Error) =>
      finish(() =>
        reject(new Error(error?.message || "Could not reach the live server.")),
      );
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error("Connecting to the live server timed out.")),
        ),
      timeoutMs,
    );
    socket.on("connect", onConnect);
    socket.on("connect_error", onError);
    try {
      socket.connect();
    } catch (error) {
      finish(() =>
        reject(error instanceof Error ? error : new Error(String(error))),
      );
    }
  });
}

/* -------------------------------------------------------------------------
 * Browser storage (SSR-safe)
 * ------------------------------------------------------------------------- */

function storageGet(area: "local" | "session", key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window[`${area}Storage`].getItem(key);
  } catch {
    return null;
  }
}

function storageSet(area: "local" | "session", key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window[`${area}Storage`].setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode / quota) — the room still
    // works for this tab; a refresh asks for the name again.
  }
}

function storageRemove(area: "local" | "session", key: string): void {
  if (typeof window === "undefined") return;
  try {
    window[`${area}Storage`].removeItem(key);
  } catch {
    // Ignore unavailable storage.
  }
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function readDoodleToken(code: string): string | null {
  return storageGet("session", `${TOKEN_PREFIX}${normalizeCode(code)}`);
}

export function storeDoodleToken(code: string, token: string): void {
  storageSet("session", `${TOKEN_PREFIX}${normalizeCode(code)}`, token);
}

export function clearDoodleToken(code: string): void {
  storageRemove("session", `${TOKEN_PREFIX}${normalizeCode(code)}`);
}

/** Invitation token for a room, kept so invitees can rejoin / re-copy links. */
export function readDoodleInvite(code: string): string | null {
  const value = storageGet("local", `${INVITE_PREFIX}${normalizeCode(code)}`);
  return value && value.length >= 16 ? value : null;
}

export function storeDoodleInvite(code: string, token: string): void {
  if (token.length >= 16) {
    storageSet("local", `${INVITE_PREFIX}${normalizeCode(code)}`, token);
  }
}

export function clearDoodleInvite(code: string): void {
  storageRemove("local", `${INVITE_PREFIX}${normalizeCode(code)}`);
}

export function readStoredDoodleName(): string {
  return storageGet("local", NAME_KEY) ?? "";
}

export function storeDoodleName(name: string): void {
  const trimmed = name.trim();
  if (trimmed) storageSet("local", NAME_KEY, trimmed.slice(0, 20));
}

export function readStoredDoodleAvatar(): DoodleAvatar | null {
  const value = storageGet("local", AVATAR_KEY);
  return (DOODLE_AVATAR_OPTIONS as readonly string[]).includes(value ?? "")
    ? (value as DoodleAvatar)
    : null;
}

export function storeDoodleAvatar(avatar: DoodleAvatar): void {
  storageSet("local", AVATAR_KEY, avatar);
}

export function readLastDoodleRoom(): string | null {
  return storageGet("local", LAST_ROOM_KEY);
}

export function storeLastDoodleRoom(code: string): void {
  storageSet("local", LAST_ROOM_KEY, normalizeCode(code));
}

export function clearLastDoodleRoom(): void {
  storageRemove("local", LAST_ROOM_KEY);
}

export function readDoodleMuted(): boolean {
  return storageGet("local", MUTE_KEY) === "1";
}

export function storeDoodleMuted(muted: boolean): void {
  storageSet("local", MUTE_KEY, muted ? "1" : "0");
}

/* -------------------------------------------------------------------------
 * Invitation links
 * ------------------------------------------------------------------------- */

export function buildDoodleInviteLink(
  code: string,
  inviteToken: string | null | undefined,
): string | null {
  if (!inviteToken || inviteToken.length < 16) return null;
  if (typeof window === "undefined") return null;
  return `${window.location.origin}/games/doodlerush/room/${normalizeCode(code)}?invite=${encodeURIComponent(inviteToken)}`;
}

export interface ParsedDoodleInvite {
  code: string;
  inviteToken: string | null;
}

/**
 * Accepts either a 6-character room code or a full invitation URL (or path)
 * and pulls out the room code plus, when present, the `invite` query token.
 */
export function parseDoodleInviteInput(raw: string): ParsedDoodleInvite {
  const trimmed = raw.trim();
  if (!trimmed) return { code: "", inviteToken: null };
  const urlMatch = trimmed.match(
    /\/room\/([A-Za-z0-9]{6})(?:[/?#][^#\s]*)?/i,
  );
  if (urlMatch) {
    const code = urlMatch[1].toUpperCase();
    let inviteToken: string | null = null;
    try {
      const parsed = new URL(trimmed, "https://local.invalid");
      const token = parsed.searchParams.get("invite");
      if (token && token.length >= 16 && token.length <= 128) {
        inviteToken = token;
      }
    } catch {
      const tokenMatch = trimmed.match(/[?&]invite=([^&#\s]+)/i);
      if (tokenMatch) {
        const decoded = decodeURIComponent(tokenMatch[1]);
        if (decoded.length >= 16 && decoded.length <= 128) {
          inviteToken = decoded;
        }
      }
    }
    return { code, inviteToken };
  }
  const tokenMatch = trimmed.match(/[?&]invite=([^&#\s]+)/i);
  let inviteToken: string | null = null;
  if (tokenMatch) {
    try {
      const decoded = decodeURIComponent(tokenMatch[1]);
      if (decoded.length >= 16 && decoded.length <= 128) inviteToken = decoded;
    } catch {
      inviteToken = null;
    }
  }
  const codePart = trimmed.split(/[\s?&#/]+/)[0] ?? "";
  return {
    code: normalizeCode(codePart).slice(0, 6),
    inviteToken,
  };
}
