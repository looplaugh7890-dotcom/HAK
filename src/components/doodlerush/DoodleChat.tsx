"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Bell,
  BellOff,
  CheckCircle2,
  Flag,
  MessageCircle,
  Send,
  ShieldAlert,
} from "lucide-react";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import { DoodleAvatarBadge } from "@/components/doodlerush/DoodleAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { emitWithAck } from "@/lib/doodlerush/client";
import type {
  DoodleAck,
  DoodleChatAck,
  DoodleGuessResult,
} from "@/lib/doodlerush/protocol";
import {
  DOODLE_MAX_CHAT_LENGTH,
  DOODLE_MAX_GUESS_LENGTH,
  type DoodleChatMessage,
  type DoodleRoomView,
} from "@/lib/doodlerush/types";
import { cn } from "@/lib/utils";

/**
 * Unified guessing + chat panel (D29).
 *
 * While a turn is being drawn, guessers type into this box and every entry is
 * submitted as a guess (`doodle:guess`): a correct guess becomes a safe
 * "guessed the word" notice with points, a wrong guess is echoed to the room
 * as a guess message. At every other moment the same box sends ordinary chat
 * (`doodle:chat`). Drawers, already-correct guessers, the server's rate
 * limits and the turn phases all decide what the box can do — the UI mirrors
 * those rules but never assumes it can bypass them.
 */

type ComposerMode = "guess" | "chat" | "locked-guessed" | "locked";

export interface DoodleChatProps {
  socket: Socket | null;
  room: DoodleRoomView;
  messages: DoodleChatMessage[];
  playerId: string | null;
  muted: boolean;
  onToggleMute: () => void;
  className?: string;
}

