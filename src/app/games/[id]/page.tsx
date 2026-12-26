import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { getGameForOwner, type GameRecord } from "@/lib/api/games";
import { parsePgnGame, type PgnGame } from "@/lib/chess/pgn";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { GameReplay } from "@/components/games/GameReplay";
import { DeleteGameButton } from "@/components/games/DeleteGameButton";

interface PageProps {
  params: Promise<{ id: string }>;
}

type LoadResult =
  | { state: "unconfigured" }
  | { state: "unavailable"; message: string }
  | { state: "missing" }
  | { state: "ok"; game: GameRecord };

/**
 * Load one game for the current owner.
 *
 * React `cache` makes the metadata lookup and the page lookup a single
 * database round trip. "Not configured", "database unreachable" and "no such
 * game" stay distinct so the page can tell the truth instead of showing a 404
 * for an outage — while an id that does not belong to this owner still looks
 * exactly like a missing one.
 */
const loadGame = cache(async (id: string): Promise<LoadResult> => {
  if (!isDatabaseConfigured()) return { state: "unconfigured" };

  const ownerId = await getOwnerId();
  if (!ownerId) return { state: "missing" };

  try {
    await connectDB();
    const game = await getGameForOwner(ownerId, id);
    return game ? { state: "ok", game } : { state: "missing" };
  } catch (error) {
    return {
      state: "unavailable",
      message: error instanceof Error ? error.message : String(error),
    };
  }
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const result = await loadGame(id);
  return result.state === "ok"
    ? { title: `${result.game.whitePlayer} vs ${result.game.blackPlayer}` }
    : { title: "Game review" };
}

export default async function GamePage({ params }: PageProps) {
  const { id } = await params;
  const result = await loadGame(id);

  if (result.state === "missing") notFound();

  if (result.state === "unconfigured") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6">
        <Card className="border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
              Database not configured
            </CardTitle>
            <CardDescription>
              Set <span className="font-mono">MONGODB_URI</span> in{" "}
              <span className="font-mono">.env.local</span> to open stored games.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  if (result.state === "unavailable") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-6">
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              Could not reach the database
            </CardTitle>
            <CardDescription>The game has not been deleted or changed.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 font-mono text-xs text-destructive">
              {result.message}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const game = result.game;
  const label = `${game.whitePlayer} versus ${game.blackPlayer}`;

  let parsed: PgnGame | null = null;
  let parseError: string | null = null;
  try {
    parsed = parsePgnGame(game.pgn);
  } catch (error) {
    parseError = error instanceof Error ? error.message : String(error);
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 pb-3">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {game.whitePlayer} <span className="text-muted-foreground">vs</span>{" "}
            {game.blackPlayer}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-mono">
              {game.result}
            </Badge>
            {game.opening ? <Badge variant="secondary">{game.opening}</Badge> : null}
            {game.event ? <Badge variant="outline">{game.event}</Badge> : null}
            {game.date ? (
              <span className="font-mono text-xs text-muted-foreground">
                {game.date.toISOString().slice(0, 10)}
              </span>
            ) : null}
            {game.timeControl ? (
              <span className="font-mono text-xs text-muted-foreground">
                {game.timeControl}
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground">
              {game.totalMoves} move{game.totalMoves === 1 ? "" : "s"}
            </span>
          </div>
        </div>
        {/* Back sits in the header row so the board below keeps the height. */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/games"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to library
          </Link>
          <DeleteGameButton gameId={String(game._id)} label={label} />
        </div>
      </header>

      {parsed ? (
        <GameReplay
          gameId={String(game._id)}
          sans={parsed.sans}
          startFen={parsed.initialFen}
          meta={{
            white: game.whitePlayer,
            black: game.blackPlayer,
            result: game.result,
          }}
          pgn={game.pgn}
        />
      ) : (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              This stored game could not be parsed
            </CardTitle>
            <CardDescription>
              The record is still in your library and can be copied or deleted below.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="font-mono text-xs text-destructive">{parseError}</p>
            <pre className="max-h-80 overflow-auto rounded-md border border-border bg-surface p-3 text-xs">
              {game.pgn}
            </pre>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
