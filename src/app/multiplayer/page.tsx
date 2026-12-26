import type { Metadata } from "next";
import { Database, TriangleAlert } from "lucide-react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { auth } from "@/lib/auth";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import {
  listMultiplayerGamesForOwner,
  type MultiplayerSummary,
} from "@/lib/api/multiplayer";
import { LobbyClient } from "@/components/multiplayer/LobbyClient";

export const metadata: Metadata = { title: "Multiplayer" };

/**
 * `/multiplayer` — the lobby (Phase 5, D12).
 *
 * Anyone can host a room: signed-in users see the rooms saved to their
 * account, guests can still create one through the anonymous owner cookie
 * — those rooms are kept only until they sign in (the claim flow then
 * copies them into the account). The list is strictly owner-scoped, so a
 * shared cluster never leaks another player's rooms here.
 */
export default async function MultiplayerPage() {
  if (!isDatabaseConfigured()) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <Card className="mt-6 border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="size-4 text-warning" aria-hidden="true" />
              Database not configured
            </CardTitle>
            <CardDescription>
              Set <span className="font-mono">MONGODB_URI</span> in{" "}
              <span className="font-mono">.env.local</span> to create or list
              multiplayer games.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const session = await auth();
  const ownerId = session?.user?.id ?? null;
  const signedIn = ownerId !== null;
  const games = ownerId ? await loadGames(ownerId) : [];

  if (games === null) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <Card className="mt-6 border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              Could not reach the database
            </CardTitle>
            <CardDescription>
              Your multiplayer games could not be read. Nothing was changed —
              try again in a moment.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Multiplayer</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Private one-versus-one games over the realtime server: the host is
          White, moves and clocks are validated on the server, and the guest
          joins through a link without an account.
        </p>
      </header>
      <LobbyClient initialGames={games} signedIn={signedIn} />
    </div>
  );
}

/**
 * Owner-scoped game list; `null` means the database could not be read
 * (no element tree is constructed inside a `try` block — the JSX is built
 * by the caller from this result).
 */
async function loadGames(ownerId: string): Promise<MultiplayerSummary[] | null> {
  try {
    await connectDB();
    return await listMultiplayerGamesForOwner(ownerId);
  } catch (error) {
    console.error("[multiplayer] list failed", error);
    return null;
  }
}