export function DoodleChat({
  socket,
  room,
  messages,
  playerId,
  muted,
  onToggleMute,
  className,
}: DoodleChatProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<DoodleChatMessage | null>(
    null,
  );
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const self = useMemo(
    () => room.players.find((player) => player.id === playerId) ?? null,
    [room.players, playerId],
  );
  const game = room.game;
  const drawingLive = room.status === "playing" && game?.phase === "drawing";
  const isDrawer = Boolean(self && game && game.drawerId === self.id);

  let mode: ComposerMode = "chat";
  if (drawingLive) {
    if (isDrawer) mode = "chat";
    else if (self?.guessedCorrectly) mode = "locked-guessed";
    else mode = "guess";
  } else if (!socket) {
    mode = "locked";
  }

  const placeholder =
    mode === "guess"
      ? "Type your guess and press Enter…"
      : mode === "locked-guessed"
        ? "You got it! Chat unlocks when this turn ends."
        : mode === "locked"
          ? "Connecting…"
          : game?.phase === "choosing"
            ? "Chat while the drawer picks a word…"
            : game?.phase === "turn-results"
              ? "Chat about the round…"
              : game?.phase === "finished"
                ? "Say good game…"
                : isDrawer
                  ? "Chat with the room — don't say the secret word!"
                  : "Write a message…";

  const inputDisabled = mode === "locked" || mode === "locked-guessed" || !socket;

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!socket || inputDisabled || sending) return;
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setError(null);
    try {
      if (mode === "guess") {
        const ack = await emitWithAck<DoodleAck<DoodleGuessResult>>(
          socket,
          "doodle:guess",
          { text },
        );
        if (!ack.ok) {
          setError(ack.error);
          return;
        }
        setDraft("");
        if (ack.correct) {
          toast.success(`Correct! +${ack.points} points`, {
            description: "Hang tight — the round wraps up when everyone guesses or time runs out.",
          });
        }
      } else {
        const ack = await emitWithAck<DoodleAck<DoodleChatAck>>(
          socket,
          "doodle:chat",
          { text },
        );
        if (!ack.ok) {
          setError(ack.error);
          return;
        }
        setDraft("");
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "The message did not send. Try again.",
      );
    } finally {
      setSending(false);
    }
  }

  function openReport(message: DoodleChatMessage) {
    setReportTarget(message);
    setReportReason("");
    setReportError(null);
  }

  async function handleReport() {
    if (!socket || !reportTarget || reportBusy) return;
    setReportBusy(true);
    setReportError(null);
    try {
      const ack = await emitWithAck<DoodleAck>(
        socket,
        "doodle:report",
        {
          messageId: reportTarget.id,
          reason: reportReason.trim() || undefined,
        },
      );
      if (!ack.ok) {
        setReportError(ack.error);
        return;
      }
      setReportTarget(null);
      toast.success("Report sent", {
        description: "The host and room log were notified. Thank you for flagging it.",
      });
    } catch (reportFailure) {
      setReportError(
        reportFailure instanceof Error
          ? reportFailure.message
          : "Could not send the report. Try again.",
      );
    } finally {
      setReportBusy(false);
    }
  }

  const maxLength = mode === "guess" ? DOODLE_MAX_GUESS_LENGTH : DOODLE_MAX_CHAT_LENGTH;

  return (
    <section
      className={cn("panel doodle-chat-panel flex min-h-0 flex-col rounded-2xl", className)}
      aria-label="Guessing and chat"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <MessageCircle className="size-4 text-primary" aria-hidden="true" />
            Guessing &amp; chat
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {mode === "guess"
              ? "Your entry is submitted as a guess"
              : mode === "locked-guessed"
                ? "Correctly guessed — chat is paused"
                : "Room chat"}
          </p>
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-pressed={muted}
          aria-label={muted ? "Unmute notifications" : "Mute notifications"}
          title={muted ? "Notifications muted — click to unmute" : "Mute turn notifications"}
          onClick={onToggleMute}
          className={cn(muted && "text-warning")}
        >
          {muted ? (
            <BellOff className="size-4" aria-hidden="true" />
          ) : (
            <Bell className="size-4" aria-hidden="true" />
          )}
        </Button>
      </header>

      <div
        ref={listRef}
        className="doodle-chat-list min-h-0 flex-1 overflow-y-auto px-3 py-3"
        role="log"
        aria-live="polite"
        aria-label="Chat messages"
      >
        {messages.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs leading-relaxed text-dim">
            No messages yet. The room log — joins, guesses, correct answers and
            chat — appears here.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {messages.map((message) => {
              const own = Boolean(playerId && message.playerId === playerId);
              if (
                message.kind === "system" ||
                message.kind === "join" ||
                message.kind === "leave"
              ) {
                return (
                  <li key={message.id} className="doodle-chat-system">
                    <span>{message.text}</span>
                  </li>
                );
              }
              if (message.kind === "correct") {
                return (
                  <li key={message.id} className="doodle-chat-correct">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold leading-snug">
                        {message.text}
                      </p>
                      {typeof message.points === "number" ? (
                        <span className="mt-0.5 inline-block font-mono text-[11px] font-semibold opacity-90">
                          +{message.points} points
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              }
              const canReport =
                !own && (message.kind === "chat" || message.kind === "guess");
              return (
                <li
                  key={message.id}
                  className={cn(
                    "doodle-chat-row group",
                    own && "is-own",
                    message.kind === "guess" && "is-guess",
                  )}
                >
                  {message.avatar ? (
                    <DoodleAvatarBadge avatar={message.avatar} size="xs" />
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-foreground">
                        {own ? "You" : (message.name ?? "Player")}
                      </span>
                      {message.kind === "guess" ? (
                        <span className="doodle-chat-tag">guess</span>
                      ) : null}
                    </div>
                    <p className="break-words text-sm leading-snug text-foreground/90">
                      {message.text}
                    </p>
                  </div>
                  {canReport ? (
                    <button
                      type="button"
                      className="doodle-chat-report"
                      title="Report this message"
                      aria-label={`Report message from ${message.name ?? "player"}`}
                      onClick={() => openReport(message)}
                    >
                      <Flag className="size-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <form
        className="border-t border-border/70 p-3"
        onSubmit={handleSubmit}
      >
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              if (error) setError(null);
            }}
            maxLength={maxLength}
            placeholder={placeholder}
            disabled={inputDisabled}
            aria-label={
              mode === "guess" ? "Type your guess" : "Write a chat message"
            }
            aria-invalid={error ? true : undefined}
            autoComplete="off"
            className="h-10 flex-1 text-sm"
          />
          <Button
            type="submit"
            size="icon"
            disabled={inputDisabled || sending || draft.trim().length === 0}
            aria-label={mode === "guess" ? "Send guess" : "Send message"}
            title={mode === "guess" ? "Send guess (Enter)" : "Send message (Enter)"}
          >
            <Send className="size-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="mt-1.5 flex items-start justify-between gap-2">
          <p
            role={error ? "alert" : undefined}
            className="min-h-4 text-[11px] leading-snug text-destructive"
          >
            {error ?? ""}
          </p>
          {mode === "guess" ? (
            <span className="shrink-0 text-[10.5px] text-dim">
              Exact word or alias counts
            </span>
          ) : null}
        </div>
      </form>

      <Dialog
        open={reportTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReportTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
              Report this message?
            </DialogTitle>
            <DialogDescription>
              Reporting is sent to the room log for the host to review. The
              player is not told who reported the message. You can add an
              optional note below.
            </DialogDescription>
          </DialogHeader>
          {reportTarget ? (
            <blockquote className="rounded-xl border border-border/70 bg-surface/50 px-3 py-2 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">
                {reportTarget.name ?? "Player"}:
              </span>{" "}
              <span className="break-words">{reportTarget.text}</span>
            </blockquote>
          ) : null}
          <Input
            value={reportReason}
            onChange={(event) => {
              setReportReason(event.target.value);
              if (reportError) setReportError(null);
            }}
            maxLength={120}
            placeholder="Optional note (e.g. offensive language)"
            aria-label="Report reason"
            disabled={reportBusy}
          />
          {reportError ? (
            <p role="alert" className="text-xs text-destructive">
              {reportError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reportBusy}
              onClick={() => setReportTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={reportBusy}
              onClick={() => void handleReport()}
            >
              {reportBusy ? "Sending…" : "Send report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
