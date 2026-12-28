import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Library, Plus, Search } from "lucide-react";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { listGamesForOwner, type GameSummary, type ListGamesResult } from "@/lib/api/games";
import { listGamesSchema, RESULT_VALUES } from "@/lib/validation/games";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState, NoticeCard } from "@/components/layout/States";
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
    <PageContainer size="default" className="page-enter max-w-5xl">
      <PageHeader
        title="My Games"
        badge={
          <Badge variant="outline" className="gap-1.5">
            <Library className="size-3" aria-hidden="true" />
            Library
          </Badge>
        }
        description="Your chess library: search, replay, export and delete saved games."
        actions={
          <Button type="button" size="sm" asChild>
            <Link href="/import">
              <Plus className="size-3.5" />
              Import PGN
            </Link>
          </Button>
        }
      />

      <div className="mt-5 space-y-4">
        {!configured ? (
          <NoticeCard tone="warning" title="Database not configured">
            Set <span className="font-mono">MONGODB_URI</span> in{" "}
            <span className="font-mono">.env.local</span> to save and list games.
            Importing, listing and replay all depend on MongoDB — nothing is stored in
            your browser instead. PGN validation still runs without it.
          </NoticeCard>
        ) : null}

        {configured && !ownerId ? <EmptyLibrary /> : null}

        {configured && ownerId && failure ? (
          <NoticeCard tone="error" title={failure.title}>
            The rest of the app is unaffected.
            <span className="mt-2 block rounded-lg border border-destructive/30 bg-destructive/10 p-3 font-mono text-xs text-destructive">
              {failure.message}
            </span>
          </NoticeCard>
        ) : null}
      </div>

      {configured && ownerId && !failure ? (
        <>
          <form
            method="get"
            className="panel mb-4 flex flex-wrap items-center gap-2 rounded-2xl p-2.5"
          >
            <label className="flex min-w-52 flex-1 items-center gap-2 rounded-lg border border-border bg-surface-sunken px-2.5 transition-colors focus-within:border-primary/50">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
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
              className="h-9 rounded-lg border border-border bg-surface-sunken px-2.5 text-sm outline-none transition-colors focus:border-primary/50"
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
              <EmptyState
                icon={Search}
                title="No games match your filters"
                description="Try a different search term or clear the result filter."
                action={
                  <Button type="button" size="sm" variant="outline" asChild>
                    <Link href="/games">Clear filters</Link>
                  </Button>
                }
              />
            ) : data.total > 0 ? (
              // A past-the-end page number: the library is not empty, this
              // page simply has nothing on it.
              <EmptyState
                icon={Library}
                title="No games on this page"
                description={`You have ${data.total} game${data.total === 1 ? "" : "s"} — page ${page} is past the end of the list.`}
                action={
                  <Button type="button" size="sm" asChild>
                    <Link href="/games">Back to the first page</Link>
                  </Button>
                }
              />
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
    </PageContainer>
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
        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-3 text-sm text-muted-foreground/50"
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
      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-3 text-sm shadow-[0_1px_0_0_rgb(255_255_255/0.04)_inset] transition-colors hover:border-primary/40 hover:bg-secondary"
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
    <li className="panel panel-hover flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3">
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
    <EmptyState
      icon={Library}
      title="Your library is empty"
      description="Import a PGN file or paste a game record to keep it here for replay, search and export."
      action={
        <Button type="button" size="sm" asChild>
          <Link href="/import">
            <Plus className="size-3.5" />
            Import your first game
          </Link>
        </Button>
      }
    />
  );
}
