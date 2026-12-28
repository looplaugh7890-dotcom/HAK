"use client";

import { useCallback, useState } from "react";
import {
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  FlipVertical2,
  RotateCcw,
  Copy,
  Volume2,
  VolumeX,
  Plus,
  Flag,
  Bot as BotIcon,
  Play,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { Chess } from "chess.js";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useSettings } from "@/stores/settings-store";
import { useGame } from "@/stores/game-store";
import { BOT_LEVELS, type BotLevel } from "@/lib/engine/bot-levels";

export type BotEngineStatus = "loading" | "ready" | "error";

export interface BotPanelProps {
  vsBot: boolean;
  level: BotLevel;
  playerColor: "w" | "b";
  engineStatus: BotEngineStatus;
  engineError: string | null;
  thinking: boolean;
  hintActive: boolean;
  hintLoading: boolean;
  hintSan?: string | null;
  onStart: (level: BotLevel, playerColor: "w" | "b") => void;
  onStop: () => void;
  onRetry: () => void;
}

export interface GameControlsProps {
  /** Shown as the primary action; defaults to "New game". */
  onNewGame?: () => void;
  /** Take back is only meaningful while actively playing. */
  showTakeBack?: boolean;
  /** Overrides when Take back is disabled; defaults to viewPly === 0. */
  takeBackDisabled?: boolean;
  /** Custom take-back handler (bot games undo the player's move + reply). */
  onTakeBack?: () => void;
  /** When provided, shows a Resign action (local games only). */
  onResign?: () => void;
  /** Called before any history navigation, so analysis can drop a variation. */
  onNavigate?: () => void;
  /** Custom PGN copy (Play page includes real headers and the result). */
  onCopyPgn?: () => void | Promise<void>;
  /** Bot opponent picker / status; only rendered on the Play page. */
  bot?: BotPanelProps;
  className?: string;
}

function NavButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className="h-9 w-9"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

const SELECT_CLASS =
  "h-8 w-full rounded-md border border-input bg-surface px-2 text-xs text-foreground outline-none focus-visible:border-primary disabled:pointer-events-none disabled:opacity-50";

