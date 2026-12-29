import type {
  LudoColor,
  LudoSeatCount,
  LudoState,
} from "./types";

/**
 * Live Ludo wire protocol (D22). Shared by the `/ludo` Socket.IO namespace in
 * `server/ludo.ts` and the browser room UI. Pure types and constants only.
 */

export const LUDO_NAMESPACE = "/ludo";
export const LUDO_ROOM_CODE_LENGTH = 5;
/** Unambiguous alphabet (no 0/O or 1/I). */
export const LUDO_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const LUDO_CHAT_HISTORY_LIMIT = 50;

export type LudoRoomStatus = "waiting" | "playing" | "finished";

export interface PublicLudoSeat {
  color: LudoColor;
  name: string;
  isBot: boolean;
  isHost: boolean;
  /** Humans: whether at least one socket currently holds this seat. */
  connected: boolean;
}

export interface PublicLudoRoom {
  code: string;
  maxPlayers: LudoSeatCount;
  /** Seat colours for this table size, in clockwise order. */
  colors: LudoColor[];
  /** Occupied seats (humans and bots), in clockwise colour order. */
  seats: PublicLudoSeat[];
  status: LudoRoomStatus;
  state: LudoState | null;
  /** Monotonic room revision — useful for debugging and tests. */
  revision: number;
}

/** Private identity assigned to one browser socket (`ludo:you` / join ack). */
export interface LudoYou {
  /** Secret seat token; empty for spectators. Store it in sessionStorage. */
  token: string;
  color: LudoColor | null;
  spectator: boolean;
  isHost: boolean;
  name: string;
}

export interface LudoChatMessage {
  id: string;
  from: {
    color: LudoColor | null;
    name: string;
  };
  text: string;
  at: number;
}

export interface LudoVoiceParticipant {
  socketId: string;
  name: string;
  color: LudoColor | null;
  muted: boolean;
}

export type LudoVoiceSignalData =
  | { type: "offer"; sdp: string }
  | { type: "answer"; sdp: string }
  | {
      type: "candidate";
      candidate: {
        candidate?: string;
        sdpMid?: string | null;
        sdpMLineIndex?: number | null;
        usernameFragment?: string | null;
      } | null;
    };

export interface LudoAckOk {
  ok: true;
}
export interface LudoAckError {
  ok: false;
  code: string;
  error: string;
}
export type LudoAck<T extends object = object> = (LudoAckOk & T) | LudoAckError;

export interface LudoJoinAck {
  room: PublicLudoRoom;
  you: LudoYou;
  messages: LudoChatMessage[];
}

export interface LudoVoiceJoinAck {
  participants: LudoVoiceParticipant[];
}

export interface LudoVoiceListPayload {
  participants: LudoVoiceParticipant[];
}

export interface LudoVoiceSignalPayload {
  from: string;
  data: LudoVoiceSignalData;
}

/** Client -> server events (all commands use acknowledgements). */
export interface LudoClientToServerEvents {
  "ludo:create": (
    payload: { name: string; maxPlayers: LudoSeatCount },
    ack: (response: LudoAck<LudoJoinAck>) => void,
  ) => void;
  "ludo:join": (
    payload: { code: string; name: string; token?: string | null },
    ack: (response: LudoAck<LudoJoinAck>) => void,
  ) => void;
  "ludo:leave": (ack?: (response: LudoAck) => void) => void;
  "ludo:add-bot": (
    payload: { color?: LudoColor },
    ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void,
  ) => void;
  "ludo:remove-bot": (
    payload: { color: LudoColor },
    ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void,
  ) => void;
  "ludo:start": (ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void) => void;
  "ludo:rematch": (ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void) => void;
  "ludo:roll": (ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void) => void;
  "ludo:move": (
    payload: { tokenIndex: number },
    ack: (response: LudoAck<{ room: PublicLudoRoom }>) => void,
  ) => void;
  "ludo:chat": (
    payload: { text: string },
    ack: (response: LudoAck<{ message: LudoChatMessage }>) => void,
  ) => void;
  "ludo:voice-join": (
    ack: (response: LudoAck<LudoVoiceJoinAck>) => void,
  ) => void;
  "ludo:voice-leave": (ack?: (response: LudoAck) => void) => void;
  "ludo:voice-state": (payload: { muted: boolean }) => void;
  "ludo:voice-signal": (payload: { to: string; data: LudoVoiceSignalData }) => void;
}

/** Server -> client broadcasts. */
export interface LudoServerToClientEvents {
  "ludo:room": (room: PublicLudoRoom) => void;
  "ludo:chat": (message: LudoChatMessage) => void;
  "ludo:chat-error": (payload: { code: string; message: string }) => void;
  "ludo:error": (payload: { code: string; message: string }) => void;
  "ludo:voice": (payload: LudoVoiceListPayload) => void;
  "ludo:voice-signal": (payload: LudoVoiceSignalPayload) => void;
}

export interface LudoSocketAuth {
  /** No auth payload is required: seats are claimed with their secret token. */
  client?: "ludo";
}

export type LudoCommandError = { ok: false; code: string; error: string };

export function ludoError(code: string, error: string): LudoCommandError {
  return { ok: false, code, error };
}
