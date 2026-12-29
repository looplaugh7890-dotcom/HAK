import type { Metadata } from "next";
import { Users } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { NoticeCard } from "@/components/layout/States";
import { Badge } from "@/components/ui/badge";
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
      <PageContainer size="default" className="page-enter">
        <PageHeader title="Multiplayer" />
        <NoticeCard tone="warning" title="Database not configured" className="mt-6">
          Set <span className="font-mono">MONGODB_URI</span> in{" "}
          <span className="font-mono">.env.local</span> to create or list
          multiplayer games.
        </NoticeCard>
      </PageContainer>
    );
  }

  const session = await auth();
  const ownerId = session?.user?.id ?? null;
  const signedIn = ownerId !== null;
  const games = ownerId ? await loadGames(ownerId) : [];

  if (games === null) {
    return (
      <PageContainer size="default" className="page-enter">
        <PageHeader title="Multiplayer" />
        <NoticeCard tone="error" title="Could not reach the database" className="mt-6">
          Your multiplayer games could not be read. Nothing was changed — try
          again in a moment.
        </NoticeCard>
      </PageContainer>
    );
  }

  return (
    <PageContainer size="default" className="page-enter">
      <PageHeader
        title="Multiplayer"
        badge={
          <Badge variant="outline" className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary">
            <Users className="size-3" aria-hidden="true" />
            Private matches
          </Badge>
        }
        description="Private one-versus-one games over the realtime server: choose White, Black or random sides, moves and clocks are validated on the server, and the guest joins through a link without an account."
      />
      <div className="mt-6">
        <LobbyClient initialGames={games} signedIn={signedIn} />
      </div>
    </PageContainer>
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
