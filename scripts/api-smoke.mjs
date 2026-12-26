/**
 * API smoke test for the Phase 3 games endpoints.
 *
 * Run with the dev server up and `MONGODB_URI` set:
 *
 *     node scripts/api-smoke.mjs
 *
 * It imports games with generated (but real, legal) PGNs, exercises dedupe,
 * pagination, filters, ownership isolation and deletion, then **removes every
 * game it created**, so it leaves the database as it found it. Nothing is
 * mocked: every assertion is made against the running HTTP API.
 */

import { Chess } from "chess.js";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const GAME_COUNT = 25;

const results = [];
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Deterministic LCG so the generated games are stable across runs. */
function makeRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A real, legal game: random legal moves until the game ends or 40 plies. */
function makeGame(seed, white, black) {
  const chess = new Chess();
  const random = makeRandom(seed);
  let guard = 0;
  while (!chess.isGameOver() && chess.history().length < 40 && guard++ < 200) {
    const legal = chess.moves();
    chess.move(legal[Math.floor(random() * legal.length)]);
  }
  chess.setHeader("Event", "API Smoke Test");
  chess.setHeader("Site", "ChessVerse");
  chess.setHeader("Date", "2024.06.15");
  chess.setHeader("White", white);
  chess.setHeader("Black", black);
  chess.setHeader("Round", String(seed));
  return chess.pgn();
}

/** Two real games plus one deliberately broken chunk. */
function makeBatch() {
  const games = [];
  for (let i = 0; i < GAME_COUNT; i++) {
    games.push(makeGame(i + 1, `Smoke White ${i + 1}`, `Smoke Black ${i + 1}`));
  }
  games.push(
    [
      '[Event "Broken Game"]',
      '[White "Nobody"]',
      '[Black "Nothing"]',
      '[Result "*"]',
      "",
      "1. e4 e5 2. Qxy9 *",
    ].join("\n"),
  );
  return games.join("\n\n");
}

/** Minimal cookie jar — the owner id is an httpOnly cookie set by the API. */
function makeClient() {
  const jar = new Map();
  return async function call(path, { method = "GET", body } = {}) {
    const headers = {};
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(";");
      const idx = pair.indexOf("=");
      jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    let json = null;
    try {
      json = await response.json();
    } catch {
      /* non-JSON body */
    }
    return { status: response.status, json, jar };
  };
}

const api = makeClient();
const stranger = makeClient(); // separate cookie jar = a different browser

const batch = makeBatch();
const created = [];

