"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Plus,
  RefreshCw,
  Shuffle,
  Swords,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { TIME_CONTROLS, type TimeControl } from "@/lib/multiplayer/timeControls";
import { inviteKey } from "@/lib/multiplayer/client";
import { colorLabel, type SidePreference } from "@/lib/multiplayer/sides";
import type { MultiplayerSummary } from "@/lib/api/multiplayer";

export interface LobbyClientProps {
  initialGames: MultiplayerSummary[];
  /** False for an anonymous visitor: rooms can still be created, just not listed. */
  signedIn: boolean;
}

const TIME_CONTROL_LABELS: Record<TimeControl, string> = {
  "1+0": "1 min + 0 s",
  "3+2": "3 min + 2 s",
  "5+3": "5 min + 3 s",
  "10+0": "10 min + 0 s",
  "15+10": "15 min + 10 s",
  unlimited: "Unlimited (no clock)",
};

const SIDE_OPTIONS: Array<{
  value: SidePreference;
  label: string;
  hint: string;
}> = [
  {
    value: "white",
    label: "White",
    hint: "You play White — your opponent takes Black.",
  },
  {
    value: "random",
    label: "Random",
    hint: "Sides are drawn fairly when the room is created.",
  },
  {
    value: "black",
    label: "Black",
    hint: "You play Black — the first person to join takes White.",
  },
];

/**
 * Multiplayer lobby: create a private game, then share the one-time invite
 * link and manage the games this account hosts or plays (Phase 5, D12).
 *
 * The raw invitation token exists only in this browser (and in the link
 * handed out at creation) — the database keeps its SHA-256 — so a room that
 * was created elsewhere can still be opened, but its link cannot be re-shown
 * from here. That limitation is stated in the UI rather than hidden.
 */
