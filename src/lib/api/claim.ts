import { BoardTheme } from "@/models/BoardTheme";
import { Game } from "@/models/Game";
import { GameAnalysis } from "@/models/GameAnalysis";
import { MultiplayerGame } from "@/models/MultiplayerGame";
import { User } from "@/models/User";
import { UserSettings } from "@/models/UserSettings";

/**
 * Anonymous → account data migration (Phase 5, D12).
 *
 * Before accounts existed, every saved row was keyed on the random
 * `chessverse_owner` cookie (D10). When the same browser signs in, this
 * routine re-keys that data onto the account id — idempotently, so running
 * it twice (double-click, retry after a flaky network) never duplicates or
 * loses anything:
 *
 * - `Game`: copied per document. The compound unique `(ownerId, contentHash)`
 *   index means an identical PGN already in the account is a *merge*: the
 *   account copy wins and the anonymous copy (plus its analyses) is deleted.
 *   Analyses of a copied game are re-pointed to the new game id.
 * - `GameAnalysis`: bulk re-keyed; rows whose game was merged away are
 *   deleted first so no analysis points at a removed game.
 * - `MultiplayerGame`: `hostId` and both player ids re-keyed.
 * - `UserSettings` / `BoardTheme`: one document per user / per theme name —
 *   when the account already has its own copy, the account's copy wins and
 *   the anonymous one is discarded.
 *
 * Every successful run records the cookie id in `User.claimedOwnerIds` so a
 * repeat call short-circuits before touching any data.
 */

export interface ClaimSummary {
  alreadyClaimed: boolean;
  gamesMoved: number;
  gamesMerged: number;
  analysesMoved: number;
  multiplayerGamesMoved: number;
  settingsMerged: boolean;
  boardThemesMoved: number;
}

function emptySummary(): ClaimSummary {
  return {
    alreadyClaimed: false,
    gamesMoved: 0,
    gamesMerged: 0,
    analysesMoved: 0,
    multiplayerGamesMoved: 0,
    settingsMerged: false,
    boardThemesMoved: 0,
  };
}

export async function claimAnonymousData(
  accountId: string,
  anonymousId: string,
): Promise<ClaimSummary> {
  const summary = emptySummary();

  const account = await User.findById(accountId)
    .select("claimedOwnerIds")
    .lean();
  if (!account) {
    throw new Error("The signed-in account no longer exists.");
  }
  if ((account.claimedOwnerIds ?? []).includes(anonymousId)) {
    return { ...summary, alreadyClaimed: true };
  }

  // --- Games: copy per document, merge on (ownerId, contentHash) clashes. --
  const anonymousGames = await Game.find({ ownerId: anonymousId }).lean();
  const copiedGameIds: string[] = [];
  for (const game of anonymousGames) {
    // Destructure the identity away: the copy must get a fresh _id.
    const { _id, ...rest } = game;
    const anonymousGameId = String(_id);
    const existing = await Game.findOne({
      ownerId: accountId,
      contentHash: game.contentHash,
    })
      .select("_id")
      .lean();

    if (existing) {
      // The account already holds this exact PGN: keep the account copy,
      // drop the anonymous copy and any analyses that pointed at it.
      await GameAnalysis.deleteMany({ gameId: anonymousGameId });
      await Game.deleteOne({ _id });
      summary.gamesMerged += 1;
      continue;
    }

    const copied = await Game.create({ ...rest, ownerId: accountId });
    // The copy gets a new _id, so its analyses must follow it.
    await GameAnalysis.updateMany(
      { gameId: anonymousGameId, userId: anonymousId },
      { $set: { gameId: String(copied._id), userId: accountId } },
    );
    copiedGameIds.push(anonymousGameId);
    summary.gamesMoved += 1;
  }
  if (copiedGameIds.length > 0) {
    await Game.deleteMany({ _id: { $in: copiedGameIds } });
  }

  // Analyses left whose games no longer exist under either owner: re-key
  // them rather than drop them — they are still the account's data.
  const leftoverAnalyses = await GameAnalysis.updateMany(
    { userId: anonymousId },
    { $set: { userId: accountId } },
  );
  summary.analysesMoved += leftoverAnalyses.modifiedCount;

  // --- Multiplayer games: host and both player slots. ---------------------
  const multiplayerGames = await MultiplayerGame.find({
    $or: [
      { hostId: anonymousId },
      { "whitePlayer.id": anonymousId },
      { "blackPlayer.id": anonymousId },
    ],
  })
    .select("_id")
    .lean();
  if (multiplayerGames.length > 0) {
    const ids = multiplayerGames.map((game) => game._id);
    await MultiplayerGame.updateMany(
      { _id: { $in: ids }, hostId: anonymousId },
      { $set: { hostId: accountId } },
    );
    await MultiplayerGame.updateMany(
      { _id: { $in: ids }, "whitePlayer.id": anonymousId },
      { $set: { "whitePlayer.id": accountId } },
    );
    await MultiplayerGame.updateMany(
      { _id: { $in: ids }, "blackPlayer.id": anonymousId },
      { $set: { "blackPlayer.id": accountId } },
    );
    summary.multiplayerGamesMoved = multiplayerGames.length;
  }

  // --- Settings: the account's copy wins when both exist. ------------------
  const anonymousSettings = await UserSettings.findOne({
    userId: anonymousId,
  }).lean();
  if (anonymousSettings) {
    const accountHasSettings = await UserSettings.exists({ userId: accountId });
    if (accountHasSettings) {
      await UserSettings.deleteOne({ userId: anonymousId });
    } else {
      await UserSettings.updateOne(
        { userId: anonymousId },
        { $set: { userId: accountId } },
      );
      summary.settingsMerged = true;
    }
  }

  // --- Custom board themes: unique per (userId, themeName). ----------------
  const anonymousThemes = await BoardTheme.find({ userId: anonymousId }).lean();
  for (const theme of anonymousThemes) {
    const clash = await BoardTheme.exists({
      userId: accountId,
      themeName: theme.themeName,
    });
    if (clash) {
      await BoardTheme.deleteOne({ _id: theme._id });
    } else {
      await BoardTheme.updateOne(
        { _id: theme._id },
        { $set: { userId: accountId } },
      );
      summary.boardThemesMoved += 1;
    }
  }

  // --- Idempotency marker (runs last: a crash retries the whole merge). ----
  await User.updateOne(
    { _id: accountId },
    { $addToSet: { claimedOwnerIds: anonymousId } },
  );

  return summary;
}
