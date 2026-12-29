import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Chess } from "chess.js";
import { MultiplayerGame } from "@/models/MultiplayerGame";
import type { MultiplayerGameDocument } from "@/models/MultiplayerGame";
import { resolveHostColor } from "@/lib/multiplayer/sides";
import type { MoveColor } from "@/lib/multiplayer/gameState";
import { initialClock } from "@/lib/multiplayer/timeControls";
import type { CreateGameInput } from "@/lib/validation/multiplayer";

/**
 * Multiplayer REST logic (Phase 5, D12).
 *
 * Pure server module: no `next/headers`, no Auth.js — the socket server
 * imports the token helpers from here as well. Ownership/authorization is
 * decided by the route handlers and the socket handshake; this layer only
 * reads and writes documents.
 *
 * Single-writer rule: creation happens over REST (before any socket can
 * exist), and **every mutation after creation happens in the socket
 * process**. These helpers therefore never update a game — they create and
 * read only, so REST can never race the live server for a position.
 */

/** Wire-safe game summary for lobby lists (no token hash, no ids of others). */
export interface MultiplayerSummary {
  roomId: string;
  status: MultiplayerGameDocument["status"];
  result?: MultiplayerGameDocument["result"];
  timeControl: string;
  whiteName: string | null;
  blackName: string | null;
  moveSequence: number;
  createdAt: string;
  updatedAt: string;
}

/** SHA-256 of a raw invitation token — the only form ever persisted. */
export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Deterministic id for the guest seat, derived from the raw invite token.
 *
 * Guests have no account, but the seat must still have a stable owner so
 * (a) `blackPlayer.id` is meaningful and (b) the same person reconnecting
 * with the same link resumes their seat instead of being locked out. It is
 * derived, never stored alongside the raw token — the raw token exists only
 * in the invite link the host shares.
 */
export function guestIdFromToken(rawToken: string): string {
  return `guest:${hashInviteToken(rawToken).slice(0, 16)}`;
}

/** Mint a fresh room id (UUID v4) and its raw invitation token. */
export function mintRoomCredentials(): {
  roomId: string;
  inviteToken: string;
} {
  return {
    roomId: randomUUID(),
    inviteToken: randomBytes(32).toString("hex"),
  };
}

/**
 * Create a waiting game (D12, D23). The host picks White, Black or Random at
 * creation; the resolved colour fills that seat immediately and the opposite
 * seat stays empty until `game:join` over the socket. `random` is decided
 * server-side from a fresh crypto byte so the client cannot predict or force
 * a side. The clock starts ticking only when the game becomes `active` (the
 * guest joined), so a waiting game never burns the host's time.
 */
export async function createMultiplayerGame(
  hostId: string,
  hostName: string,
  input: CreateGameInput,
): Promise<{ roomId: string; inviteToken: string; hostColor: MoveColor }> {
  const { roomId, inviteToken } = mintRoomCredentials();
  const chess = new Chess(); // standard start position — server-generated
  const randomBit = randomBytes(1)[0] & 1;
  const hostColor = resolveHostColor(input.sidePreference, randomBit);
  const host = { id: hostId, name: hostName };

  await MultiplayerGame.create({
    roomId,
    invitationTokenHash: hashInviteToken(inviteToken),
    hostId,
    whitePlayer: hostColor === "w" ? host : null,
    blackPlayer: hostColor === "b" ? host : null,
    sidePreference: input.sidePreference,
    currentFen: chess.fen(),
    pgn: "",
    moves: [],
    timeControl: input.timeControl,
    clockState: initialClock(input.timeControl),
    status: "waiting",
    moveSequence: 0,
    liveEvaluationEnabled: input.liveEvaluationEnabled,
    liveEvaluationConsent: {},
  });

  return { roomId, inviteToken, hostColor };
}

function toSummary(doc: MultiplayerGameDocument): MultiplayerSummary {
  return {
    roomId: doc.roomId,
    status: doc.status,
    result: doc.result,
    timeControl: doc.timeControl,
    whiteName: doc.whitePlayer?.name ?? null,
    blackName: doc.blackPlayer?.name ?? null,
    moveSequence: doc.moveSequence,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

/**
 * Games the given account hosts or plays in, newest first. Scoped strictly
 * to the owner — never a global list (shared cluster, D10).
 */
export async function listMultiplayerGamesForOwner(
  ownerId: string,
  limit = 10,
): Promise<MultiplayerSummary[]> {
  const docs = await MultiplayerGame.find({
    $or: [{ hostId: ownerId }, { "whitePlayer.id": ownerId }, { "blackPlayer.id": ownerId }],
  })
    .sort({ updatedAt: -1 })
    .limit(limit)
    .lean();
  return docs.map((doc) => toSummary(doc as unknown as MultiplayerGameDocument));
}

/**
 * Whether a viewer may see this game: the host, either seated player, or
 * a holder of the raw invitation token (guest join link).
 */
export function canViewGame(
  doc: MultiplayerGameDocument,
  viewerId: string | null,
  inviteToken: string | null,
): boolean {
  if (viewerId) {
    if (viewerId === doc.hostId) return true;
    if (doc.whitePlayer && viewerId === doc.whitePlayer.id) return true;
    if (doc.blackPlayer && viewerId === doc.blackPlayer.id) return true;
  }
  if (inviteToken && inviteToken.length === 64) {
    return hashInviteToken(inviteToken) === doc.invitationTokenHash;
  }
  return false;
}

/**
 * Read one game for an authorized viewer, or `null` when it does not exist.
 * Throws when the document exists but its stored moves no longer replay —
 * corruption must surface loudly instead of serving a bogus position.
 */
export async function getGameForViewer(
  roomId: string,
  viewerId: string | null,
  inviteToken: string | null,
): Promise<MultiplayerGameDocument | null> {
  const doc = await MultiplayerGame.findOne({ roomId }).lean();
  if (!doc) return null;
  const asDoc = doc as unknown as MultiplayerGameDocument;
  if (!canViewGame(asDoc, viewerId, inviteToken)) return null;
  // Validate replayability up front so callers can trust the moves array.
  const chess = new Chess(asDoc.initialFen ?? undefined);
  for (const move of asDoc.moves) chess.move(move.san);
  return asDoc;
}
