import { Chess } from "chess.js";
import type {
  ClockState,
  MultiplayerGameDocument,
  MultiplayerStatus,
} from "@/models/MultiplayerGame";
import { parseTimeControl, isTimeControl } from "@/lib/multiplayer/timeControls";
import type { TimeControl } from "@/lib/multiplayer/timeControls";

/**
 * Authoritative live-game state for private multiplayer (Phase 5, D12).
 *
 * Pure module — no `next/headers`, no Auth.js — so the standalone socket
 * server and the Next route handlers share exactly one implementation.
 *
 * The server never trusts a client position: every `LiveGame` is rebuilt by
 * replaying the stored SAN moves from the initial FEN through chess.js, and
 * all mutations go through the helpers below before being persisted.
 */

export type MoveColor = "w" | "b";
export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

/** One persisted ply (mirrors the `moves` subdocument). */
export interface MoveRecord {
  ply: number;
  san: string;
  /** FEN immediately after this move. */
  fen: string;
  color: MoveColor;
  playedAt: number;
}

export interface LiveGame {
  roomId: string;
  hostId: string;
  timeControl: TimeControl;
  initialFen?: string;
  /** The rules engine — the single source of truth for legality/outcomes. */
  chess: Chess;
  moves: MoveRecord[];
  clock: ClockState;
  status: MultiplayerStatus;
  result?: GameResult;
  /** Monotonic counter used to reject stale/duplicate client moves. */
  moveSequence: number;
  liveEvaluationEnabled: boolean;
  liveEvaluationConsent: Record<string, boolean>;
  /** Null while that seat is still open (the host may have taken either colour). */
  whiteName: string | null;
  blackName: string | null;
  /** Runtime-only: which colours currently have a live socket. */
  connected: Record<MoveColor, boolean>;
  finishedAt?: Date;
}

/** Wire shape sent to clients — names only, never account ids. */
export interface PublicGameState {
  roomId: string;
  status: MultiplayerStatus;
  result?: GameResult;
  timeControl: string;
  fen: string;
  sans: string[];
  /**
   * Real PGN of the game so far, rebuilt from the stored SANs with White,
   * Black and Result headers. Public to every room member — signed in,
   * guest or spectator — so copying it never needs an account.
   */
  pgn: string;
  moveSequence: number;
  turn: MoveColor;
  lastMove: { from: string; to: string } | null;
  clock: {
    whiteMs: number;
    blackMs: number;
    activeColor: MoveColor | null;
    startedAt: number | null;
  };
  players: {
    white: { name: string } | null;
    black: { name: string } | null;
  };
  connected: Record<MoveColor, boolean>;
  liveEvaluationEnabled: boolean;
  liveEvaluationConsent: Record<string, boolean>;
}

/**
 * Rebuild a live game from the database by replaying stored SANs. If a
 * stored move no longer replays, the document is corrupt — throw loudly
 * rather than serve a position the server cannot vouch for.
 */
export function loadFromDoc(doc: MultiplayerGameDocument): LiveGame {
  if (!isTimeControl(doc.timeControl)) {
    // A value outside the enum means the document is not ours to serve.
    throw new Error(
      `Corrupt multiplayer game ${doc.roomId}: unknown time control "${doc.timeControl}".`,
    );
  }
  const chess = new Chess(doc.initialFen ?? undefined);
  const moves: MoveRecord[] = [];
  for (const stored of doc.moves) {
    const applied = chess.move(stored.san);
    moves.push({
      ply: stored.ply,
      san: applied.san,
      fen: chess.fen(),
      color: applied.color,
      playedAt: stored.playedAt,
    });
  }
  return {
    roomId: doc.roomId,
    hostId: doc.hostId,
    timeControl: doc.timeControl,
    initialFen: doc.initialFen,
    chess,
    moves,
    clock: { ...doc.clockState },
    status: doc.status,
    result: doc.result,
    moveSequence: doc.moveSequence,
    liveEvaluationEnabled: doc.liveEvaluationEnabled,
    liveEvaluationConsent: { ...doc.liveEvaluationConsent },
    whiteName: doc.whitePlayer?.name ?? null,
    blackName: doc.blackPlayer?.name ?? null,
    connected: { w: false, b: false },
    finishedAt: doc.finishedAt,
  };
}

/** Build the client-facing snapshot (ids are never exposed). */
export function toPublicState(live: LiveGame): PublicGameState {
  const history = live.chess.history({ verbose: true });
  const last = history[history.length - 1];
  return {
    roomId: live.roomId,
    status: live.status,
    result: live.result,
    timeControl: live.timeControl,
    fen: live.chess.fen(),
    sans: live.moves.map((move) => move.san),
    pgn: gamePgn(live),
    moveSequence: live.moveSequence,
    turn: live.chess.turn(),
    lastMove: last ? { from: last.from, to: last.to } : null,
    clock: {
      whiteMs: live.clock.whiteMs,
      blackMs: live.clock.blackMs,
      activeColor: live.clock.activeColor,
      startedAt: live.clock.startedAt,
    },
    players: {
      white: live.whiteName ? { name: live.whiteName } : null,
      black: live.blackName ? { name: live.blackName } : null,
    },
    connected: { ...live.connected },
    liveEvaluationEnabled: live.liveEvaluationEnabled,
    liveEvaluationConsent: { ...live.liveEvaluationConsent },
  };
}

/**
 * Rebuild the game as a real PGN document by replaying the stored SANs into
 * a fresh chess.js instance and setting the headers from authoritative state.
 * The live rules engine is never mutated with presentation headers.
 */
