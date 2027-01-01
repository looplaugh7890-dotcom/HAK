import type {
  DoodleAvatar,
  DoodleChatMessage,
  DoodleDrawingSnapshot,
  DoodleDrawTool,
  DoodlePoint,
  DoodlePreview,
  DoodleRoomAckClientState,
  DoodleRoomView,
  DoodleSettings,
  DoodleYou,
} from "./types";

/**
 * DoodleRush live wire protocol.
 *
 * Shared by the `/doodlerush` Socket.IO namespace (`server/doodlerush.ts`)
 * and the browser room client. Every command carries an acknowledgement and
 * is re-validated on the server; broadcasts are per-viewer where secrecy
 * matters (room snapshots) and room-wide for already-public events (chat,
 * drawing operations after validation).
 */

export const DOODLE_NAMESPACE = "/doodlerush";

export interface DoodleAckOk {
  ok: true;
}
export interface DoodleAckError {
  ok: false;
  code: string;
  error: string;
}
export type DoodleAck<T extends object = object> = (DoodleAckOk & T) | DoodleAckError;

export function doodleError(code: string, error: string): DoodleAckError {
  return { ok: false, code, error };
}

export interface DoodleJoinAck extends DoodleRoomAckClientState {
  you: DoodleYou;
}

export interface DoodleRoomAck {
  room: DoodleRoomView;
}

export interface DoodleChatAck {
  message: DoodleChatMessage;
}

export interface DoodleGuessResult {
  correct: boolean;
  points: number;
}

export interface DoodleDrawBeginBroadcast {
  strokeId: string;
  playerId: string;
  tool: DoodleDrawTool;
  color: string;
  size: number;
  point: DoodlePoint;
  /** Server-assigned monotonic operation sequence for this stroke. */
  seq: number;
}

export interface DoodleDrawBeginAck {
  strokeId: string;
  seq: number;
}

export interface DoodleDrawPointsBroadcast {
  strokeId: string;
  playerId: string;
  batchSeq: number;
  points: DoodlePoint[];
}

export interface DoodleDrawPointsAck {
  strokeId: string;
  batchSeq: number;
}

export interface DoodleDrawEndBroadcast {
  strokeId: string;
  playerId: string;
  revision: number;
}

export interface DoodleDrawEndAck {
  strokeId: string;
  revision: number;
}

export interface DoodleDrawSyncBroadcast {
  drawing: DoodleDrawingSnapshot;
}

export interface DoodleKickedPayload {
  reason: string;
}

export interface DoodleClosedPayload {
  reason: string;
}

/* -------------------------------------------------------------------------
 * Client -> server commands (all acknowledge)
 * ------------------------------------------------------------------------- */

export interface DoodleCreatePayload {
  name: string;
  avatar: DoodleAvatar;
  roomName: string;
  settings?: Partial<DoodleSettings>;
}

export interface DoodleJoinPayload {
  code: string;
  name?: string;
  avatar?: DoodleAvatar;
  /** Present when reclaiming an existing seat after reload/reconnect. */
  seatToken?: string | null;
  /** Required for a brand-new player; comes from the invitation link. */
  inviteToken?: string | null;
}

export interface DoodleDrawBeginPayload {
  strokeId: string;
  tool: DoodleDrawTool;
  color: string;
  size: number;
  point: DoodlePoint;
}

export interface DoodleDrawPointsPayload {
  strokeId: string;
  batchSeq: number;
  points: DoodlePoint[];
}

export interface DoodleDrawEndPayload {
  strokeId: string;
  batchSeq: number;
}

export interface DoodleClientToServerEvents {
  "doodle:preview": (
    payload: { code: string },
    ack: (response: DoodleAck<{ preview: DoodlePreview }>) => void,
  ) => void;
  "doodle:create": (
    payload: DoodleCreatePayload,
    ack: (response: DoodleAck<DoodleJoinAck>) => void,
  ) => void;
  "doodle:join": (
    payload: DoodleJoinPayload,
    ack: (response: DoodleAck<DoodleJoinAck>) => void,
  ) => void;
  "doodle:leave": (ack?: (response: DoodleAck) => void) => void;
  "doodle:settings": (
    payload: Partial<DoodleSettings>,
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:ready": (
    payload: { ready: boolean },
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:kick": (
    payload: { playerId: string },
    ack: (response: DoodleAck<{ room: DoodleRoomView }>) => void,
  ) => void;
  "doodle:close": (
    payload?: { reason?: string },
    ack?: (response: DoodleAck) => void,
  ) => void;
  "doodle:start": (
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:word-select": (
    payload: { word: string },
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:guess": (
    payload: { text: string },
    ack: (response: DoodleAck<DoodleGuessResult>) => void,
  ) => void;
  "doodle:chat": (
    payload: { text: string },
    ack: (response: DoodleAck<DoodleChatAck>) => void,
  ) => void;
  "doodle:draw-begin": (
    payload: DoodleDrawBeginPayload,
    ack: (response: DoodleAck<DoodleDrawBeginAck>) => void,
  ) => void;
  "doodle:draw-points": (
    payload: DoodleDrawPointsPayload,
    ack: (response: DoodleAck<DoodleDrawPointsAck>) => void,
  ) => void;
  "doodle:draw-end": (
    payload: DoodleDrawEndPayload,
    ack: (response: DoodleAck<DoodleDrawEndAck>) => void,
  ) => void;
  "doodle:fill": (
    payload: { color: string },
    ack: (response: DoodleAck<{ drawing: DoodleDrawingSnapshot }>) => void,
  ) => void;
  "doodle:undo": (
    ack: (response: DoodleAck<{ drawing: DoodleDrawingSnapshot }>) => void,
  ) => void;
  "doodle:redo": (
    ack: (response: DoodleAck<{ drawing: DoodleDrawingSnapshot }>) => void,
  ) => void;
  "doodle:clear": (
    ack: (response: DoodleAck<{ drawing: DoodleDrawingSnapshot }>) => void,
  ) => void;
  "doodle:rematch": (
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:return-lobby": (
    ack: (response: DoodleAck<DoodleRoomAck>) => void,
  ) => void;
  "doodle:report": (
    payload: { messageId: string; reason?: string },
    ack: (response: DoodleAck) => void,
  ) => void;
}

/* -------------------------------------------------------------------------
 * Server -> client broadcasts
 * ------------------------------------------------------------------------- */

export interface DoodleServerToClientEvents {
  "doodle:room": (room: DoodleRoomView) => void;
  "doodle:chat": (message: DoodleChatMessage) => void;
  /** Sent when a new match starts so previous-match chat (and any revealed
   * words in it) cannot leak into a fresh match. */
  "doodle:chat-reset": () => void;
  "doodle:draw-begin": (payload: DoodleDrawBeginBroadcast) => void;
  "doodle:draw-points": (payload: DoodleDrawPointsBroadcast) => void;
  "doodle:draw-end": (payload: DoodleDrawEndBroadcast) => void;
  "doodle:draw-sync": (payload: DoodleDrawSyncBroadcast) => void;
  "doodle:kicked": (payload: DoodleKickedPayload) => void;
  "doodle:closed": (payload: DoodleClosedPayload) => void;
  "doodle:error": (payload: { code: string; message: string }) => void;
}
