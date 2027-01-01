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
  BookOpen,
  Brush,
  CheckCircle2,
  Link2,
  Loader2,
  Lock,
  Paintbrush,
  Plus,
  Shield,
  Sparkles,
  Trophy,
  UserRound,
  Users,
  Zap,
} from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { NoticeCard } from "@/components/layout/States";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DoodleAvatarBadge, DoodleAvatarPicker } from "@/components/doodlerush/DoodleAvatar";
import { DoodleSettingsPanel } from "@/components/doodlerush/DoodleSettings";
import {
  clearLastDoodleRoom,
  connectSocket,
  createDoodleSocket,
  doodleSocketUrl,
  emitWithAck,
  parseDoodleInviteInput,
  readDoodleInvite,
  readDoodleToken,
  readLastDoodleRoom,
  storeDoodleAvatar,
  storeDoodleInvite,
  storeDoodleName,
  storeDoodleToken,
  storeLastDoodleRoom,
} from "@/lib/doodlerush/client";
import type {
  DoodleAck,
  DoodleJoinAck,
} from "@/lib/doodlerush/protocol";
import {
  DOODLE_DEFAULT_SETTINGS,
  DOODLE_INVITE_TOKEN_PATTERN,
  DOODLE_MAX_NAME_LENGTH,
  DOODLE_ROOM_CODE_PATTERN,
  DOODLE_MAX_ROOM_NAME_LENGTH,
  DOODLE_MIN_PLAYERS,
  DOODLE_ROOM_ID_LENGTH,
  type DoodleAvatar,
  type DoodlePreview,
  type DoodleSettings,
} from "@/lib/doodlerush/types";
import { useDoodleAvatar, useDoodleName } from "@/stores/doodlerush-store";

/**
 * DoodleRush landing (D29): set your name and avatar, create a private room
 * with full settings, or open a room from an invitation link.
 *
 * DoodleRush is multiplayer-only — there are no bots and no local mode. A
 * brand-new seat needs the invitation link (the token in it is the key); a
 * room code alone reopens a seat this browser already holds.
 */

const subscribeNever = () => () => {};

function validateName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Enter a display name first.";
  if (name.length > DOODLE_MAX_NAME_LENGTH) {
    return `Display names are limited to ${DOODLE_MAX_NAME_LENGTH} characters.`;
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return "That display name contains unsupported characters.";
  }
  return null;
}

const FEATURES = [
  {
    icon: Users,
    title: "2–10 real players",
    text: "Every seat is a person in the room — no bots, no AI opponents and no single-player mode.",
  },
  {
    icon: Paintbrush,
    title: "Synchronised canvas",
    text: "Brush, eraser, fill, undo, redo and clear stream as strokes over Socket.IO. Late joiners get the full drawing, not a bitmap.",
  },
  {
    icon: Trophy,
    title: "Server-scored turns",
    text: "Faster guesses earn more (50–1,000 points) and the drawer earns 100 per correct guesser. Scores, words and timers live on the server.",
  },
  {
    icon: Shield,
    title: "Private invite link",
    text: "Rooms are invite-only. The host shares one link with a secure token; every room also remembers your seat when you refresh.",
  },
] as const;

