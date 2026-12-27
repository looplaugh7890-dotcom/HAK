/**
 * Direct links into `/analysis` that start the Stockfish run automatically.
 *
 * Small PGNs travel in the query string so the link works from any page.
 * Very long PGNs are parked in this tab's `sessionStorage` under a short
 * marker param instead, so the URL never exceeds server/proxy limits.
 */

export const ANALYSIS_PGN_STORAGE_KEY = "hak_analysis_pgn";
/** PGNs longer than this are handed over through sessionStorage. */
const URL_PGN_LIMIT = 3500;

/** Link to a library game (saved analyses remain available for it). */
export function analysisGameHref(gameId: string): string {
  return `/analysis?gameId=${encodeURIComponent(gameId)}&auto=1`;
}

/** Link to an ad-hoc PGN (local Play, multiplayer room, pasted text). */
export function analysisPgnHref(pgn: string): string {
  if (typeof window !== "undefined" && pgn.length > URL_PGN_LIMIT) {
    try {
      window.sessionStorage.setItem(ANALYSIS_PGN_STORAGE_KEY, pgn);
      return "/analysis?storedPgn=1&auto=1";
    } catch {
      // Storage unavailable (private mode/quota): fall back to the URL.
    }
  }
  return `/analysis?pgn=${encodeURIComponent(pgn)}&auto=1`;
}
