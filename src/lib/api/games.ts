import type { QueryFilter } from "mongoose";
import { Game, type AnalysisStatus, type GameDocument, type GameSource } from "@/models/Game";
import { GameAnalysis } from "@/models/GameAnalysis";
import { parsePgn, type PgnGame } from "@/lib/chess/pgn";
import { contentHash } from "@/lib/hash";
import type { ListGamesQuery } from "@/lib/validation/games";
import type { GameResult } from "@/lib/chess/game";

/**
 * Game library data access.
 *
 * Every function takes an `ownerId` and filters on it — there is no code path
 * that reads or writes a game without an owner, so one user's library can
 * never surface another's. Route handlers and server pages both call into
 * this module so the query logic exists once.
 */

/** Shape returned by `Model.find(...).lean()`. */
export interface GameRecord {
  _id: unknown;
  ownerId: string;
  whitePlayer: string;
  blackPlayer: string;
  source: GameSource;
  pgn: string;
  initialFen?: string;
  finalFen?: string;
  result: GameResult;
  event?: string;
  opening?: string;
  date?: Date;
  timeControl?: string;
  totalMoves: number;
  analysisStatus: AnalysisStatus;
  contentHash: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Row shape used by the library UI and API responses. */
export interface GameSummary {
  id: string;
  white: string;
  black: string;
  result: GameResult;
  event?: string;
  opening?: string;
  /** ISO date (`YYYY-MM-DD`) from the PGN `[Date]` tag, when valid. */
  date?: string;
  totalMoves: number;
  source: GameSource;
  analysisStatus: AnalysisStatus;
  importedAt: string;
}

export interface ImportOutcome {
  imported: number;
  duplicates: number;
  failed: number;
  errors: Array<{ index: number; message: string }>;
  games: GameSummary[];
}

/** MongoDB ObjectId hex string — used to reject malformed ids before a query. */
const OBJECT_ID = /^[0-9a-f]{24}$/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Parse a PGN `[Date "2024.05.12"]` tag into a real Date.
 *
 * Returns `undefined` for partial dates such as `2024.??.??`, which PGN
 * allows and which we refuse to invent a day for.
 */
function parsePgnDate(value: string | undefined): Date | undefined {
  const match = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function formatDateOnly(date: Date | undefined): string | undefined {
  if (!date || Number.isNaN(date.getTime())) return undefined;
  const y = date.getUTCFullYear().toString().padStart(4, "0");
  const m = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const d = date.getUTCDate().toString().padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function serializeGame(doc: GameRecord): GameSummary {
  return {
    id: String(doc._id),
    white: doc.whitePlayer,
    black: doc.blackPlayer,
    result: doc.result,
    event: doc.event,
    opening: doc.opening,
    date: formatDateOnly(doc.date),
    totalMoves: doc.totalMoves,
    source: doc.source,
    analysisStatus: doc.analysisStatus,
    importedAt: doc.createdAt.toISOString(),
  };
}

interface InsertedLike {
  insertedDocs?: unknown[];
  writeErrors?: Array<{ code?: number; err?: { code?: number } }>;
}

function isDuplicateOnlyError(error: unknown): { duplicates: number; docs: GameRecord[] } | null {
  const err = error as InsertedLike & { code?: number };
  const writeErrors = err?.writeErrors ?? [];
  if (writeErrors.length === 0) return null;
  const allDuplicates = writeErrors.every((e) => (e.code ?? e.err?.code) === 11000);
  if (!allDuplicates) return null;
  const docs = (err.insertedDocs ?? []) as GameRecord[];
  return { duplicates: writeErrors.length, docs };
}

/**
 * Parse a PGN document and store every game the owner does not already have.
 *
 * Duplicates are detected twice: once up front with a `contentHash` lookup,
 * and again by the unique `(ownerId, contentHash)` index, so two simultaneous
 * imports of the same file cannot both win the race.
 */
export async function importPgnForOwner(
  ownerId: string,
  pgn: string,
): Promise<ImportOutcome> {
  const { games: parsed, errors } = parsePgn(pgn);

  const records = parsed.map((game) => toRecord(ownerId, game));

  const existing = await Game.find({
    ownerId,
    contentHash: { $in: records.map((r) => r.contentHash) },
  })
    .select("contentHash")
    .lean();

  const known = new Set(existing.map((doc) => String(doc.contentHash)));
  const fresh = records.filter((record) => !known.has(record.contentHash));
  let duplicates = records.length - fresh.length;

  let stored: GameRecord[] = [];
  if (fresh.length > 0) {
    try {
      stored = (await Game.insertMany(fresh, { ordered: false })) as unknown as GameRecord[];
    } catch (error) {
      const resolved = isDuplicateOnlyError(error);
      if (!resolved) throw error;
      duplicates += resolved.duplicates;
      stored = resolved.docs;
    }
  }

  return {
    imported: stored.length,
    duplicates,
    failed: errors.length,
    errors,
    games: stored.map(serializeGame),
  };
}

function toRecord(ownerId: string, game: PgnGame) {
  return {
    ownerId,
    whitePlayer: game.whitePlayer,
    blackPlayer: game.blackPlayer,
    source: "import" as const,
    pgn: game.pgn,
    initialFen: game.initialFen,
    finalFen: game.finalFen,
    result: game.result,
    event: game.event,
    opening: game.opening,
    date: parsePgnDate(game.date),
    timeControl: game.timeControl,
    totalMoves: game.totalMoves,
    analysisStatus: "unanalysed" as const,
    contentHash: contentHash(game.pgn),
  };
}

export interface ListGamesResult {
  games: GameSummary[];
  total: number;
  page: number;
  limit: number;
}

/** Newest-first page of one owner's library, optionally filtered. */
export async function listGamesForOwner(
  ownerId: string,
  query: ListGamesQuery,
): Promise<ListGamesResult> {
  const { q, result, limit = 20, page = 1 } = query;

  const filter: QueryFilter<GameDocument> = { ownerId };
  if (result) filter.result = result;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [
      { whitePlayer: pattern },
      { blackPlayer: pattern },
      { opening: pattern },
      { event: pattern },
    ];
  }

  const skip = (page - 1) * limit;

  const [docs, total] = await Promise.all([
    Game.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Game.countDocuments(filter),
  ]);

  return {
    games: (docs as unknown as GameRecord[]).map(serializeGame),
    total,
    page,
    limit,
  };
}

/** One game belonging to the owner, or `null`. */
export async function getGameForOwner(
  ownerId: string,
  id: string,
): Promise<GameRecord | null> {
  if (!OBJECT_ID.test(id)) return null;
  const doc = await Game.findOne({ _id: id, ownerId }).lean();
  return (doc as unknown as GameRecord | null) ?? null;
}

/**
 * Delete one game belonging to the owner, together with its stored analyses.
 * Returns false when not found.
 *
 * The analysis goes first: an analysis without its game is dead data that no
 * page can honestly show, while a game without an analysis is simply
 * re-analysable. Both writes are scoped to the owner (D10).
 */
export async function deleteGameForOwner(ownerId: string, id: string): Promise<boolean> {
  if (!OBJECT_ID.test(id)) return false;
  await GameAnalysis.deleteMany({ gameId: id, userId: ownerId });
  const result = await Game.deleteOne({ _id: id, ownerId });
  return result.deletedCount === 1;
}
