import {
  DOODLE_MAX_BATCH_POINTS,
  DOODLE_MAX_OPS_PER_TURN,
  DOODLE_MAX_STROKE_POINTS,
  type DoodleDrawingSnapshot,
  type DoodleDrawTool,
  type DoodleFillOp,
  type DoodleOp,
  type DoodlePoint,
  type DoodleStrokeOp,
} from "./types";

/**
 * Server-side drawing history for one room's current turn.
 *
 * The server owns the canonical operation log. Drawers send a stroke id,
 * tool, colour, size and normalized points; earlier strokes are immutable
 * and undo/redo/clear work by moving through snapshots of the operation
 * list. Active strokes are committed when the drawer lifts the pointer or
 * when a turn ends, so a disconnect can never lose the visible drawing.
 */

export const DOODLE_MAX_HISTORY_STEPS = 400;

export class DoodleDrawingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "DoodleDrawingError";
    this.code = code;
  }
}

interface ActiveStroke {
  strokeId: string;
  playerId: string;
  tool: DoodleDrawTool;
  color: string;
  size: number;
  seq: number;
  points: DoodlePoint[];
  nextBatchSeq: number;
}

export interface BeginStrokeInput {
  strokeId: string;
  tool: DoodleDrawTool;
  color: string;
  size: number;
  point: DoodlePoint;
}

export interface DrawingSnapshot extends DoodleDrawingSnapshot {
  activeStroke: DoodleStrokeOp | null;
  activeStrokeId: string | null;
}

export class DoodleDrawing {
  revision = 0;
  turnNumber = 0;
  private nextSeq = 1;
  private history: DoodleOp[][] = [[]];
  private index = 0;
  private active: ActiveStroke | null = null;
  private usedIds = new Set<string>();

  /** Current committed operations (do not mutate). */
  ops(): DoodleOp[] {
    return this.history[this.index] ?? [];
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.history.length - 1;
  }

  get hasActiveStroke(): boolean {
    return this.active !== null;
  }

  get activeStrokeId(): string | null {
    return this.active?.strokeId ?? null;
  }

  /** Begin a fresh turn: blank canvas and a clean undo history. */
  reset(turnNumber: number): void {
    this.turnNumber = turnNumber;
    this.revision += 1;
    this.history = [[]];
    this.index = 0;
    this.active = null;
    this.usedIds.clear();
  }

  /** Drop everything (room reset before a match). */
  resetMatch(): void {
    this.turnNumber = 0;
    this.revision += 1;
    this.nextSeq = 1;
    this.history = [[]];
    this.index = 0;
    this.active = null;
    this.usedIds.clear();
  }

  snapshot(): DrawingSnapshot {
    return {
      revision: this.revision,
      turnNumber: this.turnNumber,
      ops: this.ops(),
      activeStroke: this.activeOp(),
      canUndo: this.canUndo,
      canRedo: this.canRedo,
      activeStrokeId: this.activeStrokeId,
    };
  }

  /** The live stroke as a regular operation, for complete snapshots. */
  activeOp(): DoodleStrokeOp | null {
    const active = this.active;
    if (!active) return null;
    return {
      kind: "stroke",
      id: active.strokeId,
      seq: active.seq,
      playerId: active.playerId,
      tool: active.tool,
      color: active.color,
      size: active.size,
      points: active.points,
    };
  }

  beginStroke(playerId: string, input: BeginStrokeInput): { seq: number } {
    if (this.active) {
      throw new DoodleDrawingError(
        "StrokeInProgress",
        "Finish the current stroke before starting another.",
      );
    }
    if (this.usedIds.has(input.strokeId)) {
      throw new DoodleDrawingError("DuplicateStroke", "That stroke was already used.");
    }
    if (this.ops().length >= DOODLE_MAX_OPS_PER_TURN) {
      throw new DoodleDrawingError(
        "CanvasFull",
        "This drawing has reached the stroke limit. Undo or clear before adding more.",
      );
    }
    const seq = this.nextSeq;
    this.nextSeq += 1;
    this.usedIds.add(input.strokeId);
    this.active = {
      strokeId: input.strokeId,
      playerId,
      tool: input.tool,
      color: input.color,
      size: input.size,
      seq,
      points: [input.point],
      nextBatchSeq: 1,
    };
    return { seq };
  }

