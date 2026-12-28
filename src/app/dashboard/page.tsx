import type { Metadata } from "next";
import Link from "next/link";
import {
  Swords,
  FileInput,
  BrainCircuit,
  Library,
  Palette,
  Users,
  ChevronRight,
  Trophy,
  Target,
  Database,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageContainer } from "@/components/layout/PageContainer";
import { SectionHeader } from "@/components/layout/PageHeader";
import { EmptyState, NoticeCard } from "@/components/layout/States";
import { PuzzleSpotlight } from "@/components/puzzles/PuzzleSpotlight";
import { connectDB, isDatabaseConfigured } from "@/lib/mongodb";
import { getOwnerId } from "@/lib/owner";
import { Game, type GameDocument } from "@/models/Game";
import { GameAnalysis } from "@/models/GameAnalysis";
import { MultiplayerGame } from "@/models/MultiplayerGame";
import { User } from "@/models/User";

export const metadata: Metadata = { title: "Dashboard" };

/** Counts are scoped to the signed-in account or owner cookie (D10/D12). */
interface Stats {
  games: number;
  analyses: number;
  multiplayerGames: number;
  accounts: number;
}

/** Result distribution across the library — labelled as results, never as "your wins". */
interface ResultSplit {
  white: number;
  black: number;
  draws: number;
  unfinished: number;
}

/** Win/draw/loss record — only over multiplayer games where the owner's seat is known. */
interface RecordStats {
  wins: number;
  draws: number;
  losses: number;
  played: number;
}

interface RecentGame {
  id: string;
  white: string;
  black: string;
  result: GameDocument["result"];
  opening?: string;
  totalMoves: number;
  timeControl?: string;
  analysisStatus: GameDocument["analysisStatus"];
  date: string;
}

interface AnalysedEntry {
  id: string;
  title: string;
  engine: string;
  depth: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  date: string;
}

interface DashboardData {
  stats: Stats;
  split: ResultSplit;
  record: RecordStats;
  recentGames: RecentGame[];
  recentAnalyses: AnalysedEntry[];
}

/**
 * Read real, owner-scoped collection counts and the latest activity.
 * Throws when the database is unreachable; the page renders the error.
 *
 * `estimatedDocumentCount` is deliberately not used: it cannot be filtered,
 * and a global count would present other owners' documents — in a shared
 * cluster, even other projects' documents — as this browser's data.
 */
