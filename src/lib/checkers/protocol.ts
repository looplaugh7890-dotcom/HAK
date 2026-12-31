import type {
  CheckersBotLevel,
  CheckersColor,
  CheckersState,
} from "./types";

/**
 * Live Checkers wire protocol. Shared by the `/checkers` Socket.IO namespace in
 * `server/checkers.ts` and the browser room UI. Pure types and constants only.
 */

export const CHECKERS_NAMESPACE = "/checkers";
export const CHECKERS_ROOM_CODE_LENGTH = 5;
/** Unambiguous alphabet (no 0/O or 1/I). */
export const CHECKERS_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CHECKERS_CHAT_HISTORY_LIMIT = 50;

export type CheckersRoomStatus = "waiting" | "playing" | "finished";

export interface PublicCheckersSeat {
  color: CheckersColor;
  name: string;
  isBot: boolean;
  isHost: boolean;
  /** Humans: whether at least one socket currently holds this seat. */
  connected: boolean;
  /** Bot difficulty, or null for a human seat. */
  botLevel: CheckersBotLevel | null;
}

export interface PublicCheckersRoom {
  code: string;
  /** Occupied seats (humans and bots), in red-then-black order. */
  seats: PublicCheckersSeat[];
  status: CheckersRoomStatus;
  state: CheckersState | null;
  /** Monotonic room revision — useful for debugging and tests. */
  revision: number;
}

/** Private identity assigned to one browser socket (`checkers:you` / join ack). */
export interface CheckersYou {
  /** Secret seat token; empty for spectators. Store it in sessionStorage. */
  token: string;
  color: CheckersColor | null;
  spectator: boolean;
  isHost: boolean;
  name: string;
}

export interface CheckersChatMessage {
  id: string;
  from: {
    color: CheckersColor | null;
    name: string;
  };
  text: string;
  at: number;
}

export interface CheckersVoiceParticipant {
  socketId: string;
  name: string;
  color: CheckersColor | null;
  muted: boolean;
}

export type CheckersVoiceSignalData =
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

export interface CheckersAckOk {
  ok: true;
}
export interface CheckersAckError {
  ok: false;
  code: string;
  error: string;
}
export type CheckersAck<T extends object = object> = (CheckersAckOk & T) | CheckersAckError;

export interface CheckersJoinAck {
  room: PublicCheckersRoom;
  you: CheckersYou;
  messages: CheckersChatMessage[];
}

export interface CheckersVoiceJoinAck {
  participants: CheckersVoiceParticipant[];
}

export interface CheckersVoiceListPayload {
  participants: CheckersVoiceParticipant[];
}

export interface CheckersVoiceSignalPayload {
  from: string;
  data: CheckersVoiceSignalData;
}

/** Client -> server events (all commands use acknowledgements). */
export interface CheckersClientToServerEvents {
  "checkers:create": (
    payload: { name: string },
    ack: (response: CheckersAck<CheckersJoinAck>) => void,
  ) => void;
  "checkers:join": (
    payload: { code: string; name: string; token?: string | null },
    ack: (response: CheckersAck<CheckersJoinAck>) => void,
  ) => void;
  "checkers:leave": (ack?: (response: CheckersAck) => void) => void;
  "checkers:add-bot": (
    payload: { color?: CheckersColor; level?: CheckersBotLevel },
    ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void,
  ) => void;
  "checkers:remove-bot": (
    payload: { color: CheckersColor },
    ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void,
  ) => void;
  "checkers:start": (ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void) => void;
  "checkers:rematch": (ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void) => void;
  "checkers:move": (
    payload: { from: number; to: number },
    ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void,
  ) => void;
  "checkers:resign": (ack: (response: CheckersAck<{ room: PublicCheckersRoom }>) => void) => void;
  "checkers:chat": (
    payload: { text: string },
    ack: (response: CheckersAck<{ message: CheckersChatMessage }>) => void,
  ) => void;
  "checkers:voice-join": (
    ack: (response: CheckersAck<CheckersVoiceJoinAck>) => void,
  ) => void;
  "checkers:voice-leave": (ack?: (response: CheckersAck) => void) => void;
  "checkers:voice-state": (payload: { muted: boolean }) => void;
  "checkers:voice-signal": (payload: { to: string; data: CheckersVoiceSignalData }) => void;
}

/** Server -> client broadcasts. */
export interface CheckersServerToClientEvents {
  "checkers:room": (room: PublicCheckersRoom) => void;
  "checkers:chat": (message: CheckersChatMessage) => void;
  "checkers:chat-error": (payload: { code: string; message: string }) => void;
  "checkers:error": (payload: { code: string; message: string }) => void;
  "checkers:voice": (payload: CheckersVoiceListPayload) => void;
  "checkers:voice-signal": (payload: CheckersVoiceSignalPayload) => void;
}

export interface CheckersSocketAuth {
  /** No auth payload is required: seats are claimed with their secret token. */
  client?: "checkers";
}

export type CheckersCommandError = { ok: false; code: string; error: string };

export function checkersError(code: string, error: string): CheckersCommandError {
  return { ok: false, code, error };
}
