import type { MoveColor } from "./gameState";

/**
 * Live wire protocol types for room extras (D17): takeback requests and
 * ephemeral chat. Pure types/constants only — shared by the socket server
 * and the browser hook without touching Node or Next APIs.
 */

export type TakebackStatus = "requested" | "accepted" | "declined" | "cancelled";

/** Why a pending request disappeared without being accepted or declined. */
export type TakebackCancelReason =
  | "cancelled"
  | "moved"
  | "disconnected"
  | "finished"
  | "timeout";

/**
 * `game:takeback` — broadcast to the whole room. `requested` is the only
 * status that means a request is pending; the others resolve it and the
 * client clears its pending state.
 */
export interface TakebackEvent {
  status: TakebackStatus;
  requester: MoveColor;
  /** How many plies the request asks to retract. */
  plies?: number;
  reason?: TakebackCancelReason;
}

/** Chat is in-memory only: the server keeps the last this many messages. */
export const CHAT_HISTORY_LIMIT = 50;
export const CHAT_MAX_LENGTH = 280;
/** Minimum gap between accepted messages from one socket. */
export const CHAT_RATE_LIMIT_MS = 500;

/** `game:chat` — one chat message. Text is plain text, never HTML. */
export interface ChatMessage {
  id: string;
  from: {
    /** Seated colour, or null for a spectator/guest without a seat. */
    color: MoveColor | null;
    name: string;
  };
  text: string;
  at: number;
}

/** `game:chat-error` — a chat message was refused (other events are untouched). */
export interface ChatErrorPayload {
  code: "InvalidChat" | "ChatRateLimited";
  message: string;
}
