"use client";

import { io, type Socket } from "socket.io-client";
import { socketUrl } from "@/lib/multiplayer/client";
import { CHECKERS_NAMESPACE } from "./protocol";

/**
 * Browser side plumbing for Checkers multiplayer: the `/checkers` namespace
 * socket, sessionStorage seat tokens (one per room, per tab) and the remembered
 * display name. No account is needed — a seat token is the credential that
 * lets a refreshed tab reclaim its seat.
 */

const TOKEN_PREFIX = "chessverse_checkers_token_";
const NAME_KEY = "chessverse_checkers_name";
const LAST_ROOM_PREFIX = "chessverse_checkers_last_room_";

export function checkersSocketUrl(): string | null {
  return socketUrl();
}

export function createCheckersSocket(url?: string, namespace = CHECKERS_NAMESPACE): Socket {
  const base = (url ?? socketUrl() ?? "").replace(/\/+$/, "");
  if (!base) {
    throw new Error(
      "NEXT_PUBLIC_SOCKET_URL is not set, so live Checkers rooms are unavailable. Set it in the deployment environment (or .env.local for local dev).",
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
  timeoutMs = 6000,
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
      () => finish(() => reject(new Error("Connecting to the live server timed out."))),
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
 * Browser storage (all helpers are SSR-safe)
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
    // Storage can be unavailable (private mode / quota) — the room still works
    // for this tab, a refresh simply asks for the name again.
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

export function checkersTokenKey(code: string): string {
  return `${TOKEN_PREFIX}${code.toUpperCase()}`;
}

export function readCheckersToken(code: string): string | null {
  return storageGet("session", checkersTokenKey(code));
}

export function storeCheckersToken(code: string, token: string): void {
  storageSet("session", checkersTokenKey(code), token);
}

export function clearCheckersToken(code: string): void {
  storageRemove("session", checkersTokenKey(code));
}

export function readStoredCheckersName(): string {
  return storageGet("local", NAME_KEY) ?? "";
}

export function storeCheckersName(name: string): void {
  const trimmed = name.trim();
  if (trimmed) storageSet("local", NAME_KEY, trimmed.slice(0, 20));
}

export function readLastCheckersRoom(): string | null {
  return storageGet("local", LAST_ROOM_PREFIX);
}

export function storeLastCheckersRoom(code: string): void {
  storageSet("local", LAST_ROOM_PREFIX, code.toUpperCase());
}

export function clearLastCheckersRoom(): void {
  storageRemove("local", LAST_ROOM_PREFIX);
}

export function checkersLastRoomKey(): string {
  return LAST_ROOM_PREFIX;
}
