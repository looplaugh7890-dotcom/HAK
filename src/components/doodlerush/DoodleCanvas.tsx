"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  Eraser,
  PaintBucket,
  Paintbrush,
  Palette,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import type { Socket } from "socket.io-client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { emitWithAck } from "@/lib/doodlerush/client";
import type {
  DoodleAck,
  DoodleDrawBeginAck,
  DoodleDrawEndAck,
  DoodleDrawPointsAck,
} from "@/lib/doodlerush/protocol";
import {
  DOODLE_CANVAS_HEIGHT,
  DOODLE_CANVAS_WIDTH,
  DOODLE_MAX_BATCH_POINTS,
  DOODLE_MAX_BRUSH_SIZE,
  DOODLE_MIN_BRUSH_SIZE,
  type DoodleDrawingSnapshot,
  type DoodleDrawTool,
  type DoodleOp,
  type DoodlePoint,
  type DoodleRoomView,
  type DoodleStrokeOp,
} from "@/lib/doodlerush/types";
import { cn } from "@/lib/utils";

/**
 * The shared drawing surface (D29).
 *
 * Ink is stroke-based end to end: the drawer streams pointer samples as
 * normalized `[x, y]` points (batched, sequence-numbered) over Socket.IO; the
 * server validates and sequences them, relays them to everyone else and keeps
 * the canonical operation history. This component replays committed ops from
 * `drawing`, in-progress strokes relayed by the server, and its own live
 * pointer stroke. Undo, redo, clear and fill are server commands whose
 * resulting full snapshot arrives as `doodle:draw-sync`.
 *
 * The canvas backing store is always the logical 1200×800 resolution; CSS
 * scales it to the available width while preserving the 3:2 aspect ratio.
 */

type ActiveTool = DoodleDrawTool | "fill";

const PALETTE = [
  "#1f2937",
  "#ffffff",
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#0ea5e9",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#92400e",
] as const;

interface LiveStroke {
  strokeId: string;
  pointerId: number;
  turnNumber: number;
  playerId: string;
  tool: DoodleDrawTool;
  color: string;
  size: number;
  seq: number;
  points: DoodlePoint[];
  pending: DoodlePoint[];
  nextBatchSeq: number;
  failed: boolean;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function makeStrokeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  const random = Math.random().toString(36).slice(2, 12);
  return `s${Date.now().toString(36)}${random}`.slice(0, 48);
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  op: Pick<DoodleStrokeOp, "tool" | "color" | "size" | "points">,
): void {
  const points = op.points;
  if (points.length === 0) return;
  const ink = op.tool === "eraser" ? "#ffffff" : op.color;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = op.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (points.length === 1) {
    const x = points[0][0] * DOODLE_CANVAS_WIDTH;
    const y = points[0][1] * DOODLE_CANVAS_HEIGHT;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.5, op.size / 2), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(points[0][0] * DOODLE_CANVAS_WIDTH, points[0][1] * DOODLE_CANVAS_HEIGHT);
  for (let index = 1; index < points.length; index += 1) {
    ctx.lineTo(
      points[index][0] * DOODLE_CANVAS_WIDTH,
      points[index][1] * DOODLE_CANVAS_HEIGHT,
    );
  }
  ctx.stroke();
}

function paintOp(ctx: CanvasRenderingContext2D, op: DoodleOp): void {
  if (op.kind === "fill") {
    ctx.fillStyle = op.color;
    ctx.fillRect(0, 0, DOODLE_CANVAS_WIDTH, DOODLE_CANVAS_HEIGHT);
    return;
  }
  paintStroke(ctx, op);
}

function paintCanvas(
  canvas: HTMLCanvasElement,
  drawing: DoodleDrawingSnapshot | null,
  live: LiveStroke | null,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, DOODLE_CANVAS_WIDTH, DOODLE_CANVAS_HEIGHT);
  if (drawing) {
    for (const op of drawing.ops) paintOp(ctx, op);
    if (drawing.activeStroke) paintStroke(ctx, drawing.activeStroke);
  }
  if (live) {
    paintStroke(ctx, {
      tool: live.tool,
      color: live.color,
      size: live.size,
      points: live.points,
    });
  }
  ctx.restore();
}

export interface DoodleCanvasProps {
  socket: Socket | null;
  room: DoodleRoomView;
  drawing: DoodleDrawingSnapshot | null;
  playerId: string | null;
  /** Append the drawer's own finished stroke locally (server excludes the sender from relays). */
  onLocalStroke: (op: DoodleStrokeOp) => void;
  /** Reclaim the seat / fetch a fresh snapshot after a rejected drawing command. */
  onResync: () => void;
  onError: (message: string) => void;
  /** Word choice, results or other overlays shown above the drawing surface. */
  overlay?: ReactNode;
  className?: string;
}

