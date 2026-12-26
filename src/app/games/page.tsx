import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Library, Plus, Search, TriangleAlert } from "lucide-react";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { listGamesForOwner, type GameSummary, type ListGamesResult } from "@/lib/api/games";
import { listGamesSchema, RESULT_VALUES } from "@/lib/validation/games";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeleteGameButton } from "@/components/games/DeleteGameButton";

export const metadata: Metadata = { title: "My Games" };

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const PAGE_SIZE = 20;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function GamesPage({ searchParams }: PageProps) {
  const params = await searchParams;

  const parsed = listGamesSchema.safeParse({
    q: first(params.q),
    result: first(params.result),
    page: first(params.page),
    limit: PAGE_SIZE,
  });
  // Malformed query strings fall back to defaults rather than erroring the page.
  const query = parsed.success
    ? parsed.data
    : { limit: PAGE_SIZE, page: 1 };

  const ownerId = await getOwnerId();

  let data: ListGamesResult | null = null;
  let failure: { title: string; message: string } | null = null;
  let configured = true;

  if (!isDatabaseConfigured()) {
    configured = false;
  } else if (ownerId) {
    try {
      await connectDB();
      data = await listGamesForOwner(ownerId, query);
    } catch (error) {
      failure = {
        title: "Could not reach the database",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const hasFilters = Boolean(query.q || query.result);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / (query.limit ?? PAGE_SIZE))) : 1;
  const page = data?.page ?? 1;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">My Games</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your chess library: search, replay, export and delete saved games.
          </p>
        </div>
        <Button type="button" size="sm" asChild>
          <Link href="/import">
            <Plus className="size-3.5" />
            Import PGN
          </Link>
        </Button>
      </header>

      {!configured ? (
        <Card className="border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
              Database not configured
            </CardTitle>
            <CardDescription>
              Set <span className="font-mono">MONGODB_URI</span> in{" "}
              <span className="font-mono">.env.local</span> to save and list games.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Importing, listing and replay all depend on MongoDB — nothing is stored in
              your browser instead. PGN validation still runs without it.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {configured && !ownerId ? <EmptyLibrary /> : null}

      {configured && ownerId && failure ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              {failure.title}
            </CardTitle>
            <CardDescription>The rest of the app is unaffected.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 font-mono text-xs text-destructive">
              {failure.message}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {configured && ownerId && !failure ? (
        <>
          <form
            method="get"
            className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2"
          >
            <label className="flex min-w-52 flex-1 items-center gap-2 rounded-md border border-border bg-background px-2.5">
              <Search className="size-4 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                name="q"
                defaultValue={query.q ?? ""}
                placeholder="Search player, opening or event"
                aria-label="Search games"
                className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/70"
              />
            </label>

            <select
              name="result"
              defaultValue={query.result ?? ""}
              aria-label="Filter by result"
              className="h-9 rounded-md border border-border bg-background px-2 text-sm outline-none"
            >
              <option value="">Any result</option>
              {RESULT_VALUES.map((value) => (
                <option key={value} value={value}>
                  {value === "*" ? "Unfinished" : value}
                </option>
              ))}
            </select>

            <Button type="submit" size="sm" variant="outline">
              Apply
            </Button>
            {hasFilters ? (
              <Button type="button" size="sm" variant="ghost" asChild>
                <Link href="/games">Clear</Link>
              </Button>
            ) : null}
          </form>

          {data && data.games.length === 0 ? (
            hasFilters ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
                <p className="text-sm font-medium">No games match your filters</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try a different search term or clear the result filter.
                </p>
              </div>
            ) : data.total > 0 ? (
              // A past-the-end page number: the library is not empty, this
              // page simply has nothing on it.
              <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
                <p className="text-sm font-medium">No games on this page</p>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  You have {data.total} game{data.total === 1 ? "" : "s"} — page{" "}
                  {page} is past the end of the list.
                </p>
                <Button type="button" size="sm" className="mt-4" asChild>
                  <Link href="/games">Back to the first page</Link>
                </Button>
              </div>
            ) : (
              <EmptyLibrary />
            )
          ) : null}

          {data && data.games.length > 0 ? (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                {data.total} game{data.total === 1 ? "" : "s"}
                {hasFilters ? " matching" : ""}
              </p>
              <ul className="flex flex-col gap-2">
                {data.games.map((game) => (
                  <GameRow key={game.id} game={game} />
                ))}
              </ul>

              {totalPages > 1 ? (
                <nav className="mt-4 flex items-center justify-between" aria-label="Library pages">
                  <PageLink
                    href={pageUrl({ ...query, page: page - 1 })}
                    disabled={page <= 1}
                    label="Previous"
                  >
                    <ChevronLeft className="size-4" />
                  </PageLink>
                  <span className="font-mono text-xs text-muted-foreground">
                    {page} / {totalPages}
                  </span>
                  <PageLink
                    href={pageUrl({ ...query, page: page + 1 })}
                    disabled={page >= totalPages}
                    label="Next"
                  >
                    <ChevronRight className="size-4" />
                  </PageLink>
                </nav>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function pageUrl(query: { q?: string; result?: string; page?: number; limit?: number }): string {
  const search = new URLSearchParams();
  if (query.q) search.set("q", query.q);
  if (query.result) search.set("result", query.result);
  if (query.page && query.page > 1) search.set("page", String(query.page));
  const qs = search.toString();
  return qs ? `/games?${qs}` : "/games";
}

function PageLink({
  href,
  disabled,
  label,
  children,
}: {
  href: string;
  disabled: boolean;
  label: string;
  children: React.ReactNode;
}) {
  if (disabled) {
    return (
      <span
        aria-disabled="true"
        className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-3 text-sm text-muted-foreground/50"
      >
        {children}
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-surface px-3 text-sm transition-colors hover:bg-surface-raised"
    >
      {children}
      {label}
    </Link>
  );
}

function resultBadge(result: GameSummary["result"]) {
  switch (result) {
    case "1-0":
      return <Badge variant="outline">1–0 · White</Badge>;
    case "0-1":
      return <Badge variant="outline">0–1 · Black</Badge>;
    case "1/2-1/2":
      return <Badge variant="outline">Draw</Badge>;
    default:
      return <Badge variant="outline">Unfinished</Badge>;
  }
}

function GameRow({ game }: { game: GameSummary }) {
  const label = `${game.white} versus ${game.black}`;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-4 py-3 transition-colors hover:border-primary/40">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm font-medium">{label}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {game.opening ?? game.event ?? "Opening not identified"}
          {game.date ? ` · ${game.date}` : ""}
        </p>
      </div>

      {resultBadge(game.result)}

      <span className="font-mono text-xs tabular-nums text-muted-foreground">
        {game.totalMoves} moves
      </span>

      <div className="flex items-center gap-1">
        <Button type="button" size="sm" variant="outline" asChild>
          <Link href={`/games/${game.id}`}>Review</Link>
        </Button>
        <DeleteGameButton gameId={game.id} label={label} />
      </div>
    </li>
  );
}

function EmptyLibrary() {
  return (
    <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center">
      <Library className="mx-auto mb-3 size-6 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">Your library is empty</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
        Import a PGN file or paste a game record to keep it here for replay, search and
        export.
      </p>
      <Button type="button" size="sm" className="mt-4" asChild>
        <Link href="/import">
          <Plus className="size-3.5" />
          Import your first game
        </Link>
      </Button>
    </div>
  );
}
