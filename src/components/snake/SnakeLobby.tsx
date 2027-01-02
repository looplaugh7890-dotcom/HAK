"use client";

import {
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Bot,
  Dices,
  Loader2,
  MessageCircle,
  Plus,
  Shield,
  Spline,
  UserRound,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { NoticeCard } from "@/components/layout/States";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  clearSnakeToken,
  connectSocket,
  createSnakeSocket,
  emitWithAck,
  readLastSnakeRoom,
  readSnakeToken,
  snakeSocketUrl,
  storeLastSnakeRoom,
  storeSnakeName,
  storeSnakeToken,
} from "@/lib/snake/client";
import {
  SNAKE_ROOM_CODE_LENGTH,
  type SnakeAck,
  type SnakeJoinAck,
} from "@/lib/snake/protocol";
import {
  SNAKE_SEAT_COLORS,
  SNAKE_SEAT_COUNTS,
  type SnakeSeatCount,
} from "@/lib/snake/types";
import { useSnakeName } from "@/stores/snake-store";
import { cn } from "@/lib/utils";

/**
 * Snakes & Ladders multiplayer lobby: choose a display name, create a private
 * room for 2-4 players or join one by its 5-character code.
 *
 * Creating or joining happens on a short-lived socket here; the room page
 * opens its own connection and reclaims the seat with the token saved in
 * sessionStorage. Rooms need no account and no database - they live in the
 * game server's memory.
 */

const CODE_PATTERN = new RegExp(`^[A-HJ-NP-Z2-9]{${SNAKE_ROOM_CODE_LENGTH}}$`);
const subscribeNever = () => () => {};

function validateName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Enter a display name first.";
  if (name.length > 20) return "Display names are limited to 20 characters.";
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return "That display name contains unsupported characters.";
  }
  return null;
}

function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, SNAKE_ROOM_CODE_LENGTH);
}

const FEATURES = [
  {
    icon: Shield,
    title: "Private by code",
    text: "Share the 5-character code or invite link. Open seats fill first; later visitors watch as spectators.",
  },
  {
    icon: Bot,
    title: "Bots fill the gaps",
    text: "The host can add or remove bots in empty seats while the room is waiting. Bots simply roll on their turn.",
  },
  {
    icon: MessageCircle,
    title: "Text chat",
    text: "Live table chat for players and spectators - the last 50 messages stay while the room exists.",
  },
  {
    icon: AudioLines,
    title: "Voice chat",
    text: "Peer-to-peer WebRTC audio after you allow microphone access. Audio is never recorded or stored.",
  },
] as const;

