import type {
  PublicUnoState,
  UnoActionRequest,
  UnoBotLevel,
} from "./types";

/**
 * Live UNO wire protocol. Shared by the `/uno` Socket.IO namespace in
 * `server/uno.ts` and the browser room UI. Pure types and constants only.
 *
 * UNO state is viewer-redacted: every recipient gets their own `PublicUnoRoom`
 * carrying only their own hand and `yourSeat`. Rooms keep seats contiguous
 * (0..N-1) so the engine's seat index is always the seat index on the wire.
 */

export const UNO_NAMESPACE = "/uno";
export const UNO_ROOM_CODE_LENGTH = 5;
/** Unambiguous alphabet (no 0/O or 1/I). */
export const UNO_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const UNO_CHAT_HISTORY_LIMIT = 50;

export type UnoRoomStatus = "waiting" | "playing" | "finished";

export interface PublicUnoSeat {
  /** Zero-based seat index (same index the engine uses). */
  seat: number;
  name: string;
  isBot: boolean;
  isHost: boolean;
  /** Humans: whether at least one socket currently holds this seat. */
  connected: boolean;
  /** Bot difficulty, or null for a human seat. */
  botLevel: UnoBotLevel | null;
}

export interface PublicUnoRoom {
  code: string;
  /** Occupied seats (humans and bots) in seat order, contiguous from 0. */
  seats: PublicUnoSeat[];
  status: UnoRoomStatus;
  /** Viewer-redacted game snapshot. */
  state: PublicUnoState | null;
  /** This recipient's seat index, or null for spectators. */
  yourSeat: number | null;
  /** Monotonic room revision — useful for debugging and tests. */
  revision: number;
}

/** Private identity assigned to one browser socket (`uno:you` on join ack). */
export interface UnoYou {
  /** Secret seat token; empty for spectators. Store it in sessionStorage. */
  token: string;
  seat: number | null;
  spectator: boolean;
  isHost: boolean;
  name: string;
}

export interface UnoChatMessage {
  id: string;
  from: {
    seat: number | null;
    name: string;
  };
  text: string;
  at: number;
}

export interface UnoVoiceParticipant {
  socketId: string;
  name: string;
  seat: number | null;
  muted: boolean;
}

export type UnoVoiceSignalData =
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

export interface UnoAckOk {
  ok: true;
}
export interface UnoAckError {
  ok: false;
  code: string;
  error: string;
}
export type UnoAck<T extends object = object> = (UnoAckOk & T) | UnoAckError;

export interface UnoJoinAck {
  room: PublicUnoRoom;
  you: UnoYou;
  messages: UnoChatMessage[];
}

export interface UnoVoiceJoinAck {
  participants: UnoVoiceParticipant[];
}

export interface UnoVoiceListPayload {
  participants: UnoVoiceParticipant[];
}

export interface UnoVoiceSignalPayload {
  from: string;
  data: UnoVoiceSignalData;
}

/** Client -> server events (all commands use acknowledgements). */
export interface UnoClientToServerEvents {
  "uno:create": (
    payload: { name: string },
    ack: (response: UnoAck<UnoJoinAck>) => void,
  ) => void;
  "uno:join": (
    payload: { code: string; name: string; token?: string | null },
    ack: (response: UnoAck<UnoJoinAck>) => void,
  ) => void;
  "uno:leave": (ack?: (response: UnoAck) => void) => void;
  "uno:add-bot": (
    payload: { level?: UnoBotLevel },
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:update-bot": (
    payload: { seat: number; level: UnoBotLevel },
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:remove-seat": (
    payload: { seat: number },
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:start": (
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:rematch": (
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:reopen": (
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:action": (
    payload: { action: UnoActionRequest },
    ack: (response: UnoAck<{ room: PublicUnoRoom }>) => void,
  ) => void;
  "uno:chat": (
    payload: { text: string },
    ack: (response: UnoAck<{ message: UnoChatMessage }>) => void,
  ) => void;
  "uno:voice-join": (
    ack: (response: UnoAck<UnoVoiceJoinAck>) => void,
  ) => void;
  "uno:voice-leave": (ack?: (response: UnoAck) => void) => void;
  "uno:voice-state": (payload: { muted: boolean }) => void;
  "uno:voice-signal": (payload: { to: string; data: UnoVoiceSignalData }) => void;
}

/** Server -> client broadcasts. */
export interface UnoServerToClientEvents {
  "uno:room": (room: PublicUnoRoom) => void;
  "uno:chat": (message: UnoChatMessage) => void;
  "uno:chat-error": (payload: { code: string; message: string }) => void;
  "uno:error": (payload: { code: string; message: string }) => void;
  "uno:voice": (payload: UnoVoiceListPayload) => void;
  "uno:voice-signal": (payload: UnoVoiceSignalPayload) => void;
}

export interface UnoSocketAuth {
  /** No auth payload is required: seats are claimed with their secret token. */
  client?: "uno";
}

export type UnoCommandError = { ok: false; code: string; error: string };

export function unoError(code: string, error: string): UnoCommandError {
  return { ok: false, code, error };
}