export function DoodleLobby() {
  const router = useRouter();
  const storedName = useDoodleName();
  const storedAvatar = useDoodleAvatar();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const nameValue = nameDraft ?? storedName;

  const [avatarDraft, setAvatarDraft] = useState<DoodleAvatar | null>(null);
  const avatar: DoodleAvatar = avatarDraft ?? storedAvatar ?? "splash";

  const [roomNameDraft, setRoomNameDraft] = useState("");
  const [settings, setSettings] = useState<DoodleSettings>(() => ({
    ...DOODLE_DEFAULT_SETTINGS,
    customWords: [],
  }));

  const [joinDraft, setJoinDraft] = useState("");
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [lastRoomDismissed, setLastRoomDismissed] = useState(false);
  const storedLastRoom = useSyncExternalStore(
    subscribeNever,
    readLastDoodleRoom,
    () => null,
  );
  const lastRoom = lastRoomDismissed ? null : storedLastRoom;
  const socketUrlConfigured = doodleSocketUrl() !== null;

  function clearErrors() {
    if (createError) setCreateError(null);
    if (joinError) setJoinError(null);
  }

  async function handleCreate() {
    if (busy) return;
    setCreateError(null);
    setJoinError(null);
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
    const roomName =
      roomNameDraft.trim().slice(0, DOODLE_MAX_ROOM_NAME_LENGTH) ||
      `${name}'s drawing room`;
    setBusy("create");
    let socket: ReturnType<typeof createDoodleSocket> | null = null;
    try {
      socket = createDoodleSocket();
      await connectSocket(socket);
      const ack = await emitWithAck<DoodleAck<DoodleJoinAck>>(
        socket,
        "doodle:create",
        {
          name,
          avatar,
          roomName,
          settings: {
            rounds: settings.rounds,
            drawSeconds: settings.drawSeconds,
            wordChoices: settings.wordChoices,
            hints: settings.hints,
            difficulty: settings.difficulty,
            category: settings.category,
            customWords: settings.customWords,
          },
        },
      );
      if (!ack.ok) {
        setCreateError(ack.error);
        return;
      }
      const code = ack.room.code;
      storeDoodleName(name);
      storeDoodleAvatar(avatar);
      storeDoodleToken(code, ack.you.token);
      if (ack.you.inviteToken) storeDoodleInvite(code, ack.you.inviteToken);
      storeLastDoodleRoom(code);
      socket.disconnect();
      router.push(`/games/doodlerush/room/${code}`);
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
    setCreateError(null);
    const nameError = validateName(nameValue);
    if (nameError) {
      setJoinError(nameError);
      return;
    }
    const parsed = parseDoodleInviteInput(joinDraft);
    if (!DOODLE_ROOM_CODE_PATTERN.test(parsed.code)) {
      setJoinError(
        `Paste the full invitation link or a ${DOODLE_ROOM_ID_LENGTH}-character room code (no 0, O, 1 or I).`,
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
    const code = parsed.code;

    // An invitation token from the pasted link always wins. It is stored only
    // after the server accepts the join, so a typo never lingers in storage.
    if (parsed.inviteToken) {
      storeDoodleName(name);
      storeDoodleAvatar(avatar);
      router.push(
        `/games/doodlerush/room/${code}?invite=${encodeURIComponent(parsed.inviteToken)}`,
      );
      return;
    }

    // A code alone can reopen a seat (or invite) this browser already holds.
    const localInvite = readDoodleInvite(code);
    if (DOODLE_INVITE_TOKEN_PATTERN.test(localInvite ?? "")) {
      storeDoodleName(name);
      storeDoodleAvatar(avatar);
      router.push(
        `/games/doodlerush/room/${code}?invite=${encodeURIComponent(localInvite ?? "")}`,
      );
      return;
    }
    if (readDoodleToken(code)) {
      storeDoodleName(name);
      storeDoodleAvatar(avatar);
      router.push(`/games/doodlerush/room/${code}`);
      return;
    }

    // No local credential: ask the server whether the room exists so the
    // message is accurate, then explain that the full link is required.
    setBusy("join");
    let socket: ReturnType<typeof createDoodleSocket> | null = null;
    try {
      socket = createDoodleSocket();
      await connectSocket(socket);
      const ack = await emitWithAck<DoodleAck<{ preview: DoodlePreview }>>(
        socket,
        "doodle:preview",
        { code },
      );
      if (!ack.ok) {
        setJoinError(ack.error);
        return;
      }
      const preview = ack.preview;
      setJoinError(
        `Room ${preview.code} (“${preview.name}”, hosted by ${preview.hostName}) is private and needs the full invitation link from the host — the part that ends with ?invite=…. A code alone cannot open a new seat.`,
      );
    } catch (error) {
      setJoinError(
        error instanceof Error
          ? error.message
          : "Could not reach the room. Try again.",
      );
    } finally {
      if (socket) socket.disconnect();
      setBusy(null);
    }
  }

  const offline = busy !== null || !socketUrlConfigured;
  const publicSettings = {
    rounds: settings.rounds,
    drawSeconds: settings.drawSeconds,
    wordChoices: settings.wordChoices,
    hints: settings.hints,
    difficulty: settings.difficulty,
    category: settings.category,
    customWordCount: settings.customWords.length,
  };

  return (
    <PageContainer className="page-enter">
      <PageHeader
        title="DoodleRush"
        description={`Private real-time drawing and guessing for ${DOODLE_MIN_PLAYERS}–10 real players. Create a room, share the invite link and race to guess each other's doodles.`}
        badge={
          <Badge
            variant="outline"
            className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
          >
            <Brush className="size-3" aria-hidden="true" />
            Live drawing rooms
          </Badge>
        }
        actions={
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/games/doodlerush/rules">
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
          realtime server (for example{" "}
          <span className="font-mono">http://localhost:3001</span>) and start{" "}
          <span className="font-mono">npm run socket</span>. DoodleRush is
          multiplayer-only, so there is no offline fallback.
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
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                clearLastDoodleRoom();
                setLastRoomDismissed(true);
              }}
            >
              Forget
            </Button>
            <Button asChild size="sm" variant="outline" className="gap-1.5">
              <Link href={`/games/doodlerush/room/${lastRoom}`}>
                Return to room
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      {/* Profile */}
      <section className="panel mb-4 rounded-2xl p-5" aria-label="Your player profile">
        <div className="grid gap-5 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">
          <div>
            <Label
              htmlFor="doodle-lobby-name"
              className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-foreground"
            >
              <UserRound className="size-4 text-primary" aria-hidden="true" />
              Your display name
            </Label>
            <Input
              id="doodle-lobby-name"
              value={nameValue}
              onChange={(event) => {
                setNameDraft(event.target.value);
                clearErrors();
              }}
              maxLength={DOODLE_MAX_NAME_LENGTH}
              placeholder="e.g. Ravi"
              autoComplete="nickname"
              className="mt-2 h-10 max-w-sm text-sm"
            />
            <p className="mt-1.5 max-w-sm text-[11px] leading-relaxed text-dim">
              Shown to everyone in the room. No account is needed — the name
              and avatar are remembered on this device.
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              Pick an avatar
            </p>
            <div className="mt-2 flex items-start gap-3">
              <DoodleAvatarBadge avatar={avatar} size="lg" className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <DoodleAvatarPicker
                  value={avatar}
                  onChange={(next) => {
                    setAvatarDraft(next);
                    clearErrors();
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] xl:items-start">
        {/* Create */}
        <section
          className="panel flex flex-col rounded-2xl p-5"
          aria-label="Create a room"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
              <Plus className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight">
                Create a private room
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                You take the host seat. Tune the table now or later in the
                lobby — every change is validated on the server.
              </p>
            </div>
          </div>

          <div className="mt-4">
            <Label
              htmlFor="doodle-lobby-room-name"
              className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
            >
              Room name
            </Label>
            <Input
              id="doodle-lobby-room-name"
              value={roomNameDraft}
              onChange={(event) => {
                setRoomNameDraft(event.target.value);
                if (createError) setCreateError(null);
              }}
              maxLength={DOODLE_MAX_ROOM_NAME_LENGTH}
              placeholder={`${nameValue.trim() || "Your"}'s drawing room`}
              autoComplete="off"
              className="mt-1.5 h-10 text-sm"
            />
          </div>

          <DoodleSettingsPanel
            settings={publicSettings}
            editable
            idPrefix="doodle-create"
            onPatch={async (patch) => {
              setSettings((previous) => {
                const next: DoodleSettings = { ...previous, ...patch };
                if (patch.customWords) next.customWords = patch.customWords;
                return next;
              });
              return null;
            }}
            className="mt-4 border-0 bg-transparent p-0 shadow-none"
          />

          <div className="mt-5 border-t border-border/70 pt-4">
            <p role="alert" className="mb-2 min-h-4 text-xs text-destructive">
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
                <Sparkles className="size-4" aria-hidden="true" />
              )}
              {busy === "create"
                ? "Creating room…"
                : "Create room & open lobby"}
            </Button>
          </div>
        </section>

        {/* Join */}
        <div className="flex min-w-0 flex-col gap-4">
          <form
            className="panel flex flex-col rounded-2xl p-5"
            aria-label="Join a room"
            onSubmit={handleJoin}
          >
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-primary/[0.08] text-primary">
                <Link2 className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold tracking-tight">
                  Join with an invite link
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Paste the full link from the host. Rooms are private, so a
                  brand-new seat needs the token inside the link.
                </p>
              </div>
            </div>

            <Label
              htmlFor="doodle-join-input"
              className="mt-4 text-xs font-medium text-muted-foreground"
            >
              Invitation link or room code
            </Label>
            <Input
              id="doodle-join-input"
              value={joinDraft}
              onChange={(event) => {
                setJoinDraft(event.target.value);
                if (joinError) setJoinError(null);
              }}
              placeholder="https://…/games/doodlerush/room/ABC234?invite=…"
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={joinError ? true : undefined}
              className="mt-1.5 h-11 font-mono text-xs sm:text-[13px]"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-dim">
              A {DOODLE_ROOM_ID_LENGTH}-character code works when this browser
              already holds a seat or the invite for that room. Codes never
              contain 0, O, 1 or I.
            </p>

            <div className="mt-4">
              <p role="alert" className="mb-2 min-h-4 text-xs leading-relaxed text-destructive">
                {joinError ?? ""}
              </p>
              <Button
                type="submit"
                variant="outline"
                className="w-full gap-2"
                size="lg"
                disabled={offline || joinDraft.trim().length === 0}
              >
                {busy === "join" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ArrowRight className="size-4" aria-hidden="true" />
                )}
                {busy === "join" ? "Checking room…" : "Continue to room"}
              </Button>
            </div>
          </form>

          <section
            className="panel rounded-2xl p-5"
            aria-label="What you need to know"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <Lock className="size-4 text-primary" aria-hidden="true" />
              Multiplayer only — by design
            </h2>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-muted-foreground">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
                At least two real players are needed to start; the room holds
                up to ten including the host.
              </li>
              <li className="flex items-start gap-2">
                <Zap className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                The drawer chooses a private word, then everyone else races to
                guess it before the timer runs out.
              </li>
              <li className="flex items-start gap-2">
                <Trophy className="mt-0.5 size-3.5 shrink-0 text-info" aria-hidden="true" />
                Every player draws once per round; each new round starts one
                seat further around the table.
              </li>
            </ul>
          </section>
        </div>
      </div>

      <section
        aria-label="How DoodleRush works"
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

      <p className="mt-4 px-1 text-[11px] leading-relaxed text-dim">
        Live rooms are held in the game server&apos;s memory and cleaned up a
        few minutes after the last player leaves. Finished matches may be
        stored as anonymous history when a database is configured; chat is
        never saved. Read the full{" "}
        <Link
          href="/games/doodlerush/rules"
          className="font-medium text-foreground underline"
        >
          house rules
        </Link>
        .
      </p>
    </PageContainer>
  );
}

export default DoodleLobby;