try {
  // 1. Empty library before anything has been saved on this "device".
  const before = await api("/api/games");
  check("GET /api/games starts empty", before.status === 200 && before.json?.total === 0, `status ${before.status}`);

  // 2. Import: 25 legal games + 1 broken chunk.
  const imported = await api("/api/games", { method: "POST", body: { pgn: batch } });
  check(
    "POST /api/games imports the batch",
    imported.status === 201 &&
      imported.json?.imported === GAME_COUNT &&
      imported.json?.failed === 1,
    `status ${imported.status}, imported ${imported.json?.imported}, failed ${imported.json?.failed}`,
  );
  check("server mints the owner cookie", [...imported.jar.keys()].includes("chessverse_owner"));
  created.push(...(imported.json?.games ?? []).map((g) => g.id));
  check("one id per stored game", created.length === GAME_COUNT, `${created.length} ids`);

  // 3. Duplicate detection: the identical batch again.
  const again = await api("/api/games", { method: "POST", body: { pgn: batch } });
  check(
    "re-importing the same PGN stores nothing",
    again.status === 200 && again.json?.imported === 0 && again.json?.duplicates === GAME_COUNT,
    `status ${again.status}, imported ${again.json?.imported}, duplicates ${again.json?.duplicates}`,
  );

  // 4. Pagination: 25 games, default limit 20.
  const page1 = await api("/api/games");
  check(
    "page 1 holds 20 of 25",
    page1.json?.total === GAME_COUNT && page1.json?.games?.length === 20,
    `total ${page1.json?.total}, rows ${page1.json?.games?.length}`,
  );
  const page2 = await api("/api/games?page=2");
  check(
    "page 2 holds the remaining 5",
    page2.json?.games?.length === 5 && page2.json?.page === 2,
    `rows ${page2.json?.games?.length}, page ${page2.json?.page}`,
  );

  // 5. Search and result filters.
  const search = await api("/api/games?q=Smoke White 7");
  check(
    "search narrows to the matching player",
    search.json?.total === 1 && search.json?.games?.[0]?.white === "Smoke White 7",
    `total ${search.json?.total}`,
  );
  const unfinished = await api("/api/games?result=%2A");
  check("result filter reads the stored result", unfinished.json?.total === GAME_COUNT, `total ${unfinished.json?.total}`);
  const decisive = await api("/api/games?result=1-0");
  check("result filter excludes other results", decisive.json?.total === 0, `total ${decisive.json?.total}`);

  // 6. A second, decisive game — played by hand so the result is honest.
  const ruy = await api("/api/games", {
    method: "POST",
    body: {
      pgn: [
        '[Event "Hand Played"]',
        '[White "Ruy Player"]',
        '[Black "Lopez Player"]',
        '[Date "2024.05.12"]',
        '[Result "1-0"]',
        "",
        "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0",
      ].join("\n"),
    },
  });
  check("single game import returns 201", ruy.status === 201 && ruy.json?.imported === 1, `status ${ruy.status}`);
  const ruyId = ruy.json?.games?.[0]?.id;
  if (ruyId) created.push(ruyId);
  const decisive2 = await api("/api/games?result=1-0");
  check("1-0 filter finds the decisive game", decisive2.json?.total === 1, `total ${decisive2.json?.total}`);

  // 7. Reading one game, and the ownership boundary.
  const one = await api(`/api/games/${created[0]}`);
  check(
    "GET /api/games/[id] returns the stored PGN",
    one.status === 200 && typeof one.json?.game?.pgn === "string" && one.json.game.pgn.includes("[Event"),
    `status ${one.status}`,
  );
  const badId = await api("/api/games/not-a-real-id");
  check("malformed id is 404, not a crash", badId.status === 404, `status ${badId.status}`);
  const missing = await api("/api/games/000000000000000000000000");
  check("unknown id is 404", missing.status === 404, `status ${missing.status}`);
  const strangerRead = await stranger(`/api/games/${created[0]}`);
  check("another browser cannot read the game", strangerRead.status === 404, `status ${strangerRead.status}`);
  const strangerList = await stranger("/api/games");
  check("another browser sees an empty library", strangerList.json?.total === 0, `total ${strangerList.json?.total}`);

  // 8. Validation: the server must reject bad input before touching Mongo.
  const empty = await api("/api/games", { method: "POST", body: {} });
  check("missing pgn is 400", empty.status === 400, `status ${empty.status}`);
  const junk = await api("/api/games", { method: "POST", body: { pgn: "not a pgn at all" } });
  check("unparseable pgn is 400", junk.status === 400, `status ${junk.status}`);
  const badQuery = await api("/api/games?page=abc");
  check("bad query falls back to defaults", badQuery.status === 200, `status ${badQuery.status}`);
} finally {
  // 9. Clean up everything this run created, then prove it is gone.
  let deleted = 0;
  for (const id of created) {
    const res = await api(`/api/games/${id}`, { method: "DELETE" });
    if (res.status === 200) deleted++;
  }
  const after = await api("/api/games");
  check(
    `cleanup removed every game this run created (${deleted}/${created.length})`,
    deleted === created.length && after.json?.total === 0,
    `deleted ${deleted}, library now ${after.json?.total}`,
  );
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length > 0) {
  console.log("failed:", failed.map((f) => f.name).join(" | "));
  process.exitCode = 1;
}