export function gamePgn(live: LiveGame): string {
  const chess = new Chess(live.initialFen ?? undefined);
  for (const move of live.moves) chess.move(move.san);
  chess.setHeader("Event", "HAK multiplayer");
  chess.setHeader("Site", "HAK (Horse and King)");
  chess.setHeader("White", live.whiteName ?? "Waiting for opponent");
  chess.setHeader("Black", live.blackName ?? "Waiting for opponent");
  chess.setHeader("Result", live.result ?? "*");
  if (live.initialFen) {
    chess.setHeader("SetUp", "1");
    chess.setHeader("FEN", live.initialFen);
  }
  return chess.pgn();
}

/**
 * How many plies a takeback requested by `requester` would retract:
 *
 * - It is the requester's turn: the opponent has replied since their last
 *   move, so both the reply and the requester's move come back (2 plies).
 * - It is the opponent's turn: the requester moved last, so only that move
 *   comes back (1 ply).
 *
 * Returns null when the game has no moves or too few plies for that undo.
 */
export function takebackPliesFor(live: LiveGame, requester: MoveColor): number | null {
  const count = live.moves.length;
  if (count === 0) return null;
  const plies = live.chess.turn() === requester ? 2 : 1;
  return count >= plies ? plies : null;
}

/**
 * Roll the game back for an accepted takeback request. Rebuilds the board by
 * replaying the remaining SANs from the initial FEN, bumps `moveSequence` so
 * stale client moves are refused, and hands the clock to the requester
 * (timed games only; unlimited keeps `activeColor: null`). Returns the
 * number of plies removed, or null when the request is no longer valid.
 */
export function applyTakeback(
  live: LiveGame,
  requester: MoveColor,
  now: number,
): number | null {
  if (live.status !== "active") return null;
  const plies = takebackPliesFor(live, requester);
  if (plies === null) return null;

  const kept = live.moves.slice(0, live.moves.length - plies);
  const chess = new Chess(live.initialFen ?? undefined);
  const moves: MoveRecord[] = [];
  for (const old of kept) {
    const applied = chess.move(old.san);
    moves.push({
      ply: moves.length + 1,
      san: applied.san,
      fen: chess.fen(),
      color: applied.color,
      playedAt: old.playedAt,
    });
  }

  live.chess = chess;
  live.moves = moves;
  live.moveSequence += 1;

  if (parseTimeControl(live.timeControl).baseMs !== null) {
    live.clock.activeColor = requester;
    live.clock.startedAt = now;
  } else {
    live.clock.activeColor = null;
    live.clock.startedAt = null;
  }
  return plies;
}

/**
 * Elapse the active side's clock up to `now`. No-op for unlimited games
 * (`activeColor` stays null). Returns true when the active side has
 * flagged (bank at or below zero).
 */
export function tickClock(live: LiveGame, now: number): boolean {
  const clock = live.clock;
  if (!clock.activeColor || clock.startedAt === null) return false;
  const elapsed = now - clock.startedAt;
  clock.startedAt = now;
  if (clock.activeColor === "w") {
    clock.whiteMs -= elapsed;
    return clock.whiteMs <= 0;
  }
  clock.blackMs -= elapsed;
  return clock.blackMs <= 0;
}

/** Stop all ticking (game over by any reason). */
function stopClock(live: LiveGame): void {
  live.clock.activeColor = null;
  live.clock.startedAt = null;
}

/** The given side ran out of time: they lose. */
export function finishOnTime(
  live: LiveGame,
  flagged: MoveColor,
  now: number,
): void {
  live.status = "finished";
  live.result = flagged === "w" ? "0-1" : "1-0";
  stopClock(live);
  live.finishedAt = new Date(now);
}

/** chess.js reports game over — classify mate vs. draw honestly. */
export function finishFromChess(live: LiveGame, now: number): void {
  live.status = "finished";
  if (live.chess.isCheckmate()) {
    // The side to move is mated, so the side that just moved won.
    live.result = live.chess.turn() === "w" ? "0-1" : "1-0";
  } else {
    live.result = "1/2-1/2";
  }
  stopClock(live);
  live.finishedAt = new Date(now);
}

/** The given side resigns: they lose. */
export function finishByResignation(
  live: LiveGame,
  resigning: MoveColor,
  now: number,
): void {
  live.status = "finished";
  live.result = resigning === "w" ? "0-1" : "1-0";
  stopClock(live);
  live.finishedAt = new Date(now);
}

/**
 * Apply a move that has already been validated for shape. chess.js rejects
 * illegal moves by throwing — the caller turns that into a `game:error`.
 * Returns the increment applied to the mover (0 for unlimited).
 */
export function applyMove(
  live: LiveGame,
  mover: MoveColor,
  from: string,
  to: string,
  promotion: "q" | "r" | "b" | "n" | undefined,
  now: number,
): number {
  const { incMs } = parseTimeControl(live.timeControl);
  const applied = live.chess.move({ from, to, ...(promotion ? { promotion } : {}) });

  if (mover === "w") live.clock.whiteMs += incMs;
  else live.clock.blackMs += incMs;

  // Hand the ticking over to the opponent (timed games only — unlimited
  // keeps activeColor null and never ticks).
  if (live.clock.activeColor) {
    live.clock.activeColor = mover === "w" ? "b" : "w";
    live.clock.startedAt = now;
  }

  live.moves.push({
    ply: live.moves.length + 1,
    san: applied.san,
    fen: live.chess.fen(),
    color: applied.color,
    playedAt: now,
  });
  live.moveSequence += 1;
  return incMs;
}