export function SnakeLobby() {
  const router = useRouter();
  const storedName = useSnakeName();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const nameValue = nameDraft ?? storedName;

  const [tableSize, setTableSize] = useState<SnakeSeatCount>(2);
  const [codeDraft, setCodeDraft] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const lastRoom = useSyncExternalStore(
    subscribeNever,
    readLastSnakeRoom,
    () => null,
  );

  const socketUrlConfigured = snakeSocketUrl() !== null;

  async function handleCreate() {
    if (busy) return;
    setCreateError(null);
    const nameError = validateName(nameValue);
    if (nameError) {
      setCreateError(nameError);
      return;
    }
    if (!socketUrlConfigured) {
      setCreateError(
        "Live rooms are not configured on this deployment (NEXT_PUBLIC_SOCKET_URL is missing).",
      );
      return;
    }
    const name = nameValue.trim();
    setBusy("create");
    let socket: ReturnType<typeof createSnakeSocket> | null = null;
    try {
      socket = createSnakeSocket();
      await connectSocket(socket);
      const ack = await emitWithAck<SnakeAck<SnakeJoinAck>>(socket, "snake:create", {
        name,
        maxPlayers: tableSize,
      });
      if (!ack.ok) {
        setCreateError(ack.error);
        return;
      }
      storeSnakeName(name);
      if (ack.you.token) storeSnakeToken(ack.room.code, ack.you.token);
      storeLastSnakeRoom(ack.room.code);
      socket.disconnect();
      router.push(`/snake-and-ladders/room/${ack.room.code}`);
    } catch (error) {
      setCreateError(
        error instanceof Error
          ? error.message
          : "Could not create the room. Try again.",
      );
    } finally {
      if (socket) socket.disconnect();
      setBusy(null);
    }
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setJoinError(null);
    const nameError = validateName(nameValue);
    if (nameError) {
      setJoinError(nameError);
      return;
    }
    const code = normalizeCode(codeDraft);
    if (!CODE_PATTERN.test(code)) {
      setJoinError(
        `Enter the ${SNAKE_ROOM_CODE_LENGTH}-character room code (letters and digits, no 0, O, 1 or I).`,
      );
      return;
    }
    if (!socketUrlConfigured) {
      setJoinError(
        "Live rooms are not configured on this deployment (NEXT_PUBLIC_SOCKET_URL is missing).",
      );
      return;
    }
    const name = nameValue.trim();
    setBusy("join");
    let socket: ReturnType<typeof createSnakeSocket> | null = null;
    try {
      socket = createSnakeSocket();
      await connectSocket(socket);
      const token = readSnakeToken(code);
      const ack = await emitWithAck<SnakeAck<SnakeJoinAck>>(socket, "snake:join", {
        code,
        name,
        token,
      });
      if (!ack.ok) {
        setJoinError(ack.error);
        return;
      }
      storeSnakeName(name);
      if (ack.you.token) {
        storeSnakeToken(code, ack.you.token);
      } else {
        // Joined as a spectator (or a stale token no longer matches): do not
        // keep a token that could confuse the room page's reclaim attempt.
        clearSnakeToken(code);
      }
      storeLastSnakeRoom(code);
      socket.disconnect();
      router.push(`/snake-and-ladders/room/${code}`);
    } catch (error) {
      setJoinError(
        error instanceof Error
          ? error.message
          : "Could not join the room. Try again.",
      );
    } finally {
      if (socket) socket.disconnect();
      setBusy(null);
    }
  }

  const offline = busy !== null || !socketUrlConfigured;

  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="Snakes & Ladders multiplayer"
        description="Private rooms for 2-4 players with bots, text chat and voice. No account needed."
        badge={
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
          >
            <Dices className="size-3" aria-hidden="true" />
            Live rooms
          </Badge>
        }
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/snake-and-ladders/rules">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Rules
            </Link>
          </Button>
        }
        className="mb-5"
      />

      {!socketUrlConfigured ? (
        <NoticeCard
          tone="warning"
          title="Live rooms are not configured"
          className="mb-5"
        >
          Set <span className="font-mono">NEXT_PUBLIC_SOCKET_URL</span> to the
          game server (for example{" "}
          <span className="font-mono">http://localhost:3001</span>) and start{" "}
          <span className="font-mono">npm run socket</span> to enable
          multiplayer. Local tables work without it -{" "}
          <Link href="/snake-and-ladders/play" className="font-medium underline">
            play on this device
          </Link>
          .
        </NoticeCard>
      ) : null}

      {lastRoom ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/[0.06] px-3.5 py-2.5 text-sm">
          <span className="text-muted-foreground">
            Last room on this browser:{" "}
            <span className="font-mono font-semibold tracking-[0.2em] text-foreground">
              {lastRoom}
            </span>
          </span>
          <Button asChild size="sm" variant="outline" className="gap-1.5">
            <Link href={`/snake-and-ladders/room/${lastRoom}`}>
              Return to room
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : null}

      {/* Display name */}
      <section className="panel mb-4 rounded-2xl p-5" aria-label="Display name">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-48 flex-1">
            <Label
              htmlFor="snake-lobby-name"
              className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-foreground"
            >
              <UserRound className="size-4 text-primary" aria-hidden="true" />
              Your display name
            </Label>
            <Input
              id="snake-lobby-name"
              value={nameValue}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (createError) setCreateError(null);
                if (joinError) setJoinError(null);
              }}
              maxLength={20}
              placeholder="e.g. Ravi"
              autoComplete="nickname"
              className="mt-2 h-10 max-w-sm text-sm"
            />
          </div>
          <p className="max-w-sm pb-1 text-[11px] leading-relaxed text-dim">
            Shown to everyone at the table. No account is needed - the name is
            remembered on this device for next time.
          </p>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
        {/* Create */}
        <section
          className="panel flex flex-col rounded-2xl p-5"
          aria-label="Create a room"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
              <Dices className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">
                Create a room
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                You take the first seat and host. Add bots or wait for friends,
                then start when at least two seats are filled.
              </p>
            </div>
          </div>

          <p className="mt-5 text-xs font-medium text-muted-foreground">
            Table size
          </p>
          <div
            role="group"
            aria-label="Table size"
            className="mt-1.5 grid grid-cols-3 gap-2"
          >
            {SNAKE_SEAT_COUNTS.map((count) => {
              const selected = tableSize === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTableSize(count)}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                    selected
                      ? "border-primary/50 bg-primary/[0.08] text-foreground shadow-[0_1px_0_0_rgb(255_255_255/0.05)_inset]"
                      : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50",
                  )}
                >
                  <span className="text-sm font-semibold">{count} players</span>
                  <span className="flex items-center gap-1">
                    {SNAKE_SEAT_COLORS[count].map((color) => (
                      <span
                        key={color}
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        data-snake-color={color}
                        style={{ backgroundColor: "var(--snake-fill)" }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-auto pt-4">
            <p
              role="alert"
              className="mb-2 min-h-4 text-xs text-destructive"
            >
              {createError ?? ""}
            </p>
            <Button
              type="button"
              className="w-full gap-2"
              size="lg"
              disabled={offline}
              onClick={() => void handleCreate()}
            >
              {busy === "create" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-4" aria-hidden="true" />
              )}
              {busy === "create" ? "Creating room..." : "Create room"}
            </Button>
          </div>
        </section>

        {/* Join */}
        <form
          className="panel flex flex-col rounded-2xl p-5"
          aria-label="Join a room"
          onSubmit={handleJoin}
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
              <UserRound className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">
                Join with a code
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Have a code? Take the next free seat while the room is waiting,
                or watch as a spectator if the table is full or already
                playing.
              </p>
            </div>
          </div>

          <Label
            htmlFor="snake-join-code"
            className="mt-5 text-xs font-medium text-muted-foreground"
          >
            Room code
          </Label>
          <Input
            id="snake-join-code"
            value={codeDraft}
            onChange={(event) => {
              setCodeDraft(normalizeCode(event.target.value));
              if (joinError) setJoinError(null);
            }}
            maxLength={SNAKE_ROOM_CODE_LENGTH}
            placeholder="ABCDE"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={joinError ? true : undefined}
            className="mt-1.5 h-11 font-mono text-lg font-semibold uppercase tracking-[0.35em] placeholder:text-dim/70 placeholder:tracking-[0.35em]"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-dim">
            Five characters from the room toolbar. Codes never contain 0, O, 1
            or I.
          </p>

          <div className="mt-auto pt-4">
            <p
              role="alert"
              className="mb-2 min-h-4 text-xs text-destructive"
            >
              {joinError ?? ""}
            </p>
            <Button
              type="submit"
              variant="outline"
              className="w-full gap-2"
              size="lg"
              disabled={offline || codeDraft.length === 0}
            >
              {busy === "join" ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowRight className="size-4" aria-hidden="true" />
              )}
              {busy === "join" ? "Joining room..." : "Join room"}
            </Button>
          </div>
        </form>
      </div>

      <section
        aria-label="How live rooms work"
        className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        {FEATURES.map((feature) => {
          const Icon = feature.icon;
          return (
            <div key={feature.title} className="panel rounded-xl p-4">
              <span className="grid size-8 place-items-center rounded-lg border border-border bg-secondary/60 text-primary">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <h3 className="mt-2.5 text-sm font-semibold tracking-tight">
                {feature.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {feature.text}
              </p>
            </div>
          );
        })}
      </section>

      <p className="mt-4 flex items-start gap-1.5 px-1 text-[11px] leading-relaxed text-dim">
        <Spline className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>
          Rooms live in the game server&apos;s memory - a room is removed a few
          minutes after the last player leaves, and no chat or game history is
          saved to a database. For a game with no network at all, use the{" "}
          <Link
            href="/snake-and-ladders/play"
            className="font-medium text-foreground underline"
          >
            local table
          </Link>
          .
        </span>
      </p>
    </PageContainer>
  );
}