  addPoints(
    playerId: string,
    strokeId: string,
    batchSeq: number,
    points: DoodlePoint[],
  ): { batchSeq: number } {
    const active = this.requireActive(playerId, strokeId);
    if (batchSeq !== active.nextBatchSeq) {
      throw new DoodleDrawingError(
        "OutOfSequence",
        "Drawing update arrived out of sequence.",
      );
    }
    if (points.length > DOODLE_MAX_BATCH_POINTS) {
      throw new DoodleDrawingError(
        "TooManyPoints",
        `Send at most ${DOODLE_MAX_BATCH_POINTS} points per update.`,
      );
    }
    if (active.points.length + points.length > DOODLE_MAX_STROKE_POINTS) {
      throw new DoodleDrawingError(
        "StrokeTooLong",
        "This stroke is too long. Lift the pointer and start a new one.",
      );
    }
    for (const point of points) active.points.push([point[0], point[1]]);
    active.nextBatchSeq += 1;
    return { batchSeq };
  }

  endStroke(
    playerId: string,
    strokeId: string,
    batchSeq: number,
  ): { revision: number } {
    const active = this.requireActive(playerId, strokeId);
    if (batchSeq !== active.nextBatchSeq) {
      throw new DoodleDrawingError(
        "OutOfSequence",
        "Stroke end arrived out of sequence.",
      );
    }
    this.active = null;
    const op: DoodleStrokeOp = {
      kind: "stroke",
      id: active.strokeId,
      seq: active.seq,
      playerId: active.playerId,
      tool: active.tool,
      color: active.color,
      size: active.size,
      points: active.points,
    };
    this.commit(op);
    return { revision: this.revision };
  }

  fill(playerId: string, color: string): { revision: number } {
    if (this.active) {
      throw new DoodleDrawingError(
        "StrokeInProgress",
        "Finish the current stroke first.",
      );
    }
    if (this.ops().length >= DOODLE_MAX_OPS_PER_TURN) {
      throw new DoodleDrawingError(
        "CanvasFull",
        "This drawing has reached the operation limit. Undo or clear first.",
      );
    }
    const seq = this.nextSeq;
    this.nextSeq += 1;
    const id = `fill-${seq}`;
    this.usedIds.add(id);
    const op: DoodleFillOp = {
      kind: "fill",
      id,
      seq,
      playerId,
      color,
    };
    this.commit(op);
    return { revision: this.revision };
  }

  undo(): boolean {
    this.requireNoActiveStroke();
    if (!this.canUndo) return false;
    this.index -= 1;
    this.revision += 1;
    return true;
  }

  redo(): boolean {
    this.requireNoActiveStroke();
    if (!this.canRedo) return false;
    this.index += 1;
    this.revision += 1;
    return true;
  }

  clear(): boolean {
    this.requireNoActiveStroke();
    if (this.ops().length === 0) return false;
    this.pushSnapshot([]);
    this.revision += 1;
    return true;
  }

  /**
   * Commit a live stroke at its current point. Used when a turn ends while
   * the drawer is still holding the pointer down. Returns true if anything
   * was committed.
   */
  finalizeActive(): boolean {
    if (!this.active) return false;
    const active = this.active;
    this.active = null;
    const op: DoodleStrokeOp = {
      kind: "stroke",
      id: active.strokeId,
      seq: active.seq,
      playerId: active.playerId,
      tool: active.tool,
      color: active.color,
      size: active.size,
      points: active.points,
    };
    this.commit(op);
    return true;
  }

  private requireNoActiveStroke(): void {
    if (this.active) {
      throw new DoodleDrawingError(
        "StrokeInProgress",
        "Finish the current stroke first.",
      );
    }
  }

  private requireActive(playerId: string, strokeId: string): ActiveStroke {
    if (!this.active || this.active.strokeId !== strokeId) {
      throw new DoodleDrawingError(
        "UnknownStroke",
        "That stroke is no longer active.",
      );
    }
    if (this.active.playerId !== playerId) {
      throw new DoodleDrawingError(
        "NotYourStroke",
        "You cannot edit another player's stroke.",
      );
    }
    return this.active;
  }

  private commit(op: DoodleOp): void {
    const next = [...this.ops(), op];
    this.pushSnapshot(next);
    this.revision += 1;
  }

  private pushSnapshot(next: DoodleOp[]): void {
    this.history = this.history.slice(0, this.index + 1);
    this.history.push(next);
    if (this.history.length > DOODLE_MAX_HISTORY_STEPS) {
      this.history.shift();
    }
    this.index = this.history.length - 1;
  }
}