export function GameControls({
  onNewGame,
  showTakeBack = false,
  takeBackDisabled,
  onTakeBack,
  onResign,
  onNavigate,
  onCopyPgn,
  bot,
  className,
}: GameControlsProps) {
  const plies = useGame((s) => s.plies);
  const viewPly = useGame((s) => s.viewPly);
  const goTo = useGame((s) => s.goTo);
  const step = useGame((s) => s.step);
  const takeBack = useGame((s) => s.takeBack);

  const orientation = useSettings((s) => s.boardOrientation);
  const toggleOrientation = useSettings((s) => s.toggleOrientation);
  const moveSounds = useSettings((s) => s.moveSounds);
  const setMoveSounds = useSettings((s) => s.setMoveSounds);

  const [copied, setCopied] = useState(false);
  const [startLevelKey, setStartLevelKey] = useState(bot?.level.key ?? BOT_LEVELS[2].key);
  const [startColor, setStartColor] = useState<"w" | "b">(bot?.playerColor ?? "w");

  const selectedLevel =
    BOT_LEVELS.find((level) => level.key === startLevelKey) ?? BOT_LEVELS[2];

  const atStart = viewPly === 0;
  const atEnd = viewPly === plies.length;
  const navigate = useCallback(
    (action: () => void) => {
      onNavigate?.();
      action();
    },
    [onNavigate],
  );

  const copyPgn = useCallback(async () => {
    try {
      if (onCopyPgn) {
        await onCopyPgn();
      } else {
        const chess = new Chess();
        for (const ply of plies) chess.move(ply.san);
        await navigator.clipboard.writeText(chess.pgn());
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }, [onCopyPgn, plies]);

  const isTakeBackDisabled = takeBackDisabled ?? (viewPly === 0);

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {onNewGame ? (
        <Button type="button" onClick={onNewGame} size="sm" className="gap-1.5">
          <Plus className="size-3.5" />
          New game
        </Button>
      ) : null}

      {showTakeBack ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (onTakeBack) {
                  onNavigate?.();
                  onTakeBack();
                } else {
                  navigate(takeBack);
                }
              }}
              disabled={isTakeBackDisabled}
              className="gap-1.5"
            >
              <RotateCcw className="size-3.5" />
              Take back
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {bot?.vsBot
              ? "Take back your last move and the bot's reply"
              : "Remove the last move"}
          </TooltipContent>
        </Tooltip>
      ) : null}

      {onResign ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onResign}
              disabled={viewPly === 0 || viewPly !== plies.length}
              className="gap-1.5"
            >
              <Flag className="size-3.5" />
              Resign
            </Button>
          </TooltipTrigger>
          <TooltipContent>Resign the current local game</TooltipContent>
        </Tooltip>
      ) : null}

      {/* ---------------------------- bot opponent ---------------------------- */}
      {bot ? (
        bot.vsBot ? (
          <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-surface-sunken p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <BotIcon className="size-3.5 text-primary" aria-hidden="true" />
                {bot.level.label} bot
                <span className="font-mono text-[10px] font-normal text-muted-foreground">
                  ~{bot.level.elo}
                </span>
              </span>
              <span className="text-[11px] text-muted-foreground">
                You play {bot.playerColor === "w" ? "White" : "Black"}
              </span>
            </div>

            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1.5 text-[11px]"
            >
              {bot.engineStatus === "loading" ? (
                <>
                  <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                  <span className="text-muted-foreground">Loading Stockfish…</span>
                </>
              ) : bot.engineStatus === "error" ? (
                <>
                  <TriangleAlert className="size-3 shrink-0 text-destructive" aria-hidden="true" />
                  <span className="text-destructive">Engine failed to load</span>
                </>
              ) : bot.hintLoading ? (
                <>
                  <Loader2 className="size-3 shrink-0 animate-spin text-warning" aria-hidden="true" />
                  <span className="text-warning">Finding a hint…</span>
                </>
              ) : bot.thinking ? (
                <>
                  <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                  <span className="text-muted-foreground">Stockfish is thinking…</span>
                </>
              ) : bot.hintActive && bot.hintSan ? (
                <span className="text-warning">
                  Hint: <span className="font-mono font-semibold">{bot.hintSan}</span>
                </span>
              ) : (
                <span className="text-muted-foreground">Your move — good luck!</span>
              )}
            </div>

            {bot.engineStatus === "error" ? (
              <div className="flex flex-col gap-1.5">
                {bot.engineError ? (
                  <p className="text-[11px] leading-snug text-destructive">{bot.engineError}</p>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={bot.onRetry}
                  className="gap-1.5"
                >
                  <RotateCcw className="size-3.5" />
                  Retry engine
                </Button>
              </div>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={bot.onStop}
              className="gap-1.5"
            >
              <Flag className="size-3.5" />
              Stop bot
            </Button>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Stopping keeps this position and lets you play both sides locally.
            </p>
          </div>
        ) : (
          <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-surface-sunken p-2.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <BotIcon className="size-3.5 text-primary" aria-hidden="true" />
              Play a Stockfish bot
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                Strength
                <select
                  aria-label="Bot level"
                  value={startLevelKey}
                  onChange={(event) => setStartLevelKey(event.target.value)}
                  className={SELECT_CLASS}
                >
                  {BOT_LEVELS.map((level) => (
                    <option key={level.key} value={level.key}>
                      {level.label} (~{level.elo})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                You play
                <select
                  aria-label="Your colour"
                  value={startColor}
                  onChange={(event) => setStartColor(event.target.value as "w" | "b")}
                  className={SELECT_CLASS}
                >
                  <option value="w">White</option>
                  <option value="b">Black</option>
                </select>
              </label>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              {selectedLevel.hint}
            </p>
            <Button
              type="button"
              size="sm"
              onClick={() => bot.onStart(selectedLevel, startColor)}
              className="w-full gap-1.5"
            >
              <Play className="size-3.5" />
              Play vs bot
            </Button>
          </div>
        )
      ) : null}

      <div className="flex items-center gap-1 rounded-md border border-border bg-surface p-1">
        <NavButton label="First position" onClick={() => navigate(() => goTo(0))} disabled={atStart}>
          <ChevronsLeft className="size-4" />
        </NavButton>
        <NavButton label="Previous move" onClick={() => navigate(() => step(-1))} disabled={atStart}>
          <ChevronLeft className="size-4" />
        </NavButton>
        <NavButton label="Next move" onClick={() => navigate(() => step(1))} disabled={atEnd}>
          <ChevronRight className="size-4" />
        </NavButton>
        <NavButton
          label="Latest position"
          onClick={() => navigate(() => goTo(plies.length))}
          disabled={atEnd}
        >
          <ChevronsRight className="size-4" />
        </NavButton>
      </div>

      <NavButton
        label={orientation === "white" ? "Flip to Black's view" : "Flip to White's view"}
        onClick={toggleOrientation}
      >
        <FlipVertical2 className="size-4" />
      </NavButton>

      <NavButton
        label={moveSounds ? "Mute move sounds" : "Enable move sounds"}
        onClick={() => setMoveSounds(!moveSounds)}
      >
        {moveSounds ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
      </NavButton>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={copyPgn}
            aria-label="Copy game as PGN"
            className="h-9 w-9"
            disabled={plies.length === 0}
          >
            <Copy className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied!" : "Copy PGN"}</TooltipContent>
      </Tooltip>
    </div>
  );
}
