import type { Metadata } from "next";
import Link from "next/link";
import { TriangleAlert, Database } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { hashInviteToken } from "@/lib/api/multiplayer";
import { openSeatColor } from "@/lib/multiplayer/sides";
import { MultiplayerGame, type MultiplayerStatus } from "@/models/MultiplayerGame";
import { JoinGate } from "@/components/multiplayer/JoinGate";

export const metadata: Metadata = { title: "Join game" };

interface PageProps {
  searchParams: Promise<{ token?: string }>;
}

type JoinResult =
  | { state: "unconfigured" }
  | { state: "missing" }
  | { state: "error" }
  | {
      state: "ok";
      roomId: string;
      hostName: string;
      hostColor: "w" | "b";
      yourColor: "w" | "b";
      timeControl: string;
      status: MultiplayerStatus;
    };

/**
 * Resolve the invite token against the stored SHA-256. Only database work
 * happens here — the JSX is built by the caller, so no element tree is
 * constructed inside a `try` block.
 */
async function lookupInvite(normalized: string): Promise<JoinResult> {
  if (!isDatabaseConfigured()) return { state: "unconfigured" };

  try {
    await connectDB();
    const doc = await MultiplayerGame.findOne({
      invitationTokenHash: hashInviteToken(normalized),
    })
      .select("roomId status whitePlayer blackPlayer timeControl")
      .lean();

    if (!doc) return { state: "missing" };
    // The host may sit on either side (D23); the invite takes the open seat.
    const hostColor: "w" | "b" = doc.whitePlayer ? "w" : "b";
    const yourColor =
      openSeatColor(doc.whitePlayer !== null, doc.blackPlayer !== null) ??
      (hostColor === "w" ? "b" : "w");
    return {
      state: "ok",
      roomId: doc.roomId,
      hostName:
        doc.whitePlayer?.name ?? doc.blackPlayer?.name ?? "The host",
      hostColor,
      yourColor,
      timeControl: doc.timeControl,
      status: doc.status,
    };
  } catch (error) {
    console.error("[multiplayer/join] lookup failed", error);
    return { state: "error" };
  }
}

/**
 * `/multiplayer/join?token=…` — resolve an invite link (Phase 5, D12).
 *
 * The raw token is matched against the stored SHA-256 here, server-side;
 * the client only ever holds the token from its own link. An unknown token
 * and a malformed one render the same honest "not valid" card, and a
 * database outage says so instead of faking a 404.
 */
export default async function JoinPage({ searchParams }: PageProps) {
  const { token } = await searchParams;
  const normalized =
    token && /^[0-9a-f]{64}$/i.test(token) ? token.toLowerCase() : null;

  if (!normalized) {
    return (
      <Notice
        title="This invite link is incomplete"
        description="Open the full link your opponent shared — it contains a long invitation token."
      />
    );
  }

  const result = await lookupInvite(normalized);

  if (result.state === "unconfigured") {
    return (
      <Notice
        title="Database not configured"
        description="Set MONGODB_URI in .env.local; invite links cannot be resolved without it."
        icon={<Database className="size-4 text-warning" aria-hidden="true" />}
        tone="warning"
      />
    );
  }
  if (result.state === "missing") {
    return (
      <Notice
        title="This invite link is no longer valid"
        description="The game may have been removed. Ask the host to create a new game."
      />
    );
  }
  if (result.state === "error") {
    return (
      <Notice
        title="Could not reach the database"
        description="The invite link was not consumed — try again in a moment."
        tone="error"
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10">
      <JoinGate
        roomId={result.roomId}
        token={normalized}
        hostName={result.hostName}
        hostColor={result.hostColor}
        yourColor={result.yourColor}
        timeControl={result.timeControl}
        status={result.status}
      />
    </div>
  );
}

function Notice({
  title,
  description,
  icon,
  tone = "error",
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  tone?: "error" | "warning";
}) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <Card className={tone === "warning" ? "border-warning/40" : "border-destructive/40"}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            {icon ?? (
              <TriangleAlert
                className={`size-4 ${tone === "warning" ? "text-warning" : "text-destructive"}`}
                aria-hidden="true"
              />
            )}
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href="/multiplayer"
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Back to multiplayer
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
