"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Users } from "lucide-react";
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
import { displayNameSchema } from "@/lib/validation/multiplayer";
import { roomNameKey, roomTokenKey } from "@/lib/multiplayer/client";
import { colorLabel } from "@/lib/multiplayer/sides";
import type { MultiplayerStatus } from "@/models/MultiplayerGame";

export interface JoinGateProps {
  roomId: string;
  /** Raw invite token from the link — stored locally, then the room reconnects with it. */
  token: string;
  hostName: string;
  /** Side the host picked when creating the room (D23). */
  hostColor: "w" | "b";
  /** Side this invite link seats the guest on. */
  yourColor: "w" | "b";
  timeControl: string;
  status: MultiplayerStatus;
}

/**
 * Landing step of an invite link (Phase 5, D12).
 *
 * The server already proved the token against the stored SHA-256 and
 * rendered this preview; here the guest picks a display name, which is kept
 * in `sessionStorage` so the room page can take the seat over the socket
 * (`game:join` — joining never happens over REST).
 */
export function JoinGate({
  roomId,
  token,
  hostName,
  hostColor,
  yourColor,
  timeControl,
  status,
}: JoinGateProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Remember the token before anything else, so a reload of the room URL
  // (or a click straight through) still authenticates this guest.
  useEffect(() => {
    sessionStorage.setItem(roomTokenKey(roomId), token);
  }, [roomId, token]);

  const started = status !== "waiting";

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = displayNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a display name.");
      return;
    }
    setError(null);
    sessionStorage.setItem(roomNameKey(roomId), parsed.data);
    router.push(`/multiplayer/${roomId}`);
  };

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="size-4 text-primary" aria-hidden="true" />
          {started ? "Game in progress" : "You have been invited"}
        </CardTitle>
        <CardDescription>
          {hostName} created a {timeControl === "unlimited" ? "casual" : timeControl}{" "}
          game as {colorLabel(hostColor)} — you will play {colorLabel(yourColor)}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {started ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This game has already started. If you hold the{" "}
              {colorLabel(yourColor)} seat you can rejoin and catch up on the
              moves; otherwise you can watch.
            </p>
            <Button className="w-full" onClick={() => router.push(`/multiplayer/${roomId}`)}>
              Open the room
              <ArrowRight className="ml-2 size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="display-name">Display name</Label>
              <Input
                id="display-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="How you will appear at the board"
                maxLength={32}
                autoComplete="nickname"
                aria-invalid={error !== null}
              />
              {error ? (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              No account needed — the invite link itself proves your seat. A
              name is only stored for this room in this browser.
            </p>
            <Button type="submit" className="w-full">
              Take the {colorLabel(yourColor)} seat
              <ArrowRight className="ml-2 size-4" aria-hidden="true" />
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
