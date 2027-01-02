import type { SnakeColor, SnakeSeatCount, SnakeState } from "./types";

/**
 * Live Snakes & Ladders wire protocol. Shared by the `/snake` Socket.IO
 * namespace in `server/snake.ts` and the browser room UI. Pure types and
 * constants only.
 */

export const SNAKE_NAMESPACE = "/snake";
export const SNAKE_ROOM_CODE_LENGTH = 5;
/** Unambiguous alphabet (no 0/O or 1/I). */
export const SNAKE_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const SNAKE_CHAT_HISTORY_LIMIT = 50;

export type SnakeRoomStatus = "waiting" | "playing" | "finished";

export interface PublicSnakeSeat {
  color: SnakeColor;
  name: string;
  isBot: boolean;
  isHost: boolean;
  /** Humans: whether at least one socket currently holds this seat. */
  connected: boolean;
}

export interface PublicSnakeRoom {
  code: string;
  maxPlayers: SnakeSeatCount;
  /** Seat colours for this table size, in turn order. */
  colors: SnakeColor[];
  /** Occupied seats (humans and bots), in turn order. */
  seats: PublicSnakeSeat[];
  status: SnakeRoomStatus;
  state: SnakeState | null;
  /** Monotonic room revision — useful for debugging and tests. */
  revision: number;
}

/** Private identity assigned to one browser socket (`snake:you` / join ack). */
export interface SnakeYou {
  /** Secret seat token; empty for spectators. Store it in sessionStorage. */
  token: string;
  color: SnakeColor | null;
  spectator: boolean;
  isHost: boolean;
  name: string;
}

export interface SnakeChatMessage {
  id: string;
  from: {
    color: SnakeColor | null;
    name: string;
  };
  text: string;
  at: number;
}

export interface SnakeVoiceParticipant {
  socketId: string;
  name: string;
  color: SnakeColor | null;
  muted: boolean;
}

export type SnakeVoiceSignalData =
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

export interface SnakeAckOk {
  ok: true;
}
export interface SnakeAckError {
  ok: false;
  code: string;
  error: string;
}
export type SnakeAck<T extends object = object> = (SnakeAckOk & T) | SnakeAckError;

export interface SnakeJoinAck {
  room: PublicSnakeRoom;
  you: SnakeYou;
  messages: SnakeChatMessage[];
}

export interface SnakeVoiceJoinAck {
  participants: SnakeVoiceParticipant[];
}

export interface SnakeVoiceListPayload {
  participants: SnakeVoiceParticipant[];
}

export interface SnakeVoiceSignalPayload {
  from: string;
  data: SnakeVoiceSignalData;
}

/** Client -> server events (all commands use acknowledgements). */
export interface SnakeClientToServerEvents {
  "snake:create": (
    payload: { name: string; maxPlayers: SnakeSeatCount },
    ack: (response: SnakeAck<SnakeJoinAck>) => void,
  ) => void;
  "snake:join": (
    payload: { code: string; name: string; token?: string | null },
    ack: (response: SnakeAck<SnakeJoinAck>) => void,
  ) => void;
  "snake:leave": (ack?: (response: SnakeAck) => void) => void;
  "snake:add-bot": (
    payload: { color?: SnakeColor },
    ack: (response: SnakeAck<{ room: PublicSnakeRoom }>) => void,
  ) => void;
  "snake:remove-bot": (
    payload: { color: SnakeColor },
    ack: (response: SnakeAck<{ room: PublicSnakeRoom }>) => void,
  ) => void;
  "snake:start": (ack: (response: SnakeAck<{ room: PublicSnakeRoom }>) => void) => void;
  "snake:rematch": (ack: (response: SnakeAck<{ room: PublicSnakeRoom }>) => void) => void;
  "snake:roll": (ack: (response: SnakeAck<{ room: PublicSnakeRoom }>) => void) => void;
  "snake:chat": (
    payload: { text: string },
    ack: (response: SnakeAck<{ message: SnakeChatMessage }>) => void,
  ) => void;
  "snake:voice-join": (
    ack: (response: SnakeAck<SnakeVoiceJoinAck>) => void,
  ) => void;
  "snake:voice-leave": (ack?: (response: SnakeAck) => void) => void;
  "snake:voice-state": (payload: { muted: boolean }) => void;
  "snake:voice-signal": (payload: { to: string; data: SnakeVoiceSignalData }) => void;
}

/** Server -> client broadcasts. */
export interface SnakeServerToClientEvents {
  "snake:room": (room: PublicSnakeRoom) => void;
  "snake:chat": (message: SnakeChatMessage) => void;
  "snake:chat-error": (payload: { code: string; message: string }) => void;
  "snake:error": (payload: { code: string; message: string }) => void;
  "snake:voice": (payload: SnakeVoiceListPayload) => void;
  "snake:voice-signal": (payload: SnakeVoiceSignalPayload) => void;
}

export interface SnakeSocketAuth {
  /** No auth payload is required: seats are claimed with their secret token. */
  client?: "snake";
}

export type SnakeCommandError = { ok: false; code: string; error: string };

export function snakeError(code: string, error: string): SnakeCommandError {
  return { ok: false, code, error };
}