export function LobbyClient({ initialGames, signedIn }: LobbyClientProps) {
  const [games, setGames] = useState<MultiplayerSummary[]>(initialGames);
  const [timeControl, setTimeControl] = useState<TimeControl>("5+3");
  const [liveEval, setLiveEval] = useState(true);
  const [sidePreference, setSidePreference] = useState<SidePreference>("white");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{
    roomId: string;
    link: string;
    hostColor: "w" | "b";
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    if (!signedIn) return;
    const response = await fetch("/api/multiplayer");
    if (!response.ok) return;
    const data = (await response.json()) as { games: MultiplayerSummary[] };
    setGames(data.games);
  }, [signedIn]);

  const create = async (): Promise<void> => {
    setCreating(true);
    setError(null);
    try {
      const response = await fetch("/api/multiplayer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timeControl,
          liveEvaluationEnabled: liveEval,
          sidePreference,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        roomId?: string;
        inviteToken?: string;
        hostColor?: string;
        error?: string;
      } | null;

      if (!response.ok || !data?.roomId || !data.inviteToken) {
        setError(data?.error ?? "The game could not be created.");
        return;
      }

      // The server resolves "random" to a concrete seat, so the lobby can
      // tell the host which colour they actually got.
      const hostColor: "w" | "b" =
        data.hostColor === "w" || data.hostColor === "b"
          ? data.hostColor
          : sidePreference === "black"
            ? "b"
            : "w";

      // Keep the raw token so this browser can show the link again while the
      // room is still waiting (the database stores only its SHA-256).
      sessionStorage.setItem(inviteKey(data.roomId), data.inviteToken);
      setCreated({
        roomId: data.roomId,
        link: `${window.location.origin}/multiplayer/join?token=${data.inviteToken}`,
        hostColor,
      });
      await refresh();
    } catch {
      setError("The server could not be reached — nothing was created.");
    } finally {
      setCreating(false);
    }
  };

  const copyLink = async (): Promise<void> => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Copying failed — select the link and copy it manually.");
    }
  };

  return (
    <div className="space-y-6">
      <section className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-primary" aria-hidden="true" />
              Create a private game
            </CardTitle>
            <CardDescription>
              Pick your side and share a link — the guest takes the other
              seat.
            </CardDescription>
            {!signedIn ? (
              <p className="mt-2 rounded-md border border-border bg-surface px-2.5 py-2 text-xs text-muted-foreground">
                Playing as a guest: the room works right away, but it is not
                saved to an account.{" "}
                <Link
                  href="/signin?callbackUrl=/multiplayer"
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  Sign in
                </Link>{" "}
                to keep your multiplayer games.
              </p>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="time-control">Time control</Label>
              <Select
                value={timeControl}
                onValueChange={(value) => setTimeControl(value as TimeControl)}
              >
                <SelectTrigger id="time-control" className="w-full">
                  <SelectValue placeholder="Choose a clock" />
                </SelectTrigger>
                <SelectContent>
                  {TIME_CONTROLS.map((control) => (
                    <SelectItem key={control} value={control}>
                      {TIME_CONTROL_LABELS[control]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label id="side-preference-label">Your side</Label>
              <div
                role="group"
                aria-labelledby="side-preference-label"
                className="grid grid-cols-3 gap-2"
              >
                {SIDE_OPTIONS.map((option) => {
                  const selected = sidePreference === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSidePreference(option.value)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 ${
                        selected
                          ? "border-primary/60 bg-primary/[0.1] text-foreground shadow-sm"
                          : "border-border bg-surface/40 text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                      }`}
                    >
                      {option.value === "random" ? (
                        <Shuffle className="size-3.5" aria-hidden="true" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={`size-3 rounded-full border ${
                            option.value === "white"
                              ? "border-foreground/25 bg-[#f8f5ec]"
                              : "border-background/40 bg-[#1f2428]"
                          }`}
                        />
                      )}
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {SIDE_OPTIONS.find((option) => option.value === sidePreference)?.hint}
              </p>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border bg-surface px-3 py-2.5">
              <div className="pr-3">
                <Label htmlFor="live-eval" className="text-sm">
                  Live evaluation bar
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Each player still opts in separately before seeing Stockfish.
                </p>
              </div>
              <Switch id="live-eval" checked={liveEval} onCheckedChange={setLiveEval} />
            </div>

            {error ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : null}

            <Button className="w-full" onClick={create} disabled={creating}>
              {creating ? "Creating…" : "Create game"}
            </Button>
          </CardContent>
        </Card>

        {created ? (
          <Card className="border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="size-4 text-primary" aria-hidden="true" />
                Share this invite link
              </CardTitle>
              <CardDescription>
                You are {colorLabel(created.hostColor)}. Whoever opens this
                link takes the {colorLabel(created.hostColor === "w" ? "b" : "w")}{" "}
                seat — no account needed. It works only while the game is
                waiting.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={created.link}
                  aria-label="Invite link"
                  onFocus={(event) => event.currentTarget.select()}
                  className="font-mono text-xs"
                />
                <Button variant="outline" onClick={copyLink} aria-label="Copy invite link">
                  {copied ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4" aria-hidden="true" />
                  )}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Shown once at creation: only the link&apos;s SHA-256 is stored,
                so it cannot be re-created later from the database.
              </p>
              <Button asChild className="w-full">
                <Link href={`/multiplayer/${created.roomId}`}>
                  <Swords className="mr-2 size-4" aria-hidden="true" />
                  Open the room
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="flex flex-col justify-center border-dashed">
            <CardHeader>
              <CardTitle className="text-base">How it works</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="list-inside list-decimal space-y-1.5 text-sm text-muted-foreground">
                <li>
                  Pick White, Black or random sides and create the game — the
                  clock starts when the guest arrives.
                </li>
                <li>
                  Copy the invite link and send it to your opponent; they take
                  whichever colour you did not.
                </li>
                <li>
                  Both sides play live: moves, clocks and results are held by
                  the server.
                </li>
              </ol>
            </CardContent>
          </Card>
        )}
      </section>

      <section aria-labelledby="your-games">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="your-games" className="text-sm font-medium text-muted-foreground">
            {signedIn ? "Your multiplayer games" : "Saved games"}
          </h2>
          {signedIn ? (
            <Button variant="ghost" size="sm" onClick={refresh} aria-label="Refresh game list">
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Refresh
            </Button>
          ) : null}
        </div>

        {!signedIn ? (
          <div className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-6 text-center">
            <p className="max-w-md text-sm text-muted-foreground">
              Guest rooms are not saved to a library. Sign in to keep the
              games you host or play in one place — rooms created before you
              sign in are merged into the account automatically.
            </p>
            <Button asChild variant="outline" size="sm">
              <Link href="/signin?callbackUrl=/multiplayer">
                Sign in to save your games
              </Link>
            </Button>
          </div>
        ) : games.length === 0 ? (
          <div className="flex min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-border px-4 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              No multiplayer games yet — create one above to get an invite link.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {games.map((game) => (
              <li key={game.roomId}>
                <Link
                  href={`/multiplayer/${game.roomId}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-4 py-3 transition-colors hover:border-primary/60 hover:bg-surface-raised"
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {game.whiteName && game.blackName
                      ? `${game.whiteName} (White) vs ${game.blackName} (Black)`
                      : game.whiteName
                        ? `${game.whiteName} (White) · waiting for opponent`
                        : game.blackName
                          ? `${game.blackName} (Black) · waiting for opponent`
                          : "Waiting for players"}
                  </span>
                  <Badge variant="outline" className="font-mono">
                    {game.timeControl}
                  </Badge>
                  <StatusBadge status={game.status} result={game.result} />
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {game.moveSequence} {game.moveSequence === 1 ? "move" : "moves"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {game.updatedAt.slice(0, 10)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatusBadge({
  status,
  result,
}: {
  status: MultiplayerSummary["status"];
  result?: MultiplayerSummary["result"];
}) {
  if (status === "waiting") {
    return <Badge variant="secondary">Waiting</Badge>;
  }
  if (status === "active") {
    return <Badge>In progress</Badge>;
  }
  if (status === "aborted") {
    return <Badge variant="destructive">Aborted</Badge>;
  }
  return <Badge variant="outline">{result ?? "Finished"}</Badge>;
}
