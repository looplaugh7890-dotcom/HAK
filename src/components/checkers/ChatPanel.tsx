"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckersAvatar } from "@/components/checkers/CheckersPlayers";
import {
  CHECKERS_CHAT_HISTORY_LIMIT,
  type CheckersChatMessage,
} from "@/lib/checkers/protocol";
import { CHAT_MAX_LENGTH } from "@/lib/multiplayer/protocol";
import type { CheckersColor } from "@/lib/checkers/types";
import { cn } from "@/lib/utils";

/**
 * Table chat for Checkers rooms (D27).
 *
 * Presentation + input handling only: the room client supplies the messages
 * (from the server's ring buffer) and an async `onSend` that resolves to the
 * server acknowledgement. Failed sends keep the draft so nothing typed is
 * lost. The 280-character budget matches the server's shared chat schema.
 */

export type ChatSendResult = { ok: true } | { ok: false; error: string };

export interface ChatPanelProps {
  messages: CheckersChatMessage[];
  onSend: (text: string) => Promise<ChatSendResult>;
  /** Disables the composer (e.g. while reconnecting). */
  disabled?: boolean;
  /** Error pushed from outside (e.g. a `checkers:chat-error` broadcast). */
  error?: string | null;
  /** Aligns the viewer's own messages and tints their avatar. */
  selfColor?: CheckersColor | null;
  title?: string;
  placeholder?: string;
  emptyLabel?: string;
  className?: string;
}

function formatTime(at: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    }).format(at);
  } catch {
    return "";
  }
}

export function ChatPanel({
  messages,
  onSend,
  disabled = false,
  error = null,
  selfColor = null,
  title = "Table chat",
  placeholder = "Write a message…",
  emptyLabel = "No messages yet. Say hello!",
  className,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const trimmed = text.trim();
  const canSend = !disabled && !sending && trimmed.length > 0;
  const nearLimit = CHAT_MAX_LENGTH - text.length < 20;
  const shownError = localError ?? error;

  // Keep the newest message in view when one arrives (never scroll on typing).
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    setSending(true);
    setLocalError(null);
    try {
      const result = await onSend(trimmed);
      if (result.ok) setText("");
      else setLocalError(result.error);
    } catch (sendError) {
      setLocalError(
        sendError instanceof Error ? sendError.message : "Message not sent.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section
      className={cn(
        "panel flex min-h-0 flex-col overflow-hidden rounded-xl",
        className,
      )}
      aria-label={title}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
          <MessageCircle className="size-4 text-primary" aria-hidden="true" />
          {title}
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-dim">
          {messages.length}/{CHECKERS_CHAT_HISTORY_LIMIT}
        </span>
      </div>

      <div
        ref={listRef}
        className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-3"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Chat messages"
      >
        {messages.length === 0 ? (
          <p className="m-auto py-6 text-center text-xs text-muted-foreground">
            {emptyLabel}
          </p>
        ) : (
          messages.map((message) => {
            const mine =
              selfColor !== null && message.from.color === selfColor;
            return (
              <div
                key={message.id}
                className={cn(
                  "flex items-start gap-2",
                  mine && "flex-row-reverse",
                )}
              >
                <CheckersAvatar
                  color={message.from.color}
                  name={message.from.name}
                  size="sm"
                  className="mt-0.5"
                />
                <div
                  className={cn(
                    "min-w-0 max-w-[85%]",
                    mine && "text-right",
                  )}
                >
                  <div
                    className={cn(
                      "flex items-baseline gap-1.5 text-[11px] text-muted-foreground",
                      mine && "flex-row-reverse",
                    )}
                  >
                    <span className="truncate font-medium text-foreground/90">
                      {message.from.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-dim">
                      {formatTime(message.at)}
                    </span>
                  </div>
                  <p className="mt-0.5 inline-block whitespace-pre-wrap break-words rounded-xl border border-border/70 bg-surface/60 px-2.5 py-1.5 text-left text-[13px] leading-snug text-foreground">
                    {message.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-border px-3 py-2.5"
      >
        <div className="flex items-center gap-2">
          <Input
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (localError) setLocalError(null);
            }}
            maxLength={CHAT_MAX_LENGTH}
            placeholder={disabled ? "Reconnecting…" : placeholder}
            aria-label="Chat message"
            autoComplete="off"
            disabled={disabled}
            className="h-9"
          />
          <Button
            type="submit"
            size="sm"
            className="h-9 shrink-0 gap-1.5 px-3"
            disabled={!canSend}
            aria-label="Send message"
          >
            <Send className="size-3.5" aria-hidden="true" />
            Send
          </Button>
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
          <p role="alert" className="min-w-0 truncate text-destructive">
            {shownError ?? ""}
          </p>
          <span
            className={cn(
              "shrink-0 font-mono tabular-nums",
              nearLimit ? "text-destructive" : "text-dim",
            )}
            aria-label={`${text.length} of ${CHAT_MAX_LENGTH} characters used`}
          >
            {text.length}/{CHAT_MAX_LENGTH}
          </span>
        </div>
      </form>
    </section>
  );
}