async function loadDashboardData(ownerId: string): Promise<DashboardData> {
  await connectDB();

  const [
    games,
    analyses,
    accounts,
    resultAgg,
    recentGames,
    recentAnalyses,
    finishedMultiplayer,
  ] = await Promise.all([
    Game.countDocuments({ ownerId }),
    GameAnalysis.countDocuments({ userId: ownerId }),
    // Only ChessVerse-created accounts (chessverse: true, D12): the shared
    // cluster's `users` collection also holds other projects' rows, which
    // must never be presented as ChessVerse data.
    User.countDocuments({ chessverse: true }),
    Game.aggregate<{ _id: GameDocument["result"]; count: number }>([
      { $match: { ownerId } },
      { $group: { _id: "$result", count: { $sum: 1 } } },
    ]),
    Game.find({ ownerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select(
        "whitePlayer blackPlayer result createdAt opening totalMoves timeControl analysisStatus",
      )
      .lean(),
    GameAnalysis.find({ userId: ownerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select(
        "gameId engineName analysisDepth whiteAccuracy blackAccuracy createdAt",
      )
      .lean(),
    // The owner's seat is stored, so multiplayer outcomes are genuinely
    // attributable — this is the only honest source for a W/D/L record.
    MultiplayerGame.find({
      status: "finished",
      $or: [{ "whitePlayer.id": ownerId }, { "blackPlayer.id": ownerId }],
    })
      .select("whitePlayer blackPlayer result")
      .lean(),
  ]);

  const split: ResultSplit = { white: 0, black: 0, draws: 0, unfinished: 0 };
  for (const row of resultAgg) {
    if (row._id === "1-0") split.white = row.count;
    else if (row._id === "0-1") split.black = row.count;
    else if (row._id === "1/2-1/2") split.draws = row.count;
    else split.unfinished += row.count;
  }

  const record: RecordStats = { wins: 0, draws: 0, losses: 0, played: 0 };
  for (const game of finishedMultiplayer) {
    const seatedAsWhite = game.whitePlayer?.id === ownerId;
    const seatedAsBlack = game.blackPlayer?.id === ownerId;
    if (!seatedAsWhite && !seatedAsBlack) continue;
    if (!game.result || game.result === "*") continue;
    record.played += 1;
    if (game.result === "1/2-1/2") {
      record.draws += 1;
    } else {
      const whiteWon = game.result === "1-0";
      const ownerWon = seatedAsWhite ? whiteWon : !whiteWon;
      if (ownerWon) record.wins += 1;
      else record.losses += 1;
    }
  }

  // Titles for the analysed list; a deleted game keeps its analysis row
  // honest by saying so rather than showing a blank.
  const analysedGameIds = recentAnalyses.map((a) => a.gameId);
  const analysedGames =
    analysedGameIds.length > 0
      ? await Game.find({ _id: { $in: analysedGameIds }, ownerId })
          .select("whitePlayer blackPlayer")
          .lean()
      : [];
  const titles = new Map(
    analysedGames.map((g) => [
      String(g._id),
      `${g.whitePlayer} vs ${g.blackPlayer}`,
    ]),
  );

  const recentGamesOut: RecentGame[] = recentGames.map((g) => ({
    id: String(g._id),
    white: g.whitePlayer,
    black: g.blackPlayer,
    result: g.result,
    opening: g.opening,
    totalMoves: g.totalMoves,
    timeControl: g.timeControl,
    analysisStatus: g.analysisStatus,
    date: formatDate(g.createdAt),
  }));

  const recentAnalysesOut: AnalysedEntry[] = recentAnalyses.map((a) => ({
    id: String(a._id),
    title: titles.get(a.gameId) ?? "Game removed from the library",
    engine: a.engineName,
    depth: a.analysisDepth,
    whiteAccuracy: a.whiteAccuracy,
    blackAccuracy: a.blackAccuracy,
    date: formatDate(a.createdAt),
  }));

  return {
    stats: { games, analyses, multiplayerGames: finishedMultiplayer.length, accounts },
    split,
    record,
    recentGames: recentGamesOut,
    recentAnalyses: recentAnalysesOut,
  };
}

function formatDate(value: Date | string): string {
  return new Date(value).toISOString().slice(0, 10);
}

export default async function DashboardPage() {
  const ownerId = (await getOwnerId()) ?? "";
  let data: DashboardData | null = null;
  let dbError: string | null = null;

  if (isDatabaseConfigured()) {
    try {
      data = await loadDashboardData(ownerId);
    } catch (error) {
      dbError = error instanceof Error ? error.message : String(error);
    }
  }

  const emptyLibrary = data !== null && data.stats.games === 0;

  return (
    <PageContainer className="page-enter">
      {/* Hero */}
      <section className="panel relative mb-6 overflow-hidden rounded-3xl px-6 py-9 lg:px-10 lg:py-12">
        <span
          aria-hidden="true"
          className="hero-checker pointer-events-none absolute inset-y-0 right-0 w-full opacity-70 lg:w-[58%]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 size-80 rounded-full bg-primary/[0.10] blur-3xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-4 -top-12 select-none text-[11rem] leading-none text-primary/[0.06] lg:text-[15rem]"
        >
          ♞
        </span>
        <div className="relative max-w-xl">
          <Badge
            variant="outline"
            className="mb-4 gap-1.5 border-primary/25 bg-primary/[0.07] text-primary"
          >
            <Trophy className="size-3" aria-hidden="true" />
            Your command center
          </Badge>
          <h1 className="text-balance text-3xl font-semibold leading-[1.1] tracking-[-0.03em] lg:text-[2.6rem]">
            Your Chess. <span className="text-gradient">Your Progress.</span>{" "}
            Your Universe.
          </h1>
          <p className="mt-3 max-w-lg text-pretty text-sm leading-relaxed text-muted-foreground lg:text-base">
            Play, analyze, solve puzzles, and build your personal chess library.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button asChild size="lg">
              <Link href="/play">
                <Swords className="size-4" aria-hidden="true" />
                Play Chess
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/analysis">
                <BrainCircuit className="size-4" aria-hidden="true" />
                Analyze a Game
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/import">
                <FileInput className="size-4" aria-hidden="true" />
                Import PGN
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Data notices */}
      {!isDatabaseConfigured() ? (
        <NoticeCard tone="warning" title="Database not configured" className="mb-6">
          Set <span className="font-mono">MONGODB_URI</span> in{" "}
          <span className="font-mono">.env.local</span> to connect to MongoDB Atlas.
          The chessboard, board themes and PGN parsing all work without it.
        </NoticeCard>
      ) : null}
      {dbError ? (
        <NoticeCard tone="error" title="Could not reach the database" className="mb-6">
          <span className="block rounded-md border border-destructive/30 bg-destructive/10 p-2.5 font-mono text-xs">
            {dbError}
          </span>
        </NoticeCard>
      ) : null}

      <PuzzleSpotlight />

      {/* Statistics — every value read from MongoDB, scoped to this owner */}
      <section aria-label="Statistics" className="mb-8">
        <SectionHeader
          title="Statistics"
          description="Live counts for your library, read straight from the database."
          className="mb-3"
        />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            icon={Library}
            label="Library games"
            value={data?.stats.games ?? null}
            hint="Imported or saved games"
          />
          <StatCard
            icon={BrainCircuit}
            label="Games analysed"
            value={data?.stats.analyses ?? null}
            hint="Stored Stockfish reviews"
          />
          <StatCard
            icon={Users}
            label="Multiplayer games"
            value={data?.stats.multiplayerGames ?? null}
            hint="Finished private matches"
          />
          <StatCard
            icon={Database}
            label="Accounts"
            value={data?.stats.accounts ?? null}
            hint="HAK sign-ups"
          />
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <RecordCard record={data?.record ?? null} />
          <ResultSplitCard split={data?.split ?? null} games={data?.stats.games ?? null} />
        </div>
      </section>

      {/* Recent games */}
      <section aria-label="Recent games" className="mb-8">
        <SectionHeader
          title="Recent games"
          description="Newest entries in your library."
          actions={
            <Button asChild variant="ghost" size="sm" className="gap-1 text-muted-foreground">
              <Link href="/games">
                View all
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          }
          className="mb-3"
        />
        {data && data.recentGames.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {data.recentGames.map((game) => (
              <li key={game.id}>
                <Link
                  href={`/games/${game.id}`}
                  className="panel panel-hover group flex items-center gap-3 rounded-xl px-4 py-3"
                >
                  <ResultChip result={game.result} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {game.white} <span className="text-dim">vs</span> {game.black}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {game.opening ?? "Opening not tagged"}
                      {" · "}
                      {game.totalMoves} move{game.totalMoves === 1 ? "" : "s"}
                      {game.timeControl ? ` · ${game.timeControl}` : ""}
                    </p>
                  </div>
                  <span className="hidden font-mono text-xs tabular-nums text-dim sm:inline">
                    {game.date}
                  </span>
                  <AnalysisChip status={game.analysisStatus} />
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Library}
            title={emptyLibrary ? "Your library is empty" : "No games yet"}
            description={
              emptyLibrary
                ? "Import a PGN to start your personal chess library — everything you save stays scoped to this browser or account."
                : "Games you import or save will appear here."
            }
            action={
              <Button asChild size="sm">
                <Link href="/import">
                  <FileInput className="size-3.5" aria-hidden="true" />
                  Import a PGN
                </Link>
              </Button>
            }
          />
        )}
      </section>

      {/* Bottom row: analysed activity + getting started / quick links */}
      <section aria-label="Activity and shortcuts" className="grid gap-4 lg:grid-cols-2">
        <div className="panel rounded-2xl p-4">
          <SectionHeader
            title="Recently analysed"
            actions={
              <Button asChild variant="ghost" size="sm" className="gap-1 text-muted-foreground">
                <Link href="/analysis">
                  Open
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            }
            className="mb-3"
          />
          {data && data.recentAnalyses.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {data.recentAnalyses.map((entry) => (
                <li key={entry.id}>
                  <Link
                    href={`/games/${entry.id}`}
                    className="flex items-center gap-3 rounded-xl border border-border/80 bg-surface-sunken/70 px-3 py-2.5 transition-colors hover:border-primary/45 hover:bg-secondary/45"
                  >
                    <BrainCircuit
                      className="size-4 shrink-0 text-primary"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{entry.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.engine} · depth {entry.depth} ·{" "}
                        <span className="font-mono tabular-nums">
                          {entry.whiteAccuracy}–{entry.blackAccuracy}
                        </span>{" "}
                        accuracy
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-dim">
                      {entry.date}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              Run an analysis from the Analysis page and it will appear here.
            </p>
          )}
        </div>

        <div className="panel rounded-2xl p-4">
          <SectionHeader title={emptyLibrary ? "Get started" : "Quick access"} className="mb-3" />
          <ul className="flex flex-col gap-2">
            {(
              emptyLibrary
                ? [
                    {
                      href: "/import",
                      icon: FileInput,
                      title: "Import your first PGN",
                      text: "Paste a game or drop a .pgn file.",
                    },
                    {
                      href: "/play",
                      icon: Swords,
                      title: "Play on the board",
                      text: "Every rule, promotion and draw rule works.",
                    },
                    {
                      href: "/analysis",
                      icon: BrainCircuit,
                      title: "Analyse with Stockfish",
                      text: "Real engine evaluations, classified moves.",
                    },
                  ]
                : [
                    {
                      href: "/multiplayer",
                      icon: Users,
                      title: "Multiplayer",
                      text: "Invite a friend to a private game.",
                    },
                    {
                      href: "/board-studio",
                      icon: Palette,
                      title: "Board Studio",
                      text: "Themes, piece sets and colours.",
                    },
                    {
                      href: "/settings",
                      icon: Target,
                      title: "Settings",
                      text: "Board, sound and appearance.",
                    },
                  ]
            ).map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="group flex items-center gap-3 rounded-xl border border-border/80 bg-surface-sunken/70 px-3 py-2.5 transition-colors hover:border-primary/45 hover:bg-secondary/45"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary text-muted-foreground transition-colors group-hover:border-primary/30 group-hover:text-primary">
                    <item.icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{item.text}</p>
                  </div>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-dim transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </PageContainer>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Library;
  label: string;
  value: number | null;
  hint: string;
}) {
  return (
    <div className="panel panel-hover rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-dim">
          {label}
        </p>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary/60 text-primary">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums leading-none tracking-tight">
        {value === null ? <span className="text-dim">—</span> : value}
      </p>
      <p className="mt-2 truncate text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function RecordCard({ record }: { record: RecordStats | null }) {
  const played = record?.played ?? 0;
  const winRate =
    record && record.played > 0
      ? Math.round((record.wins / record.played) * 100)
      : null;

  return (
    <div className="panel rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dim">
          Your record · Multiplayer
        </p>
        <Trophy className="size-4 text-primary/80" aria-hidden="true" />
      </div>
      {played > 0 && record ? (
        <>
          <div className="mt-3 flex items-end gap-5">
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none text-success">
                {record.wins}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Wins</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">
                {record.draws}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Draws</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none text-destructive">
                {record.losses}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Losses</p>
            </div>
            <div className="ml-auto text-right">
              <p className="text-2xl font-semibold tabular-nums leading-none text-primary">
                {winRate}%
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Win rate</p>
            </div>
          </div>
          {/* Outcome distribution bar — widths derived from the counts above. */}
          <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-secondary">
            <span
              className="bg-primary"
              style={{ width: `${(record.wins / record.played) * 100}%` }}
            />
            <span
              className="bg-dim/60"
              style={{ width: `${(record.draws / record.played) * 100}%` }}
            />
            <span
              className="bg-destructive"
              style={{ width: `${(record.losses / record.played) * 100}%` }}
            />
          </div>
        </>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Finished private matches you are seated in will tally here — wins,
          draws, losses and win rate, computed from the stored results.
        </p>
      )}
    </div>
  );
}

function ResultSplitCard({
  split,
  games,
}: {
  split: ResultSplit | null;
  games: number | null;
}) {
  const total = split ? split.white + split.black + split.draws + split.unfinished : 0;
  return (
    <div className="panel rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dim">
          Library results
        </p>
        <Target className="size-4 text-primary/80" aria-hidden="true" />
      </div>
      {split && total > 0 ? (
        <>
          <div className="mt-3 flex items-end gap-5">
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">
                {split.white}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">1-0 · White wins</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">
                {split.draws}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Draws</p>
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums leading-none">
                {split.black}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">0-1 · Black wins</p>
            </div>
            {split.unfinished > 0 ? (
              <div>
                <p className="text-2xl font-semibold tabular-nums leading-none text-dim">
                  {split.unfinished}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">Unfinished</p>
              </div>
            ) : null}
          </div>
          <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-secondary">
            <span
              className="bg-[#e6ebe2]"
              style={{ width: `${(split.white / total) * 100}%` }}
            />
            <span
              className="bg-dim/50"
              style={{ width: `${(split.draws / total) * 100}%` }}
            />
            <span
              className="bg-[#20261f] ring-1 ring-border"
              style={{ width: `${(split.black / total) * 100}%` }}
            />
            <span
              className="bg-warning/70"
              style={{ width: `${(split.unfinished / total) * 100}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Result distribution across {games ?? total} stored game
            {(games ?? total) === 1 ? "" : "s"} — not attributed to a player.
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Once games are stored, their results break down here as 1-0, 0-1,
          draws and unfinished — read live from the database.
        </p>
      )}
    </div>
  );
}

function ResultChip({ result }: { result: GameDocument["result"] }) {
  const style =
    result === "1-0"
      ? "border-border bg-secondary text-foreground"
      : result === "0-1"
        ? "border-border bg-secondary text-foreground"
        : result === "1/2-1/2"
          ? "text-muted-foreground"
          : "text-dim";
  return (
    <span
      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums ${style}`}
    >
      {result}
    </span>
  );
}

function AnalysisChip({ status }: { status: GameDocument["analysisStatus"] }) {
  if (status === "complete") {
    return (
      <span className="hidden shrink-0 rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success sm:inline">
        Analysed
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="hidden shrink-0 rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive sm:inline">
        Failed
      </span>
    );
  }
  if (status === "queued" || status === "analysing") {
    return (
      <span className="hidden shrink-0 rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-medium text-warning sm:inline">
        Analysing
      </span>
    );
  }
  return (
    <span className="hidden shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-dim sm:inline">
      Not analysed
    </span>
  );
}
