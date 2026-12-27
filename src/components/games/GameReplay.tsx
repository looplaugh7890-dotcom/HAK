"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Sparkles, Trash2 } from "lucide-react";
import { Chess } from "chess.js";
import { toast } from "sonner";
import { ChessboardPanel } from "@/components/chess/ChessboardPanel";
import { GameControls } from "@/components/chess/GameControls";
import { MoveList } from "@/components/chess/MoveList";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getGameStatus } from "@/lib/chess/game";
import { getMaterialSummary } from "@/lib/chess/material";
import { analysisGameHref } from "@/lib/analysis/links";
import { selectFen, useGame } from "@/stores/game-store";
import { useSettings } from "@/stores/settings-store";

export interface GameReplayProps {
  gameId: string;
  /** SAN moves of the stored game, already validated by chess.js. */
  sans: string[];
  /** Starting FEN when the game does not start from the standard position. */
  startFen?: string;
  meta: { white: string; black: string; result: string };
  /** Original PGN text, kept for export. */
  pgn: string;
}

/**
 * Read-only replay of a stored game.
 *
 * The moves are loaded into the shared game store once on mount, so the board,
 * move list and navigation controls are the same components used for live play
 * — they are simply not allowed to change the position here.
 */
export function GameReplay({ gameId, sans, startFen, meta, pgn }: GameReplayProps) {
  const router = useRouter();
  const loadGame = useGame((s) => s.loadGame);
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const fen = useGame(selectFen);
  const orientation = useSettings((s) => s.boardOrientation);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /**
   * Replay the stored SAN list once per game, purely, so a corrupt record is
   * reported instead of crashing the board. The effect below only writes the
   * store, and cannot throw anything this check has not already seen.
   */
  const error = useMemo(() => {
    try {
      const chess = new Chess(startFen);
      for (const san of sans) chess.move(san);
      return null;
    } catch (cause) {
      return cause instanceof Error ? cause.message : String(cause);
    }
  }, [sans, startFen]);

  useEffect(() => {
    if (error) return;
    try {
      loadGame(sans, { startFen, meta });
    } catch {
      // Unreachable while `error` is null: the same moves were just replayed
      // above. Kept so a future change here fails soft rather than white-screen.
    }
  }, [sans, startFen, meta, loadGame, error]);

  const position = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      // A malformed stored FEN must not crash the page; fall back to the
      // standard position and let the error state below explain itself.
      return new Chess();
    }
  }, [fen]);
  const status = useMemo(() => getGameStatus(position), [position]);
  const material = useMemo(() => getMaterialSummary(fen), [fen]);

  const downloadPgn = useCallback(() => {
    const blob = new Blob([pgn], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${meta.white} vs ${meta.black}`.replace(/[^\w .-]+/g, "_") + ".pgn";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [pgn, meta.white, meta.black]);

  const removeGame = useCallback(async () => {
    setDeleting(true);
    try {
      const response = await fetch(`/api/games/${gameId}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        toast.error("Could not delete the game", {
          description: body?.error ?? `HTTP ${response.status}`,
        });
        return;
      }
      toast.success("Game deleted");
      router.push("/games");
    } catch {
      toast.error("Could not delete the game", {
        description: "The server could not be reached.",
      });
    } finally {
      setDeleting(false);
    }
  }, [gameId, router]);

  const whiteBottom = orientation === "white";

  const whiteCard = (
    <PlayerLine
      name={meta.white}
      color="w"
      advantage={material.advantage > 0 ? material.display : undefined}
    />
  );
  const blackCard = (
    <PlayerLine
      name={meta.black}
      color="b"
      advantage={material.advantage < 0 ? `+${Math.abs(material.advantage)}` : undefined}
    />
  );

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-6">
        <p className="text-sm font-medium text-destructive">
          This stored game could not be replayed
        </p>
        <p className="mt-1 font-mono text-xs text-destructive/90">{error}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          The original PGN is still available for download below.
        </p>
        <div className="mt-3 flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={downloadPgn}>
            <Download className="size-3.5" />
            Download PGN
          </Button>
          <Button type="button" size="sm" variant="destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="size-3.5" />
            Delete game
          </Button>
        </div>
        <DeleteDialog
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          busy={deleting}
          label={`${meta.white} versus ${meta.black}`}
          onConfirm={removeGame}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <section className="min-w-0">
        {/* Chess.com-style fit: both player strips and the board share one
            height budget, so the replay fits the viewport without scrolling. */}
        <div
          className="board-fit mx-auto w-full"
          style={{ "--board-reserve": "15.625rem" } as React.CSSProperties}
        >
          {whiteBottom ? whiteCard : blackCard}

          <div className="my-2">
            <ChessboardPanel allowMove={false} />
          </div>

          {whiteBottom ? blackCard : whiteCard}
        </div>
      </section>

      <aside className="scrollbar-thin flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(5rem-var(--focus-shift,0px))] lg:max-h-[calc(100dvh-10.25rem+var(--focus-shift,0px))] lg:self-start lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-muted-foreground">Moves</h2>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground/70">
              {viewPly} / {plies.length} ply
            </span>
            <Button type="button" size="sm" variant="outline" onClick={downloadPgn}>
              <Download className="size-3.5" />
              PGN
            </Button>
          </div>
        </div>
        <MoveList
          className="min-h-48 flex-1"
          emptyText={{
            title: "No moves in this game",
            hint: "The stored PGN contains no plies.",
          }}
        />
        <GameControls />
        <Button asChild className="w-full gap-2">
          <Link href={analysisGameHref(gameId)}>
            <Sparkles className="size-4" aria-hidden="true" />
            Analyse this game
          </Link>
        </Button>
        <p role="status" className="px-1 text-sm text-muted-foreground">
          {status.isGameOver
            ? status.reason
            : viewPly === plies.length
              ? "Reviewing the final position."
              : `Reviewing move ${Math.floor(viewPly / 2) + 1} — use the arrows to step through the game.`}
        </p>
      </aside>

      <DeleteDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        busy={deleting}
        label={`${meta.white} versus ${meta.black}`}
        onConfirm={removeGame}
      />
    </div>
  );
}

/** Side strip above/below the board showing a player and any material edge. */
function PlayerLine({
  name,
  color,
  advantage,
}: {
  name: string;
  color: "w" | "b";
  advantage?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-1">
      <span
        aria-hidden="true"
        className={`flex size-7 shrink-0 items-center justify-center rounded-md text-lg leading-none ${
          color === "w" ? "bg-[#e9edf0] text-[#1e2126]" : "bg-[#22262b] text-[#e9edf0]"
        }`}
      >
        {color === "w" ? "♔" : "♚"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium leading-tight">{name}</p>
        {/* Position and glyph already say the colour — keep it for screen
            readers without spending a line on it. */}
        <span className="sr-only">{color === "w" ? "White" : "Black"}</span>
      </div>
      {advantage ? (
        <span className="font-mono text-xs text-muted-foreground">{advantage}</span>
      ) : null}
    </div>
  );
}

function DeleteDialog({
  open,
  onOpenChange,
  busy,
  label,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  label: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Delete this game?</DialogTitle>
          <DialogDescription>
            {label} will be removed from your library permanently. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Keep game
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={busy}>
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
