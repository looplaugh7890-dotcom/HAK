"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Chess } from "chess.js";
import type { Move, Square } from "chess.js";
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lightbulb,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { ChessboardPanel } from "@/components/chess/ChessboardPanel";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMoveSound, type SoundKind } from "@/hooks/useMoveSound";
import {
  DIFFICULTY_BANDS,
  DIFFICULTY_ORDER,
  countByDifficulty,
  expectedSolverPly,
  formatMoveLine,
  getPuzzlePlies,
  isMatingMove,
  lastMoveAtPly,
  matchesSolutionPly,
  playPuzzlePly,
  positionAtPly,
  ratingRangeLabel,
  solverMoveCount,
} from "@/lib/puzzles/logic";
import type { Puzzle, PuzzleDifficulty } from "@/lib/puzzles/types";
import { usePuzzleHydrated, usePuzzleStore } from "@/stores/puzzle-store";
import { cn } from "@/lib/utils";

type TrainerStatus = "solving" | "solved" | "revealed";

interface Notice {
  tone: "neutral" | "error" | "success";
  text: string;
}

const REPLY_DELAY_MS = 520;

function soundForSan(san: string): SoundKind {
  if (san.includes("#") || san.includes("+")) return "check";
  if (san.includes("x")) return "capture";
  return "move";
}

function firstPuzzleOf(puzzles: readonly Puzzle[], difficulty: PuzzleDifficulty): Puzzle {
  return puzzles.find((puzzle) => puzzle.difficulty === difficulty) ?? puzzles[0];
}

export interface PuzzleTrainerProps {
  puzzles: readonly Puzzle[];
}

/**
 * The puzzle workspace: board on the left, coaching and queue on the right.
 *
 * The board is fully controlled by chess.js: the solver's move is accepted
 * only when it matches the next solver ply of the validated solution, and the
 * scripted defence is played back automatically. Progress is stored locally
 * (`chessverse-puzzles`) and only rendered after hydration so the server HTML
 * and the first client paint agree.
 */