export function DoodleCanvas({
  socket,
  room,
  drawing,
  playerId,
  onLocalStroke,
  onResync,
  onError,
  overlay,
  className,
}: DoodleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<DoodleDrawingSnapshot | null>(drawing);
  const liveRef = useRef<LiveStroke | null>(null);
  const onLocalStrokeRef = useRef(onLocalStroke);
  const onResyncRef = useRef(onResync);
  const onErrorRef = useRef(onError);

  const [tool, setTool] = useState<ActiveTool>("brush");
  const [color, setColor] = useState<string>("#1f2937");
  const [size, setSize] = useState<number>(12);
  const [strokeActive, setStrokeActive] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [commandBusy, setCommandBusy] = useState(false);

  const turnNumber = room.game?.turnNumber ?? 0;
  const canDraw =
    room.status === "playing" &&
    room.game?.phase === "drawing" &&
    playerId !== null &&
    room.game.drawerId === playerId;

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    paintCanvas(canvas, drawingRef.current, liveRef.current);
  }, []);

  useEffect(() => {
    onLocalStrokeRef.current = onLocalStroke;
    onResyncRef.current = onResync;
    onErrorRef.current = onError;
  });

  useEffect(() => {
    drawingRef.current = drawing;
    redraw();
  }, [drawing, redraw]);

  // A turn change (or losing the drawer role) abandons any local pointer
  // stroke; the authoritative snapshot decides what is on the canvas.
  useEffect(() => {
    const live = liveRef.current;
    if (live && (!canDraw || live.turnNumber !== turnNumber)) {
      live.failed = true;
      liveRef.current = null;
      setStrokeActive(false);
    }
    redraw();
  }, [canDraw, turnNumber, drawing, redraw]);

  useEffect(() => {
    return () => {
      if (liveRef.current) liveRef.current.failed = true;
      liveRef.current = null;
    };
  }, []);

  // Brush (B) and Eraser (E) shortcuts for the active drawer. Ignored while
  // typing in any input/textarea so chat and name fields keep their keys.
  useEffect(() => {
    if (!canDraw) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "b") {
        event.preventDefault();
        setTool("brush");
      } else if (key === "e") {
        event.preventDefault();
        setTool("eraser");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canDraw]);

  const failLive = useCallback(
    (live: LiveStroke, message: string) => {
      if (live.failed) return;
      live.failed = true;
      if (liveRef.current === live) {
        liveRef.current = null;
        setStrokeActive(false);
      }
      redraw();
      onErrorRef.current(message);
      onResyncRef.current();
    },
    [redraw],
  );

  const flushLive = useCallback(
    (live: LiveStroke, all: boolean) => {
      if (!socket || live.failed) return;
      while (live.pending.length > 0) {
        const batch = live.pending.splice(0, DOODLE_MAX_BATCH_POINTS);
        const batchSeq = live.nextBatchSeq;
        live.nextBatchSeq += 1;
        void emitWithAck<DoodleAck<DoodleDrawPointsAck>>(
          socket,
          "doodle:draw-points",
          { strokeId: live.strokeId, batchSeq, points: batch },
        )
          .then((ack) => {
            if (!ack.ok) failLive(live, ack.error);
          })
          .catch((error: unknown) => {
            failLive(
              live,
              error instanceof Error
                ? error.message
                : "The drawing update did not reach the server.",
            );
          });
        if (!all) break;
      }
    },
    [socket, failLive],
  );

  function pointFromClient(
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number,
  ): DoodlePoint {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : 1;
    const height = rect.height > 0 ? rect.height : 1;
    return [
      Number(clamp01((clientX - rect.left) / width).toFixed(4)),
      Number(clamp01((clientY - rect.top) / height).toFixed(4)),
    ];
  }

  function runSnapshotCommand(
    event: "doodle:fill" | "doodle:undo" | "doodle:redo" | "doodle:clear",
    payload?: unknown,
  ): void {
    if (!socket || commandBusy) return;
    setCommandBusy(true);
    void emitWithAck<DoodleAck<{ drawing: DoodleDrawingSnapshot }>>(
      socket,
      event,
      payload,
    )
      .then((ack) => {
        if (!ack.ok) onErrorRef.current(ack.error);
      })
      .catch((error: unknown) =>
        onErrorRef.current(
          error instanceof Error
            ? error.message
            : "The drawing command did not reach the server.",
        ),
      )
      .finally(() => setCommandBusy(false));
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!canDraw || !socket || !playerId) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (liveRef.current) return;
    event.preventDefault();
    const canvas = event.currentTarget;
    const point = pointFromClient(canvas, event.clientX, event.clientY);

    if (tool === "fill") {
      runSnapshotCommand("doodle:fill", { color });
      return;
    }

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture may be unavailable (older browsers); events still work
      // while the pointer stays over the canvas.
    }

    const live: LiveStroke = {
      strokeId: makeStrokeId(),
      pointerId: event.pointerId,
      turnNumber,
      playerId,
      tool,
      color: tool === "eraser" ? "#ffffff" : color,
      size,
      seq: 0,
      points: [point],
      pending: [],
      nextBatchSeq: 1,
      failed: false,
    };
    liveRef.current = live;
    setStrokeActive(true);
    redraw();

    void emitWithAck<DoodleAck<DoodleDrawBeginAck>>(
      socket,
      "doodle:draw-begin",
      {
        strokeId: live.strokeId,
        tool: live.tool,
        color: live.color,
        size: live.size,
        point,
      },
    )
      .then((ack) => {
        if (!ack.ok) {
          failLive(live, ack.error);
          return;
        }
        live.seq = ack.seq;
      })
      .catch((error: unknown) =>
        failLive(
          live,
          error instanceof Error
            ? error.message
            : "The stroke did not reach the server.",
        ),
      );
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const live = liveRef.current;
    if (!live || live.pointerId !== event.pointerId || live.failed) return;
    event.preventDefault();
    const canvas = event.currentTarget;
    const native = event.nativeEvent;
    let samples: readonly { clientX: number; clientY: number }[] = [native];
    if (typeof native.getCoalescedEvents === "function") {
      const coalesced = native.getCoalescedEvents();
      if (coalesced.length > 0) samples = coalesced;
    }
    for (const sample of samples) {
      const point = pointFromClient(canvas, sample.clientX, sample.clientY);
      const last = live.points[live.points.length - 1];
      if (last && last[0] === point[0] && last[1] === point[1]) continue;
      live.points.push(point);
      live.pending.push(point);
    }
    if (live.pending.length >= 20) flushLive(live, false);
    redraw();
  }

  function finishPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
    const live = liveRef.current;
    if (!live || live.pointerId !== event.pointerId) return;
    if (!socket || live.failed) {
      liveRef.current = null;
      setStrokeActive(false);
      redraw();
      return;
    }
    // Any remaining points go out first; Socket.IO preserves their order
    // relative to the end frame below.
    flushLive(live, true);
    liveRef.current = null;
    setStrokeActive(false);
    redraw();
    onLocalStrokeRef.current({
      kind: "stroke",
      id: live.strokeId,
      seq: live.seq,
      playerId: live.playerId,
      tool: live.tool,
      color: live.color,
      size: live.size,
      points: [...live.points],
    });
    const endBatchSeq = live.nextBatchSeq;
    void emitWithAck<DoodleAck<DoodleDrawEndAck>>(socket, "doodle:draw-end", {
      strokeId: live.strokeId,
      batchSeq: endBatchSeq,
    })
      .then((ack) => {
        if (!ack.ok) failLive(live, ack.error);
      })
      .catch((error: unknown) =>
        failLive(
          live,
          error instanceof Error
            ? error.message
            : "The stroke did not finish cleanly.",
        ),
      );
  }

  function handleClearConfirm() {
    setClearOpen(false);
    runSnapshotCommand("doodle:clear");
  }

  const hasOps = (drawing?.ops.length ?? 0) > 0;
  const disabled = !canDraw || !socket;

  return (
    <div className={cn("doodle-canvas-wrap", className)}>
      <div className="doodle-canvas-frame">
        <canvas
          ref={canvasRef}
          width={DOODLE_CANVAS_WIDTH}
          height={DOODLE_CANVAS_HEIGHT}
          className={cn(
            "doodle-canvas",
            canDraw && "is-editable",
            canDraw && tool === "fill" && "is-fill",
          )}
          aria-label="DoodleRush drawing canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
        />
        {overlay ? <div className="doodle-canvas-overlay">{overlay}</div> : null}
      </div>

      <div
        className={cn("doodle-toolbar", !canDraw && "is-readonly")}
        role="toolbar"
        aria-label="Drawing tools"
      >
        <div className="doodle-toolbar-row">
          <div className="doodle-tool-group" role="group" aria-label="Tools">
            <Button
              type="button"
              size="sm"
              variant={tool === "brush" ? "default" : "outline"}
              className="gap-1.5"
              aria-pressed={tool === "brush"}
              disabled={disabled}
              onClick={() => setTool("brush")}
              title="Brush (B)"
            >
              <Paintbrush className="size-3.5" aria-hidden="true" />
              Brush
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === "eraser" ? "default" : "outline"}
              className="gap-1.5"
              aria-pressed={tool === "eraser"}
              disabled={disabled}
              onClick={() => setTool("eraser")}
              title="Eraser (E)"
            >
              <Eraser className="size-3.5" aria-hidden="true" />
              Eraser
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === "fill" ? "default" : "outline"}
              className="gap-1.5"
              aria-pressed={tool === "fill"}
              disabled={disabled}
              onClick={() => setTool("fill")}
              title="Fill the whole canvas with the selected colour"
            >
              <PaintBucket className="size-3.5" aria-hidden="true" />
              Fill
            </Button>
          </div>

          <div className="doodle-tool-group" role="group" aria-label="History">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={disabled || strokeActive || commandBusy || !drawing?.canUndo}
              onClick={() => runSnapshotCommand("doodle:undo")}
              title="Undo"
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              Undo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={disabled || strokeActive || commandBusy || !drawing?.canRedo}
              onClick={() => runSnapshotCommand("doodle:redo")}
              title="Redo"
            >
              <Redo2 className="size-3.5" aria-hidden="true" />
              Redo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 text-destructive hover:text-destructive"
              disabled={disabled || strokeActive || commandBusy || !hasOps}
              onClick={() => setClearOpen(true)}
              title="Clear the canvas"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Clear
            </Button>
          </div>
        </div>

        <div className="doodle-toolbar-row">
          <div
            className="doodle-palette"
            role="group"
            aria-label="Brush colours"
          >
            {PALETTE.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={cn(
                  "doodle-swatch",
                  color.toLowerCase() === swatch && "is-selected",
                )}
                style={{ backgroundColor: swatch }}
                aria-label={`Colour ${swatch}`}
                aria-pressed={color.toLowerCase() === swatch}
                disabled={disabled}
                onClick={() => {
                  setColor(swatch);
                  if (tool === "fill") return;
                  if (tool === "eraser") setTool("brush");
                }}
              />
            ))}
            <label
              className="doodle-swatch doodle-swatch-custom"
              title="Custom colour"
            >
              <input
                type="color"
                value={color}
                disabled={disabled}
                aria-label="Custom colour"
                onChange={(event) => {
                  setColor(event.target.value.toLowerCase());
                  if (tool === "eraser") setTool("brush");
                }}
              />
              <Palette className="size-3.5" aria-hidden="true" />
            </label>
          </div>

          <div className="doodle-size-control">
            <label
              htmlFor="doodle-brush-size"
              className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
            >
              Size
            </label>
            <input
              id="doodle-brush-size"
              type="range"
              min={DOODLE_MIN_BRUSH_SIZE}
              max={DOODLE_MAX_BRUSH_SIZE}
              step={2}
              value={size}
              disabled={disabled}
              onChange={(event) => setSize(Number(event.target.value))}
              aria-valuetext={`${size} pixels`}
              className="doodle-size-slider"
            />
            <span
              className="doodle-size-preview"
              aria-hidden="true"
              style={{
                width: `${Math.max(4, Math.min(30, size))}px`,
                height: `${Math.max(4, Math.min(30, size))}px`,
                backgroundColor: tool === "eraser" ? "#ffffff" : color,
              }}
            />
            <span className="w-8 text-right font-mono text-xs tabular-nums text-muted-foreground">
              {size}
            </span>
          </div>
        </div>

        {canDraw ? (
          <p className="doodle-toolbar-hint">
            {tool === "fill"
              ? "Fill tool: click the canvas to flood it with the selected colour."
              : "Undo and redo step through the drawing history; Clear asks first. Only you can draw this turn."}
          </p>
        ) : (
          <p className="doodle-toolbar-hint">
            {room.game?.phase === "drawing"
              ? `${room.game.drawerName} is drawing. The tools unlock when it is your turn.`
              : "The tools unlock while you are drawing."}
          </p>
        )}
      </div>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear the canvas?</DialogTitle>
            <DialogDescription>
              This removes everything on the canvas for this turn. Everyone in
              the room sees the blank canvas right away, but you can still undo
              it from the toolbar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setClearOpen(false)}
            >
              Keep drawing
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleClearConfirm}
            >
              Clear canvas
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