export function PuzzleTrainer({ puzzles }: PuzzleTrainerProps) {
  const hydrated = usePuzzleHydrated();
  const progress = usePuzzleStore((state) => state.progress);
  const recordMistake = usePuzzleStore((state) => state.recordMistake);
  const recordHint = usePuzzleStore((state) => state.recordHint);
  const markSolved = usePuzzleStore((state) => state.markSolved);
  const playSound = useMoveSound();

  const [difficulty, setDifficulty] = useState<PuzzleDifficulty>("easy");
  const [puzzleId, setPuzzleId] = useState<string>(
    () => firstPuzzleOf(puzzles, "easy").id,
  );
  const [cursor, setCursor] = useState(0);
  const [status, setStatus] = useState<TrainerStatus>("solving");
  const [hintStage, setHintStage] = useState<0 | 1 | 2>(0);
  const [replyPending, setReplyPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // SAN of an alternative mating move on the final ply (e.g. Qa8# instead of
  // Qd8#), so the displayed line always matches what was actually played.
  const [finalSanOverride, setFinalSanOverride] = useState<string | null>(null);
  // Remounts the controlled board on reset/select so its local selection and
  // promotion state are cleared even when the returned FEN is unchanged.
  const [boardNonce, setBoardNonce] = useState(0);

  const replyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearReplyTimer = useCallback(() => {
    if (replyTimer.current !== null) {
      clearTimeout(replyTimer.current);
      replyTimer.current = null;
    }
  }, []);

  // Navigating away mid-reply must never leave a timer running.
  useEffect(() => {
    return () => {
      if (replyTimer.current !== null) {
        clearTimeout(replyTimer.current);
        replyTimer.current = null;
      }
    };
  }, []);

  const filtered = useMemo(
    () => puzzles.filter((puzzle) => puzzle.difficulty === difficulty),
    [puzzles, difficulty],
  );

  const puzzle =
    filtered.find((candidate) => candidate.id === puzzleId) ??
    filtered[0] ??
    puzzles[0];
  const puzzleIndex = filtered.findIndex(
    (candidate) => candidate.id === puzzle.id,
  );

  const plies = useMemo(() => getPuzzlePlies(puzzle), [puzzle]);
  const fen = positionAtPly(puzzle, plies, cursor);
  const lastMove = lastMoveAtPly(plies, cursor);
  const mateIn = solverMoveCount(puzzle);
  const entry = hydrated ? progress[puzzle.id] : undefined;
  const isRecordedSolved = Boolean(entry?.solved);

  const solvedCounts = useMemo(
    () => countByDifficulty(puzzles, (id) => Boolean(progress[id]?.solved)),
    [puzzles, progress],
  );

  const resetBoardState = useCallback(() => {
    clearReplyTimer();
    setCursor(0);
    setStatus("solving");
    setHintStage(0);
    setReplyPending(false);
    setNotice(null);
    setFinalSanOverride(null);
    setBoardNonce((nonce) => nonce + 1);
  }, [clearReplyTimer]);

  const selectPuzzle = useCallback(
    (id: string) => {
      if (id === puzzleId) {
        resetBoardState();
        return;
      }
      resetBoardState();
      setPuzzleId(id);
    },
    [puzzleId, resetBoardState],
  );

  const switchDifficulty = useCallback(
    (next: PuzzleDifficulty) => {
      if (next === difficulty) return;
      const nextList = puzzles.filter((item) => item.difficulty === next);
      const target =
        nextList.find((item) => !progress[item.id]?.solved) ??
        nextList[0] ??
        puzzles[0];
      resetBoardState();
      setDifficulty(next);
      setPuzzleId(target.id);
    },
    [difficulty, puzzles, progress, resetBoardState],
  );

  const goRelative = useCallback(
    (delta: number) => {
      if (filtered.length === 0) return;
      const currentIndex = Math.max(puzzleIndex, 0);
      const nextIndex =
        (currentIndex + delta + filtered.length) % filtered.length;
      selectPuzzle(filtered[nextIndex].id);
    },
    [filtered, puzzleIndex, selectPuzzle],
  );

  const handleHint = useCallback(() => {
    if (status !== "solving" || replyPending) return;
    const expected = expectedSolverPly(plies, cursor);
    if (!expected) return;
    if (hintStage === 0) {
      setHintStage(1);
      recordHint(puzzle.id);
      setNotice({
        tone: "neutral",
        text: `Hint: look at the piece on ${expected.from}.`,
      });
    } else if (hintStage === 1) {
      setHintStage(2);
      recordHint(puzzle.id);
      setNotice({
        tone: "neutral",
        text: `Hint: the piece on ${expected.from} has a winning destination.`,
      });
    }
  }, [status, replyPending, plies, cursor, hintStage, recordHint, puzzle.id]);

  const handleShowSolution = useCallback(() => {
    if (status !== "solving") return;
    clearReplyTimer();
    setReplyPending(false);
    setHintStage(0);
    setCursor(plies.length);
    setStatus("revealed");
    setNotice({
      tone: "neutral",
      text: "Solution revealed — reset to try it yourself.",
    });
  }, [status, clearReplyTimer, plies.length]);

  const handlePositionMove = useCallback(
    (
      from: Square,
      to: Square,
      promotion?: "q" | "r" | "b" | "n",
    ): Move | null => {
      if (status !== "solving" || replyPending) return null;
      const expected = expectedSolverPly(plies, cursor);
      if (!expected) return null;

      let move: Move | null = null;
      if (matchesSolutionPly(expected, from, to, promotion)) {
        try {
          move = playPuzzlePly(expected);
        } catch {
          move = null;
        }
      } else if (
        cursor === plies.length - 1 &&
        isMatingMove(fen, from, to, promotion)
      ) {
        // An equally valid mate on the last move is accepted too.
        try {
          move = new Chess(fen).move({ from, to, promotion });
        } catch {
          move = null;
        }
      }

      if (!move) {
        recordMistake(puzzle.id);
        setNotice({
          tone: "error",
          text: "Not the move — the position stays put. Try again.",
        });
        return null;
      }

      const nextCursor = cursor + 1;
      setCursor(nextCursor);
      setHintStage(0);
      setFinalSanOverride(move.san === expected.san ? null : move.san);

      if (nextCursor >= plies.length) {
        setStatus("solved");
        markSolved(puzzle.id);
        setNotice({
          tone: "success",
          text: `Solved — mate in ${mateIn}. Every move was forced.`,
        });
        return move;
      }

      // The scripted defence answers after a short beat so the solver can
      // read the position. The board is locked while it is pending.
      const reply = plies[nextCursor];
      setReplyPending(true);
      setNotice(null);
      clearReplyTimer();
      replyTimer.current = setTimeout(() => {
        replyTimer.current = null;
        setCursor((current) => Math.min(current + 1, plies.length));
        setReplyPending(false);
        playSound(soundForSan(reply.san));
      }, REPLY_DELAY_MS);
      return move;
    },
    [
      status,
      replyPending,
      plies,
      cursor,
      fen,
      puzzle.id,
      mateIn,
      recordMistake,
      markSolved,
      clearReplyTimer,
      playSound,
    ],
  );

  const allowMove =
    status === "solving" &&
    !replyPending &&
    cursor % 2 === 0 &&
    cursor < plies.length;

  const extraSquareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};
    if (status !== "solving" || replyPending) return styles;
    const expected = expectedSolverPly(plies, cursor);
    if (!expected) return styles;
    if (hintStage >= 1) {
      styles[expected.from] = {
        boxShadow:
          "inset 0 0 0 3px color-mix(in srgb, var(--primary) 85%, transparent)",
        backgroundColor: "color-mix(in srgb, var(--primary) 22%, transparent)",
      };
    }
    if (hintStage >= 2) {
      styles[expected.to] = {
        boxShadow:
          "inset 0 0 0 3px color-mix(in srgb, var(--warning) 85%, transparent)",
        backgroundColor: "color-mix(in srgb, var(--warning) 20%, transparent)",
      };
    }
    return styles;
  }, [status, replyPending, plies, cursor, hintStage]);

  const shownPlyCount = status === "revealed" ? plies.length : cursor;
  const displayPlies = useMemo(
    () =>
      finalSanOverride
        ? plies.map((ply, index) =>
            index === plies.length - 1 ? { ...ply, san: finalSanOverride } : ply,
          )
        : plies,
    [plies, finalSanOverride],
  );
  const playedLine = formatMoveLine(puzzle, displayPlies, shownPlyCount);
  const revealIdea = status !== "solving";

  const statusText =
    status === "solved"
      ? `Solved — mate in ${mateIn}.`
      : status === "revealed"
        ? "Solution revealed."
        : replyPending
          ? "Opponent is replying…"
          : cursor === 0
            ? `Find the forced mate in ${mateIn}.`
            : `Keep going — mate in ${mateIn}.`;

  const noticeTone =
    notice?.tone === "error"
      ? "text-destructive"
      : notice?.tone === "success"
        ? "text-success"
        : "text-foreground";

  const StatusIcon =
    status === "solved"
      ? CheckCircle2
      : status === "revealed"
        ? Eye
        : replyPending
          ? RotateCcw
          : Target;

  const hintDisabled = status !== "solving" || replyPending || hintStage >= 2;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Puzzles"
        badge={
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/30 bg-primary/10 text-primary"
          >
            <Sparkles className="size-3" aria-hidden="true" />
            Mate puzzles
          </Badge>
        }
        description="Sharpen your calculation with forced mates. Each line is engine-checked and rated across three bands — solve it, or reveal the idea and try again."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Board column */}
        <div className="min-w-0">
          <div className="mx-auto w-full max-w-[44rem] space-y-3 lg:mx-0">
            {/* Difficulty bands */}
            <div
              role="tablist"
              aria-label="Puzzle difficulty"
              className="panel grid grid-cols-3 gap-1 rounded-xl p-1.5"
            >
              {DIFFICULTY_ORDER.map((key) => {
                const band = DIFFICULTY_BANDS[key];
                const active = key === difficulty;
                const counts = solvedCounts[key];
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchDifficulty(key)}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-3",
                      active
                        ? "bg-primary/12 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--primary)_42%,transparent)]"
                        : "hover:bg-secondary/70",
                    )}
                  >
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-sm font-semibold tracking-tight",
                          active ? "text-primary" : "text-foreground/85",
                        )}
                      >
                        {band.label}
                      </span>
                      <span className="block font-mono text-[11px] tabular-nums text-dim">
                        {ratingRangeLabel(key)}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                        active
                          ? "border-primary/40 bg-primary/10 text-primary"
                          : "border-border text-dim",
                      )}
                    >
                      {hydrated ? counts.solved : 0}/{counts.total}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Board */}
            <div className="panel rounded-2xl p-2.5 sm:p-4">
              <div className="mb-2.5 flex min-h-8 items-center justify-between gap-3 px-1 sm:mb-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border",
                      status === "solved"
                        ? "border-success/40 bg-success/10 text-success"
                        : status === "revealed"
                          ? "border-border bg-secondary text-muted-foreground"
                          : notice?.tone === "error"
                            ? "border-destructive/40 bg-destructive/10 text-destructive"
                            : "border-primary/35 bg-primary/10 text-primary",
                    )}
                  >
                    <StatusIcon
                      className={cn(
                        "size-3.5",
                        status === "solving" &&
                          replyPending &&
                          "animate-spin [animation-duration:1.2s]",
                      )}
                      aria-hidden="true"
                    />
                  </span>
                  <p
                    role="status"
                    aria-live="polite"
                    className={cn(
                      "text-sm font-medium leading-snug",
                      notice ? noticeTone : "text-foreground",
                    )}
                  >
                    {notice?.text ?? statusText}
                  </p>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex">
                  <Target className="size-3 text-primary" aria-hidden="true" />
                  Mate in {mateIn}
                </span>
              </div>

              <div
                className="board-fit"
                style={
                  {
                    "--board-reserve": "23rem",
                    "--board-max": "42rem",
                    "--board-siblings": "0px",
                  } as CSSProperties
                }
              >
                <ChessboardPanel
                  key={boardNonce}
                  fenOverride={fen}
                  lastMoveOverride={lastMove}
                  allowMove={allowMove}
                  orientation="white"
                  onPositionMove={handlePositionMove}
                  extraSquareStyles={extraSquareStyles}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Coaching rail */}
        <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[4.75rem]">
          {/* Current puzzle */}
          <section
            aria-label="Current puzzle"
            className="panel rounded-2xl p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-dim">
                {DIFFICULTY_BANDS[puzzle.difficulty].label} ·{" "}
                {ratingRangeLabel(puzzle.difficulty)}
              </p>
              <div className="flex items-center gap-1.5">
                {isRecordedSolved ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
                    <Check className="size-3" aria-hidden="true" />
                    Solved
                  </span>
                ) : null}
                <span
                  className="rounded-md border border-border bg-surface-sunken px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-primary"
                  title="Curated puzzle rating"
                >
                  {puzzle.rating}
                </span>
              </div>
            </div>

            <h2 className="mt-2 text-lg font-semibold leading-snug tracking-tight text-foreground">
              {puzzle.title}
            </h2>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Sparkles className="size-3 text-primary" aria-hidden="true" />
                {puzzle.theme}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <Target className="size-3 text-primary" aria-hidden="true" />
                Mate in {mateIn}
              </span>
            </div>

            {/* Played line */}
            <div className="mt-3 rounded-lg border border-border bg-surface-sunken px-3 py-2.5">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                Line
              </p>
              <p
                className={cn(
                  "mt-1 min-h-5 break-words font-mono text-[13px] leading-relaxed",
                  playedLine ? "text-foreground" : "text-dim",
                )}
              >
                {playedLine || "1. ?"}
              </p>
            </div>

            {/* Coaching note */}
            <div className="mt-3 rounded-lg border border-border/70 bg-card/60 px-3 py-2.5">
              <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-dim">
                Idea
              </p>
              {revealIdea ? (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {puzzle.idea}
                </p>
              ) : (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Solve the puzzle or reveal the solution to read the coaching
                  note.
                </p>
              )}
            </div>

            {entry && (entry.mistakes > 0 || entry.hints > 0) ? (
              <p className="mt-3 text-[11px] text-dim">
                This puzzle:{" "}
                {entry.mistakes > 0
                  ? `${entry.mistakes} wrong ${entry.mistakes === 1 ? "attempt" : "attempts"}`
                  : null}
                {entry.mistakes > 0 && entry.hints > 0 ? " · " : null}
                {entry.hints > 0
                  ? `${entry.hints} ${entry.hints === 1 ? "hint" : "hints"}`
                  : null}
                {isRecordedSolved ? " · solved" : null}
              </p>
            ) : null}

            {/* Actions */}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleHint}
                disabled={hintDisabled}
                className="w-full"
              >
                <Lightbulb className="size-4" aria-hidden="true" />
                {hintStage === 0 ? "Hint" : "Another hint"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleShowSolution}
                disabled={status !== "solving"}
                className="w-full"
              >
                <Eye className="size-4" aria-hidden="true" />
                Show solution
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={resetBoardState}
                className="col-span-2 w-full"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Reset puzzle
              </Button>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/70 pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => goRelative(-1)}
                aria-label="Previous puzzle"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                Prev
              </Button>
              <span className="font-mono text-[11px] tabular-nums text-dim">
                {puzzleIndex + 1} / {filtered.length}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => goRelative(1)}
                aria-label="Next puzzle"
              >
                Next
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </section>

          {/* Queue */}
          <section aria-label="Puzzle queue" className="panel rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                {DIFFICULTY_BANDS[difficulty].label} queue
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-dim">
                {hydrated ? solvedCounts[difficulty].solved : 0}/
                {solvedCounts[difficulty].total} solved
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              {DIFFICULTY_BANDS[difficulty].blurb}
            </p>
            <ol className="mt-3 flex flex-col gap-1.5">
              {filtered.map((item, index) => {
                const active = item.id === puzzle.id;
                const done =
                  hydrated && Boolean(progress[item.id]?.solved);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectPuzzle(item.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                        active
                          ? "border-primary/45 bg-primary/10"
                          : "border-transparent bg-surface-sunken/60 hover:border-border hover:bg-secondary/60",
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-semibold tabular-nums",
                          done
                            ? "bg-success/15 text-success"
                            : active
                              ? "bg-primary/15 text-primary"
                              : "bg-secondary text-dim",
                        )}
                      >
                        {done ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : (
                          index + 1
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-[13px] font-medium",
                            active ? "text-foreground" : "text-foreground/85",
                          )}
                        >
                          {item.title}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {item.theme}
                          {hydrated && progress[item.id]?.solved
                            ? " · solved"
                            : ""}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-dim">
                        {item.rating}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-dim">
              Ratings are curated puzzle-Elo estimates. Progress is saved in
              this browser.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
