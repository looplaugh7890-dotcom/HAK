# Architectural decisions

Short ADR-style records for ChessVerse. Each entry states the decision, the
alternatives considered, and the reason. Anything that is *not yet done* is
marked as such — this file never describes planned work as if it shipped.

---

## D1 — Package selection and licensing

| Package | Version | License | Status |
| --- | --- | --- | --- |
| `chess.js` | 1.4.0 | BSD-2-Clause | used for every rule: legality, check/checkmate/stalemate/draw, SAN, FEN, PGN |
| `react-chessboard` | 5.12.4 | MIT | used for rendering and input only; it never decides whether a move is legal |
| `chessground` | — | GPL-3.0 | **rejected** — copyleft would have contaminated the app's own licence |
| `stockfish` (npm) | 19.0.2 | GPL-3.0 | **accepted under conditions, see D2/D11** — installed; files copied to `public/engine/` by `npm run engine` |
| `cn` | 0.5.2 | MIT | official shadcn utility |
| `zustand`, `zod`, `mongoose`, `framer-motion`, `lucide-react` | — | MIT / Apache-2.0 | permissive |

Licence versions were read from the registry (`npm view <pkg> license`) rather
than assumed.

### Why `react-chessboard`

- MIT licensed, so it can be bundled with the app's own MIT code without
  attribution obligations beyond the licence text.
- It is a *view*: it takes a FEN, renders squares and pieces, and reports
  drops/clicks. All legality is supplied by `chess.js` through the game store,
  so there is exactly one rules engine in the product.
- It supports custom piece renderers (needed for the original artwork, D3),
  square styles, arrows and board orientation.

### Why not `chessground`

`chessground` is GPL-3.0. Linking it into the application would make the
combined work a derived work under GPL, which is incompatible with the
permissive licensing requirement of this project.

---

## D2 — Stockfish (GPL-3.0) is used as a separate, unmodified work

Stockfish is the strongest permissively-usable engine available, but it is
GPL-3.0. The decision:

1. Stockfish is loaded **unmodified** into a Web Worker from the official
   `stockfish` npm build (or an official prebuilt WASM binary).
2. The application talks to it **only through the UCI protocol** over
   `postMessage` — the standard "separate process" boundary. No Stockfish
   source is compiled into, imported by, or linked with application code.
3. The application's own code remains MIT. Under the ordinary reading of the
   GPL's aggregation clauses, an unmodified program invoked as a separate
   work over a documented IPC protocol is not a derivative of that program.
4. **Obligation:** the app must ship, or point users to, the Corresponding
   Source of Stockfish (the `stockfish` npm package and its upstream
   repository `https://github.com/official-stockfish/stockfish`). This is
   satisfied (Phase 4, D11) by shipping `public/engine/Copying.txt` (the
   GPL-3.0 text) and `public/engine/SOURCE.md` (the Corresponding Source
   pointer) as static files served by the app, and linking both from the
   in-app analysis panel and from `README.md`.
5. Nothing in the app may *pretend* to be Stockfish: evaluation numbers,
   depth and best moves come from real UCI output or are not shown at all.

**Implemented in Phase 4** — see D11 for how the engine is delivered and
validated.

---

## D3 — Original piece artwork

The default piece artwork shipped with `react-chessboard` derives from the
Cburnett set (CC BY-SA 3.0 / GFDL). To avoid carrying share-alike and
documented-licence obligations, ChessVerse ships **its own SVG piece
geometry**, authored in `src/components/chess/pieces/geometry.tsx`.

Consequences:

- No third-party artwork licence applies to the pieces.
- The six piece sets (Classic, Staunton, Neo, Alpha, Modern, Minimal) are
  **stroke/fill/palette treatments of one shared silhouette**, not six
  independently drawn sets. This is stated plainly in `piece-sets.ts` rather
  than implying six original geometries.
- Users can still select a different set per their own preference; custom
  uploaded piece sets are Phase 6 and are labelled as such in Board Studio.

---

## D4 — Next.js 16 constraints honoured

Read from the bundled docs in `node_modules/next/dist/docs/` before coding:

- `params`, `searchParams` and `cookies()` are async and must be awaited.
- `middleware.ts` is replaced by `proxy.ts` (not needed yet — no middleware
  is registered).
- Turbopack is the default bundler; `@tailwindcss/turbopack` is used.
- `next lint` is removed — linting runs through `eslint` (`npm run lint`).
- `react-hooks/set-state-in-effect` is an error: state derived from props or
  stores must not be copied into `useState` inside an effect.

### `cacheComponents` was deliberately not enabled

The dashboard reads request-time data from MongoDB (counts, latest games).
`cacheComponents` would require those reads to be moved behind an explicit
cache boundary or `use cache` directive for every route. With the current
data shapes (per-user, uncacheable) this would add machinery without benefit,
so the flag was removed from `next.config.ts`.

`serverExternalPackages: ["mongoose"]` **is** set: mongoose must be loaded
once in the server runtime and not bundled per route.

---

## D5 — Chess state is derived, not stored

The game store keeps `startFen` plus an ordered list of plies (`PlyRecord`),
and **rebuilds a `chess.js` instance from the FEN of the ply being examined**
for every operation (`chessAt()`).

Why not hold a live `Chess` object in the store:

- Zustand state must be serialisable (devtools, persistence, later
  server/client transfer). A `chess.js` instance is not.
- A mutable instance kept in a module would go stale across hot reloads and
  across the rehydration boundary.

Selectors that return objects are **memoised** (`selectLastMove` per ply
record, `selectStatus` per `startFen#viewPly` key). Returning a fresh object
from a selector makes `useSyncExternalStore` compare by reference and re-render
forever — this caused a real "Maximum update depth exceeded" bug that was
fixed by memoising the selectors (and additionally guarding with `useShallow`
at the call site).

---

## D6 — Board theme applied imperatively

`useBoardTheme` writes the theme's CSS custom properties onto the board
container inside `useEffect`, instead of passing an inline `style` object.

Reason: the settings store rehydrates from `localStorage` after mount. An
inline style derived from it would differ between server render and the
client's first render, producing a hydration mismatch. The default theme in
`globals.css` covers both, and the effect upgrades it on the client.

---

## D7 — Sounds are synthesised in-repo

`scripts/generate-sounds.mjs` writes the ten WAV files in `public/sounds/`
deterministically (headers verified, each under 40 KB). No third-party audio
sample is used, so no sample licence or attribution applies. The script is
committed so the assets can be regenerated and audited.

---

## D8 — Authentication is deferred, not faked

> **Superseded in part by D12:** Auth.js email/password + optional Google
> shipped in Phase 5. This entry records the pre-Phase-5 stance, which is
> still the rule for anything not yet built.

Sign-in (Google + email/password with Argon2id) is Phase 5. Until then the
profile menu shows **"Sign in — coming soon"** and does nothing. There is no
mock session, no fake user, and no placeholder profile. Likewise:

- `/analysis` renders a `PhaseNotice` stating which phase will implement it.
- `/import` and `/games` were Phase notices until Phase 3; they now work
  against MongoDB and degrade to an explicit "database not configured" card
  when `MONGODB_URI` is absent (see D10 for who owns those games).
- Board Studio marks custom piece-set upload as Phase 6.
- Dashboard numbers come from real MongoDB counts when `MONGODB_URI` is
  configured, and otherwise show an explicit "database not configured"
  state — never zeros dressed up as data.

---

## D9 — Database

MongoDB Atlas + Mongoose 9 + Zod. Six models with indexes declared in the
schema (not built ad hoc at runtime):

- `User` — auth providers, profile.
- `Game` — ownership, date, PGN text, unique `contentHash` (dedupe imports).
- `GameAnalysis` — unique `(gameId, userId)`, move-analysis subdocuments.
- `MultiplayerGame` — hashed invitation token, clock state, live-eval
  consent, ordered `moveSequence` (server-authoritative).
- `BoardTheme` — custom themes.
- `UserSettings` — per-user preferences.

`src/lib/mongodb.ts` caches the connection across hot reloads and exposes
`isDatabaseConfigured()` so pages can degrade honestly instead of throwing.

**Positions are never trusted from the client.** Multiplayer moves are
validated server-side against the stored game (Phase 5); the `moveSequence`
field exists so the server, not the browser, is the source of truth.

---

## D10 — Anonymous ownership until accounts exist (Phase 3)

Games must be owned by *someone* before Phase 5 delivers Auth.js, and the
rules forbid storing games only in the browser. The decision:

- The first request that needs an owner calls `ensureOwnerId()` (route
  handlers only) which mints a random UUID and sets it as an **httpOnly,
  SameSite=Lax, `/`-scoped cookie** named `chessverse_owner`. The value is
  never readable from JavaScript, so page script cannot impersonate another
  library by writing it.
- Server components use `getOwnerId()`, which only *reads* the cookie — a
  server render never sets headers implicitly, keeping pages cacheable and
  the side effect in one place.
- Every query in `src/lib/api/games.ts` takes `ownerId` as its first argument
  and filters on it. There is no unowned read or write path, so two browsers
  cannot see each other's libraries, and an id belonging to someone else
  returns exactly the same "missing" as a non-existent id.
- At Phase 5 the cookie is replaced by the Auth.js session id; `Game.ownerId`
  keeps its type and meaning, so stored data migrates without a schema change.
- The dashboard counts are owner-scoped (`countDocuments({ ownerId })`)
  rather than `estimatedDocumentCount()` on the whole collection. This was
  corrected after verification showed a shared Atlas database presenting
  *another project's* seed users as ChessVerse's "Accounts". ChessVerse
  writes no user records until sign-in ships, so the Accounts tile shows an
  explicit "—" instead of a number that would be wrong either way.
- Deleting a game also deletes that game's `GameAnalysis` rows (scoped to
  the same owner): an analysis without its game is dead data no page can
  honestly show, while a game without an analysis is simply re-analysable.

Honest limitation, stated on `/import`: clearing site data (or another
browser/device) means a different owner and an empty library. This is a
deliberate temporary state, not a design for accounts.

---

## D11 — Engine delivery, client-side evaluation, server-side validation (Phase 4)

### Delivery

- The official `stockfish` npm build (19.0.2, `lite-single` flavour —
  single-threaded, so no COOP/COEP headers are needed) is copied **verbatim**
  to `public/engine/` by `scripts/install-engine.mjs` (`npm run engine`,
  wired into `postinstall`/`predev`/`prebuild`). The `.wasm` must sit next to
  the worker script because emscripten resolves it relative to the worker
  URL — bundling it would break the path, so the files are static assets.
  They were initially git-ignored and regenerated; D18 changed this to
  committed files and added a small HAK loader wrapper (the upstream engine
  itself stays unmodified in `stockfish-19-lite-single.v2.core.js`) after a
  managed host served `.wasm` with the wrong MIME type.
- The script also writes `public/engine/engine.json` (package, version,
  licence, flavour, URLs). The `/analysis` page reads that manifest at
  request time, so every version and path shown to the user describes the
  bytes actually installed — there is no version constant in the app that
  could drift. The engine's `id name`/`author` shown while running are read
  live from the UCI handshake.
- GPL obligations from D2 ship as files: `/engine/Copying.txt` (GPL-3.0
  text) and `/engine/SOURCE.md` (Corresponding Source pointer), both linked
  from the analysis panel. ESLint ignores `public/engine/**` (minified
  vendor code).

### Where the engine runs

**Only in the browser.** Stockfish runs in a Web Worker and speaks UCI over
`postMessage` (`src/lib/engine/`). The Next server never loads the engine:

- GPL software inside the Next server would sit in the same runtime as
  application code, which is exactly the combination D2 avoids.
- Evals are produced client-side, then submitted as **data**: ply, cp/mate,
  best move (UCI), PV, depth, plus the runtime `id name` and the manifest
  version. The server (`POST /api/analysis`) re-derives every classification
  from those evaluations with the same code the browser displays, and
  rejects a submission whose eval count, UCI shape, or best move **legality
  in that exact position** does not match the stored PGN. The server never
  trusts a client position, and never invents an eval.

### One classifier, two consumers

`deriveAnalysis()` in `src/lib/analysis/rows.ts` is the single place a move
becomes a classification + accuracy numbers; the browser calls it to display
a live run and the server calls it before storing. `StoredAnalysis` lives in
`src/lib/analysis/types.ts` (not in the Mongoose model) so client code never
imports a model, and `uciToSan`/`pvToSan`/`buildPositions` are shared for the
same reason. `docs/CLASSIFICATION.md` is the contract for the labels.

### Notes from verification

- **React StrictMode fetch guard:** the stored-analysis fetch originally
  used a ref guard; dev StrictMode's double-effect invocation cancelled the
  only deliverable request, so stored analysis never appeared after reload.
  The guard is now state-based (`storedEntry.gameId === selectedGameId`)
  with the `cancelled` cleanup kept — re-running when the answer is already
  present costs at most one request; being wrong costs a missing analysis.
- **Partial runs:** stopping early classifies only positions that were
  actually searched (both sides need an eval before/after a move). The UI
  says so explicitly, disables Save (the server requires one eval per
  position), and shows `–%` rather than `0.0%` for a side with no judged
  moves — an unjudged side must never read as a terrible score.

---

## D12 — Accounts, single-writer realtime rooms, anonymous guests (Phase 5)

### Session strategy and adapter

- Auth.js (`next-auth@5` beta) with `session: { strategy: "jwt" }` for
  **every** provider: no `sessions` collection, no extra round-trip per
  request, and the standalone socket server can verify a session with
  `decode({ token, secret, salt })` where `salt` is the cookie name
  (`authjs.session-token` / `__Secure-authjs.session-token`). A Mongo
  session collection would have forced the socket process to query Auth.js
  tables on every handshake.
- The Mongo adapter runs on its **own** `MongoClient` (root `mongodb@6`,
  `maxPoolSize: 2`, cached on `globalThis` to survive dev HMR) created
  lazily through a `Proxy`. This was not cosmetic: mongoose 9 nests
  `mongodb@7`/`bson@6.10`-incompatible drivers, and adapter queries through
  mongoose's client crashed with `BSONVersionError`. `mongodb` is listed in
  `serverExternalPackages` so Next bundles one copy.
- `npm audit` reports 2 critical CVEs in `mongodb@6` with **no fix
  available**. Accepted: the URI is a server-side secret, the adapter only
  talks to the operator's own cluster, and mongoose cannot upgrade past
  bson 6 without a breaking release. Recorded here rather than silently
  ignored.
- Passwords are Argon2id (`@node-rs/argon2`, memoryCost 19456, timeCost 2,
  parallelism 1). No account linking (`allowDangerousEmailAccountLinking:
  false`): an email+password identity and a Google identity with the same
  address stay separate — merging them silently is how accounts get
  hijacked. Google is conditional on env vars; the UI shows it as disabled
  when they are absent instead of hiding it.
- Registration uniqueness: email is enforced by a unique index; username
  uniqueness is application-level only, so two simultaneous registrations
  could theoretically race. Documented rather than papered over.

### Identity: signed-in owners and anonymous visitors (claim)

- `getOwnerId()` = signed-in user id **if present**, else the existing
  `chessverse_owner` cookie — so Phase 3–4 data keeps working before
  sign-in. `POST /api/auth/claim` merges that anonymous data into the
  account idempotently (guarded by `User.claimedOwnerIds[]`), and AppShell
  fires it once per load after a session appears.
- Dashboard "Accounts" counts `User.countDocuments({ chessverse: true })`
  — the shared Atlas cluster holds other projects' users, and an
  unscoped count would present them as ChessVerse's.

### Multiplayer: one writer per room

- Host must be signed in and plays White; the guest joins through a raw
  invite token (32 random bytes hex; **only its SHA-256 is stored**) with a
  display name and no account. Time controls: 1+0 / 3+2 / 5+3 / 10+0 /
  15+10 / unlimited (`activeColor: null`, the clock never ticks).
- **REST creates and reads; the socket mutates.** `POST /api/multiplayer`
  creates the room, `GET` lists/reads it, and from the moment of creation
  every change (join, move, resign, eval consent, flag) happens on
  `server/socket.ts`. Joining in particular is `game:join` over the socket,
  never a REST call — two writers on one document is exactly the race the
  single-writer design exists to prevent.
- The socket process owns validation end to end: handshake auth
  (`{roomId, inviteToken?}` + JWT cookie), a **per-room FIFO queue** with
  setup enqueued synchronously first, and handlers that enqueue themselves
  (a handler that re-entered `queue()` deadlocked — found in the 33-check
  protocol smoke). `dispatch` is a synchronous joined-check plus a direct
  handler call; disconnect/`game:sync` go through a `queued()` helper.
- Positions are never trusted from the client: every `LiveGame` is rebuilt
  by replaying stored SAN moves from the initial FEN through chess.js, and
  state is persisted **before** it is broadcast, so a client that sees a
  move can always reload it. A timeout sweep (250 ms) flags flags and idle
  rooms are evicted after 5 minutes.
- Guest identity is `guest:` + `sha256(token).slice(0,16)` — deterministic,
  so the same link resumes the same seat after a reload; no server-side
  guest session table.
- The invite link is shown **once**, at creation (the DB keeps only the
  hash). The raw token lives in this browser's `sessionStorage`, so the
  link can be re-shown from the creating tab but never re-derived — the UI
  states this instead of pretending a "copy link" button can always work.

### Client patterns (enforced by the repo's React-Compiler lint rules)

- `react-hooks/set-state-in-effect` forbids synchronous `setState` in
  effect bodies, so: the room hook keeps a **roomId-keyed snapshot**
  (a snapshot from another room simply does not match and the idle values
  are reported without a write), `RoomClock` remounts via
  `key={`${color}-${clock.startedAt}`}` for a fresh `now`, `LiveEval`
  derives its per-position reset from `positionKey` (updates arrive only
  from engine callbacks), and token/invite/name reads go through
  `useSyncExternalStore` with a `null` server snapshot.
- `react-hooks/error-boundaries` forbids JSX inside `try`/`catch`, so
  server pages assign the *query result* to a variable in `try` and build
  the element tree outside it (`lookupInvite`, `loadGames`).
- Optimistic play: the board's local ply is watched for divergence —
  `store === server + 1` with a matching prefix emits `game:move` with the
  server's `seq`; anything else (take-back, branch) is overwritten with the
  authoritative state. `game:error` clears the pending list and adopts the
  server's state, so the server always wins and a rejected move cannot
  leave a phantom piece on the board.

## D13 — ChessVerse 2.0 playability upgrade

### Board sizing: one height-aware rule for every page

- `.board-fit` computes the board column width as
  `clamp(min(100%, board-min + siblings), 100dvh - board-reserve - focus-shift + siblings, min(100%, board-max(46rem) + siblings))`.
  Each page sets its own `--board-reserve` (the height taken by player
  cards, toolbar, status line and banners) so Play, Analysis, Multiplayer and
  replay keep the same perceived board size without ever forcing page scroll:
  side rails are capped (`--rail-max`) and scroll internally instead of
  stretching the page.
- Every page adds `var(--focus-shift, 0px)` back into its rail cap and
  sticky top offset. The shift is defined only inside
  `@media (min-width: 1024px) { html.focus-mode { --focus-shift: 3.5rem } }`,
  so on small screens focus mode changes nothing about sizing.

### Focus mode and sidebar collapse are CSS-class driven

- Persisted settings never render into server HTML. `AppShell` toggles
  `focus-mode` / `sidebar-collapsed` on `<html>` inside a `useEffect`; the
  stylesheet decides what they hide or shrink. That keeps first paint
  identical between server and client (no hydration mismatch) and lets the
  board's `--focus-shift` react in the same CSS layout pass.
- Focus mode hides the sidebar and the top bar at >= lg, grows the board
  budget by 3.5rem and shows a fixed "Exit focus" pill (also on `Esc`).
- Collapsing the sidebar turns it into a 4.5rem icon rail; labels remain
  available through `title` / `aria-label`. Both toggles live in the header
  and in Settings -> Workspace.

### Custom board skins

- `custom` is a regular theme id. `resolveBoardTheme(id, customBoard)` returns
  the user's light/dark hex pair as a full `BoardThemeDefinition`; colours are
  validated to six-digit hex and fall back to safe defaults.
- `useBoardTheme` still writes CSS variables imperatively in an effect (D6),
  now re-running when the custom pair changes, so Play, Analysis,
  Multiplayer, replay and the Board Studio preview all update live.
- Editing a colour or clicking a preset switches the active theme to `custom`
  automatically. Image-based ZIP theme packages remain unimplemented and are
  labelled as such; `models/BoardTheme.ts` has no API/UI yet.

### Guest room hosting without sign-in

- `POST /api/multiplayer` no longer requires a session: the host id is the
  session user id, otherwise `ensureOwnerId()` (mints the
  `chessverse_owner` cookie). Anonymous hosts are named "Guest" and the
  response includes `guest: true`; `GET` listing stays account-only.
- The socket server's `identify()` now falls back to the same
  `chessverse_owner` UUID cookie when there is no valid JWT, so the anonymous
  host passes the hostId check and is seated as White. `seatColor` falls
  through to the invite-token seat when a cookie identity does not match
  host/white/black, so a browser that already holds an owner cookie can still
  join through the invite link as Black.
- `GET /api/multiplayer/[roomId]` resolves the viewer the same way. Guest
  rooms are "not saved" only in the sense that they are scoped to a cookie
  until sign-in: `POST /api/auth/claim` already re-keys `hostId` / white /
  black ids to the account. The lobby states this plainly and gates the
  Refresh button and saved list behind the session.

### Terminal positions in analysis

- Stockfish answers checkmate/stalemate with `bestmove (none)`; that used to
  be read as a cancelled run, leaving the last position unanalysed.
  `terminalEval(position)` in `src/lib/engine/analyse.ts` asks chess.js
  whether legal moves remain; if not it returns the rule-fixed score
  (checkmate +/- `MATE_CP` with `mate: 0`, stalemate `cp: 0`). Terminal
  positions are recorded with `terminal: true`, empty `bestMove`, empty `pv`
  and `depth: 0` without calling the engine.
- The schema accepts the empty move and depth 0 only in that shape; the
  server re-derives terminal positions from the stored PGN and requires an
  exact match (rule score, no move/PV/lines, depth 0) while every non-terminal
  ply must still carry a legal best move. Display maps `mate: 0` to `#` in
  both the eval bar and the move table.

### Analysis move table and keyboard navigation

- The move table has a sticky header with an `X / Y plies` counter, an ARIA
  progress bar, per-side columns, highlighted active row, per-move centipawn
  loss and post-move evaluation (`#`, `+M3`, `+0.35`).
- Play uses `F` (flip), `<-/->` (step), `Home/End` (start/live) and the Moves
  header offers PGN/FEN copy built from a real chess.js replay. Analysis uses
  `<-/->/Home/End` for stepping. Both ignore key events originating from form
  fields or with Ctrl/Meta/Alt held.

## D14 — Board sizing fix and HAK rename

- **Focus mode grows the board.** `.board-fit`'s middle clamp term is
  `100dvh - var(--board-reserve) + var(--focus-shift) + siblings`. The
  previous `- var(--focus-shift)` subtracted the 3.5rem hidden-header gain
  and shrank the board in focus mode. Focus mode now adds 56px to the board
  on every board page (>= lg) instead of removing it.
- **Compact board-page chrome.** Play and Analysis `PageContainer`s pass
  explicit `pt-4 pb-3 lg:pt-4 lg:pb-3` so Tailwind's `lg:py-8` no longer
  re-expands desktop padding and causes 12–14px page overflow. Player strips
  (`PlayerCard`, replay `PlayerLine`) use `py-1`, board-fit gaps and page
  header margins are tighter, and the replay/room board margins are `my-2`.
  Each page's `--board-reserve` was recalibrated to its new non-board height:
  Play `12.875rem` (`14.5rem` with status banner), Analysis
  `calc(13.25rem + noticeReserve)`, Room `13.875rem`, Replay `15.625rem`.
- **Verified with headless Chrome CDP at 1366×596:** Play 352→390px (focus
  296→446px), Analysis 356→384px (focus 300→440px), Room 342→374px (focus
  286→430px), Replay 310→346px (focus 272→402px); `scrollHeight === 596` and
  no horizontal overflow in all 12 normal/collapsed/focus scenarios. At
  1440×900 the `--board-max` 46rem cap still applies; at 1000×700 board
  sizes also grew (Play 456→494px, Analysis 460→488px) with the expected
  stacked-rail scroll below `lg`.
- **Rename to HAK (Horse and King).** Visible branding, metadata, sign-in
  heading, breadcrumb root and package name changed. Internal identifiers
  (`chessverse_owner` cookie, `chessverse-settings` localStorage key,
  `chessverse_room_*` session keys, the `chessverse` User field and database
  name) are intentionally unchanged so existing sessions, saved preferences,
  game ownership and stored data continue to work.

## D15 — Hostinger Web Apps deployment constraints

- Hostinger Web Apps (web/cloud plans) support Next.js SSR, API routes,
  environment variables and a single Node.js process per site, but block
  inbound WebSockets and custom ports and stop requests at 120 seconds.
  The Socket.IO server (`server/socket.ts`) therefore cannot run on the same
  Hostinger Web App; full live multiplayer needs a Hostinger VPS (or another
  host permitting inbound WebSockets) where the web and socket server can
  share a domain. `NEXT_PUBLIC_SOCKET_URL` exists for compatible setups, but
  a cross-domain socket host cannot receive the browser's session/owner
  cookies, which the socket handshake uses for identity.
- Hostinger's build servers require `next build --webpack` for Next.js
  16.3.3+ (Turbopack needs a newer glibc). `package.json`'s `build` script now
  uses webpack, and `postcss.config.mjs` with `@tailwindcss/postcss` replaces
  the Turbopack-only Tailwind loader for webpack builds. `next dev` still uses
  Turbopack. Engine assets stay regenerated at install/build time.
- The socket server now honours a host-injected `PORT` before `SOCKET_PORT` so
  it can run on Railway/Render-style hosts unchanged. `AUTH_URL` must be the
  public web URL (used by Auth.js and the socket CORS origin); `AUTH_SECRET`
  and `MONGODB_URI` must match between the web app and socket server.
  D16 removes the cross-domain cookie blocker described above.

## D16 — Cross-domain socket tickets and Render free socket hosting

> Historical note: D16's Render recommendation was superseded by D17's
> Railway Free setup; the signed-ticket mechanism itself is unchanged.

- **Split hosting.** Hostinger Web Apps hosts the Next.js web app and blocks
  inbound WebSockets, so only `server/socket.ts` runs on a free Render Web
  Service. The web app points at it with
  `NEXT_PUBLIC_SOCKET_URL=https://<service>.onrender.com` (inlined at build
  time; changing it requires a Hostinger redeploy).
- **Short-lived signed socket tickets.** `src/lib/multiplayer/socketTicket.ts`
  encrypts a JWE with `next-auth/jwt` (`encode`/`decode`) using `AUTH_SECRET`,
  a socket-only HKDF salt (`hak.socket-ticket`), a 300-second TTL and a
  payload `{ sub, name, roomId, purpose: "socket" }`. Tickets are minted by
  `POST /api/multiplayer/[roomId]/socket-ticket` (same origin as the web
  app, so Auth.js session or anonymous owner cookies are read there),
  returned with `Cache-Control: no-store`, and refuse malformed room ids
  (400), missing identity (401) and a missing `AUTH_SECRET` (503). Tickets
  prove identity only; the socket server still authorizes room membership.
- **Client handshake.** `src/lib/multiplayer/client.ts` fetches a fresh
  ticket in Socket.IO's dynamic `auth` callback before every connect and
  reconnect attempt (so tickets never need to outlive a sleep/restart), sends
  `{ roomId, ticket?, inviteToken? }`, and keeps `withCredentials: true` for
  same-domain deployments. Invite-link guests fall back to the raw invite
  token, which already authorizes their handshake.
- **Server identification order.** `identify()` in `server/socket.ts` checks
  the signed ticket, then the Auth.js JWT cookie, then the anonymous owner
  cookie, then the raw invite token. Tickets are verified against the room id
  in the handshake, so a ticket for another room or a tampered/expired ticket
  is refused.
- **Deployable start and health.** `npm run socket:start` =
  `node --import tsx server/socket.ts` reads only environment variables
  (`tsx` moved to `dependencies`); local `npm run socket` still loads
  `.env.local`. The HTTP server listens on `0.0.0.0` and Render's injected
  `PORT`, answers `GET /` and `GET /healthz` with
  `{"ok":true,"service":"hak-socket"}` (outside `/socket.io/`), and allows
  the `AUTH_URL` origin after stripping any trailing slash. Render needs
  `MONGODB_URI`, `AUTH_SECRET` (same as Hostinger) and `AUTH_URL` (the
  public Hostinger URL, no trailing slash).
- **Render Free limits.** 512 MB / 0.1 CPU, WebSockets permitted, spins down
  after 15 minutes without HTTP/WS traffic, ~1 minute cold start, 750
  instance hours per workspace per month. Active rooms keep it awake; if it
  slept, the first connection reconnects with a fresh ticket.
- **Tests.** 5 ticket unit tests (`tests/socket-ticket.test.ts`) and 4 ticket
  checks in `scripts/socket-smoke.mjs`, including a cookie-free host
  connection using the API-issued ticket — the exact cross-domain path.
  (Current totals after D17/D18: `npm test` = 64 passing; `socket-smoke` =
  56 live checks.)

## D17 — Railway Free socket hosting and multiplayer room extras

### Railway Free replaces Render

- **Why.** Render required card verification before deploying even on its
  free tier; Railway's trial does not. The web app stays on Hostinger Web
  Apps and only `server/socket.ts` runs on Railway.
- **Setup.** Deploy from `looplaugh7890-dotcom/HAK` branch `main`; Custom
  Build Command `npm ci`; Custom Start Command `npm run socket:start`;
  Healthcheck Path `/healthz`. Set `MONGODB_URI`, `AUTH_SECRET` (same value
  as Hostinger) and `AUTH_URL` (public Hostinger URL, no trailing slash).
  Do **not** set `PORT`, `SOCKET_PORT` or `NEXT_PUBLIC_SOCKET_URL` on
  Railway: it injects `PORT`, and the server already binds `0.0.0.0`.
  Generate the public domain under Networking and point Hostinger's
  `NEXT_PUBLIC_SOCKET_URL` at `https://<service>.up.railway.app`, then
  redeploy Hostinger because the value is inlined at build time.
- **Limits.** Trial: 30 days with a one-time $5 credit and no idle sleep.
  Free plan: $5 usage credit each month, no card; a service sleeps after
  5–10 minutes without outbound traffic and wakes on the next request.
  Active WebSocket connections keep it awake; the client fetches a fresh
  signed ticket on every connect/reconnect (D16), so a cold start is
  transparent. The trial service must be switched to the Free plan before
  the 30 days end or credit runs out.

### Public PGN for every room member

- `PublicGameState` now carries `pgn: string`, built server-side by
  `gamePgn(live)` in `src/lib/multiplayer/gameState.ts`: a fresh
  `Chess(initialFen)` replays the stored SANs and sets `Event "HAK
  multiplayer"`, `Site "HAK (Horse and King)"`, `White`, `Black`
  (`"Waiting for opponent"` when unseated), `Result` (`live.result ?? "*"`),
  plus `SetUp`/`FEN` for custom starts. The live rules engine is never given
  presentation headers.
- Both REST `GET /api/multiplayer/[roomId]` and the socket `game:state`
  include it. The room's **Copy PGN** button writes `state.pgn` to the
  clipboard, so signed-in players, guests and unseated spectators can all
  copy a real PGN without an account; it is disabled while there are no
  moves. No client-side PGN string assembly is involved.

### Takeback requests

- New client events: `game:takeback-request`, `game:takeback-response
  { accept: boolean }`, `game:takeback-cancel`. Server broadcasts
  `game:takeback { status: "requested" | "accepted" | "declined" |
  "cancelled", requester, plies?, reason? }`. Cancel reasons are
  `"cancelled" | "moved" | "disconnected" | "finished" | "timeout"`.
- Only seated players during an active game may ask (`NotSeated`,
  `NotActive`); there is at most one pending request per room
  (`TakebackPending`), and the opponent cannot answer their own request
  (`OwnTakebackRequest`); only the requester can cancel (`NotYourTakeback`).
  Malformed answers use `InvalidTakeback`, missing requests
  `NoTakebackPending`; impossible rollbacks use `NoTakeback`.
- Plies rolled back: 1 when it is the requester's opponent's turn (the
  requester just moved), 2 when it is the requester's own turn (their last
  move plus the opponent's reply; refused if fewer than 2 plies exist).
- On accept the server first settles the clock (`tickClock`); if the active
  side has flagged, the game finishes on time, the pending request is
  cleared and the responder receives `Flagged`, so a takeback can never
  revive a game that already ended. Otherwise `applyTakeback` rebuilds the
  board from the initial FEN and the kept SANs, bumps `moveSequence` (stale
  client moves are rejected), gives the clock to the requester
  (`activeColor = requester`, `startedAt = now`) for timed games, and keeps
  unlimited games with `activeColor: null, startedAt: null`.
- Persist-before-broadcast still holds: the rolled-back state is written
  before `game:state` and `game:takeback { status: "accepted" }` are sent.
  A pending request is cleared on any successful move (`moved`/`finished`),
  resignation (`finished`), timeout sweep (`timeout`), or when all sockets of
  a seated colour disconnect (`disconnected`). A decline only clears memory
  and broadcasts `declined` — the position is untouched and nothing is
  persisted. Reconnecting sockets are re-sent the pending `requested` event
  after state/chat history.
- Pending requests are runtime-only (no schema change); a socket restart
  drops them, which is safe because no position changed.

### Ephemeral room chat

- Shared wire types/constants live in `src/lib/multiplayer/protocol.ts`.
  Client emits `game:chat { text }`; the server validates with
  `chatMessageSchema` (trimmed plain text, 1–280 characters) and broadcasts
  `game:chat { id: randomUUID(), from: { color: "w" | "b" | null, name },
  text, at }`. Refusals go only to the sender as `game:chat-error { code:
  "InvalidChat" | "ChatRateLimited", message }` — never `game:error` — so a
  bad message can never affect game state.
- Seated players are named from `whiteName`/`blackName`; spectators use
  the handshake display name when present, otherwise `"Guest"`, with colour
  `null`. Guests and spectators can chat; the UI renders text as plain text
  (never HTML), caps the input at 280 characters and auto-scrolls.
- The server keeps the last `CHAT_HISTORY_LIMIT = 50` messages per room in
  memory and sends `game:chat-history` to each newly connected socket.
  Per-socket rate limit is `CHAT_RATE_LIMIT_MS = 500`. There is no database
  persistence, cross-instance sharing, moderation or reporting — chat
  disappears on room eviction or server restart and is labelled as such in
  the room UI.

### Tests

- `tests/multiplayer-extras.test.ts` adds 12 unit tests (3 public PGN,
  6 takeback rules/clock handover, 3 validation) — `npm test` is 64 passing.
- `scripts/socket-smoke.mjs` adds live checks for public PGN before/after
  finish, spectator takeback refusal, spectator and seated chat (trimming,
  honest labels, invalid/overlong/flood refusals, history replay), and the
  full takeback request/cancel/decline/accept flow including persisted
  rollback and `moveSequence` bump — **56/56** checks pass.

## D18 — Ship Stockfish files in the repository and make wasm loading MIME-safe

- **Problem.** The hosted Hostinger build showed the engine as unavailable
  everywhere (analysis and live evaluation). `public/engine/` was
  git-ignored and only generated by `postinstall`/`prebuild`; managed build
  environments that skip lifecycle scripts or deploy only tracked files can
  therefore produce a build with no engine assets. Separately, Stockfish's
  browser worker calls `WebAssembly.instantiateStreaming` with no ArrayBuffer
  fallback, so a host that serves `.wasm` as `text/plain` (Hostinger does)
  makes the worker fail with `Incorrect response MIME type. Expected
  'application/wasm'` even when the file exists.
- **Static files tracked.** `public/engine/` is now tracked in git; the
  ignore rule is removed and D11's generation scripts remain as refresh
  helpers (`npm run engine`, `postinstall`, `predev`, `prebuild`). The files
  still sit side by side under `/engine/` because emscripten resolves the
  `.wasm` relative to the worker URL. GPL-3.0 obligations are unchanged and
  now also travel with the repository.
- **MIME fallback wrapper.** `scripts/engine-worker-loader.js` is copied to
  the versioned worker URL `public/engine/stockfish-19-lite-single.v2.js`;
  the unmodified Stockfish build is copied beside it as
  `stockfish-19-lite-single.v2.core.js` (and `.v2.wasm`). The wrapper runs at
  the worker URL (so the engine still derives the correct `.wasm` path by
  replacing `.js` with `.wasm`, which is why loader and wasm share the same
  stem), temporarily wraps `WebAssembly.instantiateStreaming` to compile via
  `WebAssembly.instantiate(await response.arrayBuffer())` when the response
  MIME is not `application/wasm` (and to fall back if streaming fails), then
  `importScripts` the original engine. The engine bytes themselves are never
  modified.
- **Cache-busted asset tag (`v2`).** After the first wrapper deploy, the live
  Hostinger check passed 6/6 yet a browser still ran the old 28 KB worker and
  threw the MIME error: Hostinger's CDN serves `/engine/*.js` with
  `Cache-Control: public, max-age=604800` (7 days), so the old script under
  the unchanged URL stayed cached. `scripts/install-engine.mjs` now carries an
  `ASSET_TAG` (`v2`) in the loader/core/wasm filename; `engine.json` points
  the app at the tagged URLs and `LiveEval` fetches `engine.json` with a
  unique query and `cache: "no-store"`. Bump `ASSET_TAG` whenever the loader,
  core or wasm changes and old cached copies must be bypassed.
- **Headers.** `next.config.ts` still explicitly sets `Content-Type:
  application/wasm` on `/engine/stockfish-19-lite-single.v2.wasm` and
  `text/javascript; charset=utf-8` on the worker entry for hosts that honour
  Next headers. Hostinger's static layer ignores them (it serves
  `text/plain` / `application/x-javascript`), which is why the worker wrapper
  is the actual safety net.
- **Verification.** `npm run engine-check -- https://your-domain` checks
  `/engine/engine.json`, the loader script, the unmodified core script, the
  `.wasm` (HTTP status, >1 MB and the `\0asm` magic bytes, noting whether the
  MIME allows streaming or needs the wrapper fallback) and both GPL files
  (6 checks), exiting non-zero on failure.
  On 2026-12-27 the production Hostinger check found the wasm served as
  `text/plain` while the real worker failed with the MIME error; the wrapper
  fallback is the fix for that host. Because Hostinger caches `.js` for 7
  days, the tagged `.v2` filenames are required for clients that loaded the
  original worker before the fix. A 404 after redeploy means the deployment
  is still on an old build or not serving `public/`.

## D19 — Analysis upgrade: report, coach, variation explorer, resign and CTA

### Analysis report and coaching

- `src/lib/analysis/report.ts` computes classification counts purely from `AnalysisRow[]`, showing all 10 labels (`book`, `best`, `great`, `brilliant`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`, `forced`) in canonical order with White/Black/Total columns and a total row. It is the single source for both the move-list badges and the report card, so the counts never drift from what is rendered above each move. `AnalysisReport` retains critical moments (positions with `swing ≥ 150cp`).
- `src/lib/analysis/coach.ts` derives coaching explanations strictly from real `AnalysisRow` fields — `evalBefore`, `evalAfter`, `bestSan`, `loss`, `classification`, `terminal` — never inventing tactics or material. `formatEvalText` maps a mate score (`-M3`) by sign; `moveLabel` pairs a classification with its symbol (`blunder` → `??`, `brilliant` → `!!`); `coachForMove` produces a one-line teaching summary per move.
- `AnalysisWorkbench` renders the report and coach cards below the board with persistent rail widths (`lg:grid-cols-[minmax(0,1fr)_20rem]`, `xl:grid-cols-[minmax(0,1fr)_22rem]`) and unchanged `.board-fit` reserve (`calc(13.25rem + noticeReserve)`). No board sizing change: Play, Analysis, Multiplayer, Replay and focus mode all keep their verified sizes.

### Variation explorer

- `src/lib/analysis/variation.ts` holds `VariationState { basePly, moves, viewIndex }` with `playVariationMove`, `playVariationSan`, `variationFen`, `appendVariationMove`, `formatVariationLine`. Variations never mutate the analysed game; moving from an earlier view truncates the future branch (`moves.splice(viewIndex + 1)`).
- `VariationExplorer` uses the controlled `ChessboardPanel` (`fenOverride`, `lastMoveOverride`, `onPositionMove`, `squareBadges`). Evaluation reuses the existing Stockfish session only when a full-game analysis is not running, capped at `Math.min(depth, 12)`, and custom moves are disabled while a full run is in progress. Keyboard left/right navigation plus an inline board barlet let users explore branches without leaving the analysed game.

### Direct "Analyse this game" CTA

- `src/lib/analysis/links.ts` builds direct links: `/analysis?gameId=<id>&auto=1` for library games, `/analysis?pgn=<encoded>&auto=1` for local/multiplayer PGNs, and `/analysis?storedPgn=1&auto=1` for PGNs over 3500 characters (stored in `sessionStorage` under `hak_analysis_pgn`). Auto-start runs once per mount, only after the engine manifest and source are available, deferred through `setTimeout` outside effect bodies so StrictMode cannot double-start it.
- `/play` gained local resign: an overlay (`resigned: "w" | "b" | null`) overrides the result/reason to Resignation, disables the board, and shows a confirm dialog. `GameControls` exposes optional `onResign`/`onNavigate`. Finished local games (mate/draw/resign) render an inline “Analyse this game” button that navigates to `/analysis` and auto-starts. Replay got a full-width “Analyse this game” link.
- Multiplayer finish/abort/opponent-offline states all render the CTA using `analysisPgnHref(state.pgn)`. Chat was made prominent (header “Chat” button scrolls the chat card into view and focuses the input; chat card moved above Moves; log scrolls by `scrollTop` only).

### Docs and verification

- `docs/CLASSIFICATION.md` documents the report's totals and accuracy cards; `docs/ROADMAP.md` marks Phase 4 analysis enhancement complete; `README.md` documents the resign/CTA flow and prominent chat.
- Tests: `tests/analysis-report.test.ts`, `tests/analysis-coach.test.ts`, `tests/analysis-variation.test.ts`, `tests/analysis-links-local-pgn.test.ts`.
- Verified: `npx tsc --noEmit`, `npm run lint`, `npm test` (101/101), `npm run build`, local engine-check 6/6.

## D20 — Stockfish bots on `/play`, playable game review placement and darker board badges

### Bot architecture (two workers, one serialisable store)

- `src/lib/engine/bot-levels.ts` defines seven levels with `skill` (Stockfish UCI `Skill Level` 0–20), a per-level search `depth`, an informational Elo guide and a hint: Beginner 0/1/~400, Novice 3/2/~800, Intermediate 6/4/~1200 (default), Advanced 10/6/~1600, Expert 14/8/~2000, Master 18/10/~2400, Grandmaster 20/12/~2800. `botDisplayName` produces `Stockfish <Label>` for headings/PGN headers.
- `BotEngine` (`src/lib/engine/bot.ts`) starts **two** Stockfish sessions from the installed manifest: a *bot* session set to the level's `Skill Level`/depth for moves, and a *coach* session always at Skill Level 20 for the evaluation bar (depth 10) and hints (depth 12). Keeping the searches in separate workers avoids changing `Skill Level` mid-search and means a weak bot still gives accurate learning advice. `BotEngine.create` disposes any session that succeeded if the other fails; `resolveEngineScript()` reads the cache-busted `engine.json` manifest with a safe fallback to `ENGINE_SCRIPT`.
- UCI moves are validated through chess.js by `parseUciMove`/`uciMoveToSan` (including castling and promotion, and rejecting a promotion suffix on a quiet move). An engine answer that is not a legal move fails visibly rather than being guessed at.
- `src/stores/bot-store.ts` stores only serialisable configuration — `vsBot`, `level`, `playerColor`, `attempt` — never engine objects. `startBotGame` increments `attempt` only when a fresh engine is needed (`!vsBot` or level key changed); `retryBotEngine` increments it to reload after an error. The Play page owns the worker lifecycle in refs/effects keyed by `${level.key}#${attempt}` and disposes workers on change/stop/unmount.
- Bot move effect: only at the live final ply, not game over/resigned, when `turn === botColor` and the engine is ready. After the search it re-checks `viewPly === plies.length` and the FEN before committing via `useGame.getState().move`, so a stale reply can never land on a changed position. Cleanup cancels the effect and calls `stopBot`.

### Learning aids and bot-game rules

- **Eval bar**: rendered beside the Play board when `vsBot && evaluationBarEnabled` (setting defaults true); `.board-fit` reserves `--board-siblings: "3.75rem"` with a `gap-3` flex row, matching Analysis so the board keeps its height-derived size. Evaluations are position-keyed (`EvalSnapshot.fen`), so numbers from a previous position are not displayed. The bar is computed by the full-strength coach worker, not the weakened bot worker.
- **Hints**: the toolbar Hint button requires the live final position, an active game and the player's turn. It stops any running coach eval, calls `coach.hint(fen)` and renders an amber arrow (`#e5b65c`) plus a dark SAN badge on the target square, a “Best: SAN” toolbar chip and panel text. Hints clear on board move, history navigation, takeback, navigation keys and a new game; a request token ignores stale results. After the hint resolves the eval is restarted via `evalNonce`. The hint badge uses the same solid-dark/bright-text treatment as the board classification pointer.
- **Takeback**: against a bot, takeback removes the bot reply plus the player's move (2 plies) when it is the player's turn, or 1 ply while the bot is still thinking, leaving it the player's turn again. It is allowed after checkmate/draw, disabled after resignation and before the player has moved (Black must wait for their first move), and stops an in-flight bot search through the FEN/effect cleanup.
- **Resign / colours / PGN**: Resign assigns the human's `playerColor` as the resigning side in bot games (not the side to move), so a player can resign while the bot is thinking and the result is correct. Bot games show “You” and `Stockfish <Label>` on the board cards and in PGN headers (`Event "Bot game"`), using the real result/resignation and custom starting FEN via `buildLocalPgn`'s new optional `event`/`white`/`black` options (defaults unchanged for local games). Copy PGN and “Analyse this game” therefore carry the real game into `/analysis`.
- Stop bot keeps the current position as a local game and disposes the workers; engine load errors show the message and a Retry action.

### Game review placement and board badges

- `AnalysisWorkbench` renders the “Game review” card in the main column directly below the board/control block instead of inside the scrolling analysis rail, so it is immediately visible on desktop and mobile. The rail now holds source, readout, coach, variations and moves. The outer grid keeps `lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]` and the `.board-fit` reserve `calc(13.25rem + noticeReserve)` unchanged.
- `AnalysisReport` lays out accuracy cards, meta/facts and stat tiles on the left and the full classification table plus turning points on the right at `md+`, falling back to one column on small screens. All numbers still come from `buildClassificationReport` over real `AnalysisRow[]`.
- `CLASSIFICATION_META` now carries a separate `boardClassName` for the pointer pinned to a board square, using opaque dark palette fills with bright text and a stronger border (for example `border-sky-400 bg-sky-950 text-sky-100` for brilliant, `border-rose-400 bg-rose-950 text-rose-100` for blunder, `border-slate-400 bg-slate-900 text-slate-100` for good). The existing translucent `className` remains for report tables and move chips. `AnalysisWorkbench`'s `squareBadges` uses `meta.boardClassName`.
- The settings description for the evaluation bar now says it applies beside the board in bot games while analysis/live multiplayer keep their own bars.

### Verification

- Tests: `tests/bot.test.ts` covers level ordering/defaults/display names, strict UCI parsing (normal moves, illegal/malformed input, wrong side, castling SAN, promotions/check, bogus promotion suffix) and position validation; `tests/analysis-links-local-pgn.test.ts` adds custom bot PGN headers. `tests/terminal-eval.test.ts` fakes the new `EngineSession.option` method.
- Docs updated: `README.md` (bot table and flows, report placement, dark board badges), `docs/DECISIONS.md` (this entry), `docs/ROADMAP.md`.
- Verified locally: `npm test` (108/108), `npx tsc --noEmit`, `npm run lint`, `npm run build`, and browser checks on `/play` (bot start/load, player move + bot reply, eval bar depth updates, hint arrow/SAN/panel/restart, 2-ply and in-flight 1-ply takeback, black-side bot-first game, stop bot, resign, analysis CTA) and `/analysis?pgn=…&auto=1` (auto-start, “Game review” under the board, opaque board badge, no console errors).

## D21 — Premium UI refresh and playable puzzle trainer

### Premium UI system

- `src/app/globals.css` is the single source for the refreshed look: dark obsidian tokens (`--background`, `--card`, `--surface`, emerald `--primary`) and a warm porcelain light theme, elevation variables, and shared component utilities — `.panel` (hairline border, top-light sheen, ambient shadow), `.panel-hover`, `.hero-checker` (masked checkerboard fade), `.text-gradient`, `.app-sidebar` (emerald wash). The board-fit, focus-mode and collapsed-sidebar rules are preserved unchanged.
- Shared primitives were restyled instead of patched per page: `Button` (sheened primary, hairline outline, refined sizes), `Card` (`.panel rounded-2xl`), `Badge`, `Dialog` (`.panel` overlay), `PageHeader`/`SectionHeader` (unchanged h1 size so board reserves do not move), `EmptyState`/`NoticeCard`, `ChessboardPanel` frame and `PlayerCard`.
- `AppShell` adds the Puzzles nav item under Play and upgrades nav active glow, brand mark, sidebar wash and focus-exit pill; all focus/collapse classes stay intact. Dashboard gets a checker-fade hero, `PuzzleSpotlight` (real band counts/rating ranges), panel stat/record cards and row lists. `PageContainer` + `PageHeader`/`EmptyState`/`NoticeCard` are now used consistently on settings, games, import, multiplayer and board studio. Play's Moves aside and `GameControls` use `.panel`; its `.board-fit` reserves, rail grid and sticky aside caps are untouched, as are the analysis reserves.

### Puzzle trainer

- Data (`src/lib/puzzles/data.ts`): 12 curated mate puzzles — 4 easy (600–1199), 4 medium (1200–1799), 4 hard (1800+) — with unique themes, curated puzzle-Elo ratings inside their bands, and legal FEN starting positions (solver to move, neither king already in check). `types.ts` defines `Puzzle`/`SolutionPly`/`PuzzleDifficulty`; `logic.ts` holds `validatePuzzle`, `replaySolution`, cached `getPuzzlePlies`, `positionAtPly`, `lastMoveAtPly`, `expectedSolverPly`, `matchesSolutionPly`, `isMatingMove`, `formatMoveLine`, `countByDifficulty`, `DIFFICULTY_BANDS` and `ratingRangeLabel`. `data.ts` stays free of runtime `chess.js` imports so server components can read counts.
- Honesty: every FEN/SAN line is validated with `chess.js`; `tests/puzzles.test.ts` also brute-forces every defence reply to confirm each first solver move forces a checking mate in exactly the declared number of plies, with no shorter checking mate, and that every solver move checks. Stockfish depth 12 confirmed the forced mates during curation. `isMatingMove` lets the trainer accept any legal mating move on the final solver ply (for example `Qa8#` as well as `Qd8#` in the first easy puzzle) and shows the actual SAN played via `finalSanOverride`.
- UI (`src/components/puzzles/PuzzleTrainer.tsx`, `/puzzles`): controlled `ChessboardPanel` (`fenOverride`, `lastMoveOverride`, `onPositionMove`, `extraSquareStyles`), board-left/coaching-rail layout, segmented difficulty tabs with solved/total counts, current puzzle card (band, rating, theme, mate length, played line, idea revealed only on solve/reveal, mistake/hint counts), Hint (two stages: piece square, then destination), Show solution, Reset, Prev/Next, and a per-band queue. Defences replay automatically after `REPLY_DELAY_MS = 520` with the timer cleaned up on reset/select/switch/unmount; the board is locked while waiting. Feedback uses the move-sound hook and `aria-live` status.
- Progress (`src/stores/puzzle-store.ts`): persisted under `chessverse-puzzles` with `recordMistake`, `recordHint`, `markSolved` (first solve timestamp kept), `resetPuzzle`, `resetAll`. `usePuzzleHydrated` uses `useSyncExternalStore` with a server snapshot of `false`, so persisted ticks/counts render only after hydration with no effect-body state writes.
- Dashboard `PuzzleSpotlight` is a server component that derives counts and rating ranges directly from `PUZZLES` — no simulated user numbers.
- Tests: `tests/puzzles.test.ts` (12 tests) covers validation errors (band, odd parity, illegal line, non-mate, invalid FEN, blank id), unique ids and band coverage, rating ordering, forced-mate checks, starting-position checks, replay helpers, mate recognition including alternative mates, line formatting and counts.

### Verification

- `npm test` (120/120), `npx tsc --noEmit`, `npm run lint` and `npm run build` pass. Browser checks cover `/puzzles` interactions (tabs, correct/wrong moves, auto-reply, hints, reveal, reset, prev/next, persistence) and the refreshed dashboard/play/settings/games pages with no console errors.

## D22 - Multi-game platform: splash picker and full Ludo (local, bots, live rooms, voice)

### Shell and routes

- `/` is now the game picker splash (`src/components/home/GamePicker.tsx`): app chrome is skipped for `/` in `AppShell`, leaving a full-height `.splash-wash` page with the HAK brand, `ThemeToggle`, two large cards (Chess -> `/dashboard`, Ludo -> `/ludo`), feature chips and an optional "last Ludo room" link read through `useSyncExternalStore` (SSR snapshot `null`). The Ludo card visual is the real `LudoBoard` (decorative) rather than an image.
- Ludo routes: `/ludo` (overview, local record from real stats, ways to play, rules summary), `/ludo/play` (local setup + game), `/ludo/multiplayer` (lobby), `/ludo/room/[code]` (server page awaits `params`, renders `LudoRoomClient`), `/ludo/rules`. Separate Ludo shell: `AppShell` selects Ludo nav groups (Ludo home, Local table, Multiplayer, Rules + a "Switch game" group with All games `/` and Chess `/dashboard`), a `HAK > Ludo > page` breadcrumb with links to `/` and `/ludo`, and brand link `/ludo`; the chess shell, nav, breadcrumbs and board-sizing classes are unchanged. `/` and `/ludo` use exact active matching.

### Rules and pure library

- `src/lib/ludo/{types,board,engine,bot,layout,protocol,validation,client}.ts` is pure TypeScript shared by browser and server (no Node/DOM in the rules files). House rules (Ludo King style): tokens start at `-1` in the yard; progress `0..50` on the 52-cell clockwise ring; `51..55` private home lane; `56` home. Roll 6 to leave the yard; exact roll to finish; overshoot is illegal. Landing on an opponent on an ordinary ring cell sends every opponent token on that cell home; safe cells are the four start squares and four star squares (`0, 8, 13, 21, 26, 34, 39, 47`); home lanes are private. Stacking is allowed and does not block. Extra roll on a 6, a capture or sending a token home (entering the home lane alone does not); three consecutive 6s forfeit the rest of the turn; a 6 with no legal move rolls again; a 1-5 with no legal move passes. First to bring all four tokens home wins immediately.
- Table sizes: 2 players use Red + Yellow (diagonal corners), 3 use Red + Green + Yellow, 4 use all four; clockwise order Red -> Green -> Yellow -> Blue. Board geometry is a 15 x 15 grid with yards at the corners, start ring indices 0/13/26/39 and shared pure layout (`computeTokenLayouts`) used by the board renderer, tests and hit targets.
- Bots (`chooseBotMove(state, level)`) have three levels: easy (mostly random), medium (captures, safety, home-lane progress, risk) and hard (adds attack potential, one-roll danger and stronger risk penalties). Bots use only legal moves from the same engine as humans.

### Local play and stats

- `LudoLocalGame` has a setup phase (2/3/4 players; Red is always "You" human; every other seat toggles human/bot; one global bot difficulty) and a playing phase with the board, seats/tokens/captures, turn card (big die, legal-move chips, action ticker), activity log (last 50 actions) and result card. Bot turns run in a cleaned-up `setTimeout` effect via `rollDice`/`applyMove`; stale closures are avoided because the effect re-runs per state.
- Stats live in `localStorage` under `chessverse_ludo_stats` (`src/stores/ludo-store.ts`): `totalGames`, `humanWins`, `botWins`, `passAndPlay`, and per-level `{ games, humanWins }` for bot games. `useLudoStats` uses `useSyncExternalStore` with a cached stable snapshot and a `storage` listener; a finished game is recorded once in `commit` when the winner first appears. No multiplayer or inferred numbers are mixed in, and there is no fake data before a game is finished.

### Live rooms (`/ludo` Socket.IO namespace)

- `server/ludo.ts` attaches a self-contained namespace to the same HTTP server (`attachLudo(io)` from `server/socket.ts`). In-memory only: 5-character room codes from the unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`; no DB and no web auth needed. Seats are claimed with a secret UUID token returned on join and stored in `sessionStorage` (`chessverse_ludo_token_<CODE>`); presenting it again reclaims the seat across refresh/reconnect. New joiners take a free seat while the room is `waiting`; anyone joining a full or in-progress room becomes a spectator. The host is the first human seat; explicit `ludo:leave` frees the seat outside `playing`, a disconnect/away host transfers to the next connected human in non-playing states, and a room is deleted when no human seats remain. Empty rooms are kept for a TTL (3 minutes) then swept.
- The server owns randomness and rules: `ludo:roll` calls the engine's `randomDie`, `ludo:move` validates the token index through the same engine. Clients never supply die values or board state. Commands use Socket.IO acknowledgements (`{ ok: true, ... }` or `{ ok: false, code, error }`); every accepted command broadcasts a fresh `PublicLudoRoom` snapshot (`ludo:room`). Bot seats and seats whose human has no live socket are advanced by a server-side driver (medium bot) through the same engine calls after a short delay. Rematch restarts with the same seats; after `finished`, host roster edits (add/remove bot) reopen the room to `waiting`.
- Chat: `ludo:chat` validates through the shared `chatMessageSchema` (trimmed 1-280 chars) with a 500 ms per-socket rate limit, keeps the last 50 messages in memory and replays them on join. It is never persisted. Errors are returned via ack and the `ludo:chat-error` broadcast.
- Voice: signaling-only relay on the namespace (`ludo:voice-join`, `ludo:voice-leave`, `ludo:voice-state`, `ludo:voice-signal`, broadcast `ludo:voice`; a snapshot of current voice participants is emitted on every successful join, including spectators). Audio is a WebRTC mesh in `useLudoVoice`: deterministic initiator by lexicographically smaller socket id, ICE candidate queueing, lazy peer creation from the participant list, and cleanup on leave/disconnect/unmount. `getUserMedia` is audio-only; mute disables the local track and broadcasts the muted flag; local speaking detection is a WebAudio RMS loop with a short hold and never leaves the browser. STUN defaults to Google's public servers; optional TURN is configured with `NEXT_PUBLIC_TURN_URL` / `NEXT_PUBLIC_TURN_USERNAME` / `NEXT_PUBLIC_TURN_CREDENTIAL` (comma-separated URLs). Unsupported browsers, missing/blocked microphones and signalling failures render plain messages; nothing pretends a call is live. No microphone audio is recorded or stored.

### UI components

- `LudoBoard` (15 x 15 CSS grid drawn with percentages, container queries, start arrows, safe stars, muted unseated corners, active-turn yard halo, legal-move hints computed from projected layouts, stacked token fans, decorative mode for use inside links), `Dice` (button when interactive, `role="img"` otherwise, remounts on `rollKey` for the roll animation), `LudoPlayers`/`LudoSeatCard`/`LudoAvatar`, `LudoTurnCard`, `LudoResultCard`, `ChatPanel`, `useLudoVoice`, `VoicePanel`, `LudoLocalGame`, `LudoLobby`, `LudoRoomClient`, `LudoOverview`, `GamePicker`.
- `LudoRoomClient` keeps one socket per `(code, name, retry)` and emits `ludo:join` on every `connect` so reconnects reclaim the seat; its effect cleanup only disconnects (explicit Leave emits `ludo:leave`) so React StrictMode's development remount cannot give up a seat. Reconnect/fatal states, waiting-room roster controls (host add/remove bots, start when at least two seats filled), spectator read-only view, result card with host-only rematch, and a right rail of seats, voice and chat mirror the chess room conventions. Voice and chat work for spectators too.
- `globals.css` gains the Ludo palette (`data-ludo-color` -> `--ludo-fill`/`--ludo-deep`/`--ludo-on`, `.is-muted` dims unseated corners), `.ludo-*` component classes, `.splash-wash`, and reduced-motion overrides.

### Honest gaps and verification

- Voice without TURN can fail on strict/symmetric NATs; configure TURN for those networks. Voice chat is untested with real microphones in headless browser verification (the unsupported/permission-denied paths were verified); a manual two-person mic check is still required.
- Rooms, chat and game state are in one socket process's memory (no persistence, moderation or multi-replica sharing). Local stats are per-browser `localStorage` only.
- Tests: `tests/ludo.test.ts` (26 tests: board geometry, movement/capture/safe cells/home/exact roll, extra rolls, three-six forfeits, stacking, winners, bot legality across levels and table sizes, layout stacking, action descriptions) and `tests/ludo-socket.test.ts` (12 integration tests: create/join/reclaim/spectators, roster edits, start/roll/move authority, rematch, chat validation/rate limit, voice join/leave/mute/signal/relay and late-joiner snapshot). Full `npm test` (158), `npx tsc --noEmit`, `npm run lint`, `npm run build` pass.
- Browser-verified: `/` splash, `/ludo` overview with real stats, `/ludo/rules`, `/ludo/multiplayer`, local setup and a full pass-and-play game to the result card (stats persisted), live two-tab room with host/guest seats, chat both ways, blocked-microphone message, start/roll/move sync, reconnect/reclaim after refresh, and spectator join; no console errors.

## D23 - Ludo visual overhaul, per-side dice docks and chess side selection

### Ludo board visuals and dice on the active team's side

- `LudoBoard` (D23) keeps the 15 x 15 percentage geometry, `computeTokenLayouts` token placement, hit targets and legal-move hints, but adds an optional `dice: LudoDiceControl` prop (`canAct`, `busy`, `onRoll`, `waitingLabel`). With `dice` supplied (non-decorative), the board frame renders two dice bands around the square board: Red left / Green right above, Blue left / Yellow right below — each dock on its own team's side matching its corner yard. Unseated corners keep an empty slot for alignment.
- Docks show idle seats as compact dark translucent pills (team-colour dot, name, optional Bot tag). Only the active side expands to show the ivory die, name, Bot tag and a prompt; when the side to move is this browser's seat the die is the roll button with `aria-label="Roll the die"` and the prompt reads "Tap here to roll the dice" (or "Tap a glowing token to move" in the move phase). During bot/opponent turns the die is presentational and the prompt shows the waiting label. A finished game shows idle docks (no active side), keeping the frame height stable.
- `LudoTurnCard` no longer owns a die or an `onRoll` prop: it keeps the whose-turn heading, rolled value chip, legal-move chips, action ticker and note, with hints updated to point at the die on the player's side of the board. `LudoLocalGame` and `LudoRoomClient` pass the `dice` control (`busy` wired to the room's pending roll/move) and their `--board-reserve` values grew by 7rem (local 28rem, room playing 24rem, room finished 28rem) to account for the two dice bands; the waiting-room preview and decorative boards (GamePicker, LudoOverview, rules, setup preview) render the frame without bands.
- Every seated yard now carries a white plate and a team label pill (`Ludo-yard-label`) inside the yard (`.ludo-yard-label`); unseated colours remain muted. Palette moved to vivid saturated colours for both dark and light themes (`--ludo-red/green/yellow/blue` plus deeps, `--ludo-paper`, `--ludo-frame-a/b`). The frame is a bright blue patterned backdrop (two diagonal stripe layers, yellow/red corner glows, top sheen) with a navy outer ring and glow. Start squares carry bold arrows, home lanes are saturated gradients, star safe cells show a gold star, and the centre is a four-colour conic with a gold crown badge.
- Liveliness: board frame entrance animation, active dock glow pulse (`is-can-roll`), CTA prompt pulse, dice roll/pip-pop (existing `rollKey` remount), active yard brightness plus halo pulse, legal token pulse, and a token landing pop on the token that just moved. All are disabled in the `prefers-reduced-motion` block.

### Chess multiplayer side selection (White / Black / Random)

- Pure helpers `src/lib/multiplayer/sides.ts`: `SIDE_PREFERENCES = ["white","black","random"]`, labels, `resolveHostColor(preference, randomBit)` (even -> White, odd -> Black), `openSeatColor(whiteFilled, blackFilled)` (the first open side), `oppositeColor` and `colorLabel`.
- `createGameSchema` adds `sidePreference` defaulting to `"white"` so older clients keep the original behaviour. `MultiplayerGame` now has nullable `whitePlayer`/`blackPlayer` and stores `sidePreference`; `createMultiplayerGame` resolves the host colour (random from `randomBytes(1)[0] & 1` server-side), fills that seat, leaves the other empty, and returns `hostColor` with the room id and invite token. `toSummary`/`getGameForViewer` and `GET /api/multiplayer/[roomId]` are null-safe and derive `viewerColor` from the actual slots (host fallback).
- `gameState.ts` makes `whiteName`/`blackName` and public `players.white`/`players.black` nullable and writes "Waiting for opponent" into the empty seat's PGN header. `server/socket.ts`: `seatColor` matches slot ids first then host fallback; `handleJoin` uses `openSeatColor`, rejects only when both seats are full, persists the guest into the open color's slot, seats the socket in that colour (`game:you`), starts the clock with White to move when the game becomes active, and authorization is null-safe. So host Black -> first joiner takes White -> White moves first.
- UI: `LobbyClient` has a 3-button "Your side" selector (White / Random / Black with `aria-pressed` and a hint per option) that posts `sidePreference`, then names the resolved host colour and opposite seat in the created card; the games list labels seats with colours. `JoinGate`/`join` page resolve the open seat from DB slots and show "created ... as Black — you will play White" and "Take the White seat". The room waiting card shows "You are playing {colour}" / "Waiting for {open seat}" and spectators see "Take the {open seat} seat" / "Join as {colour}"; `useMultiplayerRoom` PGN metadata is null-safe. `/multiplayer` description updated.
- Tests: `tests/multiplayer-sides.test.ts` (10 tests) covers colour resolution, schema defaults/validation and waiting/active public state for both host colours. Full `npm test`: 168/168. `npx tsc --noEmit` and `npm run lint` pass. Docs: this entry, `README.md`, `docs/ROADMAP.md`.

## D24 - Ludo die, board sounds and liveliness polish

### Darker, animated die

- The die (`.ludo-die`) moved from the ivory cube to a glossy dark amber/bronze cube (`radial-gradient(125% 125% at 30% 14%, #ffdf8c 0%, #eda423 28%, #bd6d07 60%, #713700 100%)`) with a dark outline, warm glow ring, drop shadow and a white gloss band drawn by `.ludo-die::after` behind the pips. Pips are near-black (`#4a3a20 -> #1b1204 -> #030200`), larger (padding 13%, gap 7%) with an inset shadow, so faces read clearly at dock size.
- `Dice.tsx` now flickers the pips through random faces while the die tumbles (`FACE_FLICKER_MS = 55`, `SETTLE_MS = 390`, cleared in effect cleanup, skipped entirely under `prefers-reduced-motion`), settling on the real `value`. This works from state rather than click handlers so bot and opponent rolls animate too.
- CSS: the 640 ms multi-hop tumble `ludo-die-roll` replaces the 460 ms roll and the pip pop is shortened to 180 ms; a roll-ready die gets `ludo-die-idle` (gentle 1.7 s wiggle) on `.ludo-dice-dock.is-can-roll`, and the dock combines `ludo-dock-pop` with the existing `ludo-dock-glow` (glow delayed until the pop finishes). A rolling die in a roll-ready dock combines `ludo-die-roll` then `ludo-die-idle`.

### Real sound cues

- `scripts/generate-sounds.mjs` adds `makeDice()`: nine hard plastic clicks (band-passed noise burst + short high thump, seeded, decaying gain) over 430 ms, added to `SOUNDS` as `dice` and validated in `verify` (at least 5 onsets between 350 and 450 ms). Regenerating writes eleven WAVs; `public/sounds/dice.wav` is 37,970 bytes, peak 0.85, eight detected onsets. `public/sounds/README.md` updated.
- `useMoveSound.ts` gains `"dice": "/sounds/dice.wav"` in `SoundKind`/`SOURCES`, reusing the existing pooled/volume/`moveSounds`-gated player.
- Pure cue mapping `src/lib/ludo/sounds.ts`: `ludoSoundSnapshot(state)` captures `{ rolls, moves, winner }`; `ludoSoundCues(previous, next)` returns `[]` for the first snapshot or any unchanged/rematch transition (`rolls`/`moves` counters only move forward within a game), `"dice"` when `rolls` rises, `"move"` / `"capture"` / `"home"` when `moves` rises with a move action (capture wins if both), and `"win"` when `winner` goes from null to a colour.
- `src/hooks/useLudoSounds.ts` maps cues to the audio pool: dice -> `dice`, move -> `move`, capture -> `capture`, home -> `promote`, win -> `win` after a 180 ms delay so the final move sound lands first (timer cleared on cleanup). Wired into `LudoLocalGame` (`useLudoSounds(state)`) and `LudoRoomClient` (`useLudoSounds` on room state while `playing`/`finished`), so own, bot and opponent actions all cue identically; the shared `moveSounds` setting and autoplay-failure swallowing are inherited.
- `tests/ludo-sounds.test.ts` (8 tests) covers first-snapshot silence/null state, dice, plain move, capture (not also move), home, home+win, forfeit/no-move rolls only cue dice, and silent unchanged rebroadcast plus silent rematch reset.

### Extra board liveliness

- `LudoBoard` renders a keyed `.ludo-fx` overlay (`is-capture` or `is-home`, tinted by the mover's colour) under the tokens whenever the latest action captured or reached home, re-triggering per move: `ludo-fx-capture` is a 560 ms inner shockwave/glow, `ludo-fx-home` a 720 ms golden radial burst. `LudoResultCard` renders 16 colour confetti pieces (`.ludo-confetti-piece`, falling 1400 ms with per-piece delay, drift and spin) behind the winner header and a `ludo-result-trophy` pop on the trophy icon.
- Ambient motion: `.ludo-board-frame::before` sheen sweeps every 5.5 s (`ludo-frame-sheen`), the active yard breathes (`ludo-yard-breathe`, 1.016 scale), safe-cell stars twinkle (`ludo-star-twinkle`). `LudoBoard` stacking keeps the sheen behind the bands/board (`isolation: isolate`, `z-index`).
- All new animations/selectors are included in the `prefers-reduced-motion` disable block (frame sheen, active yard, stars, fx overlays, die/pips/dock, trophy, confetti).

### Verification

- `npx tsc --noEmit`, `npm run lint`, `npm test` (176/176, 45 suites) and `npm run build` pass.
- Browser-verified on `/ludo/play` (local table, 2 and 4 players): computed die background/pips are the new palette, idle wiggle then roll animation names, pip faces visibly shuffle during a roll, `window.__played` records `/sounds/dice.wav` on both the human roll and a bot roll, `/sounds/dice.wav` serves 200 `audio/wav` (37,970 bytes), computed animation names for frame sheen, active yard, star twinkle, capture/home fx, confetti, trophy and dock pop/glow; yard labels do not overlap tokens, no horizontal overflow, no console errors. Live-room sound wiring uses the same `useLudoSounds` hook over the socket-driven `room.state` and was verified by code review and the pure cue tests (live audio output is browser-policy dependent and not asserted headless).
- Known limits: sounds depend on the browser allowing playback after the first user gesture (same as chess); confetti/fx celebrate what the state reports (no extra particle system); the dice file adds ~38 KB to the public assets.

## D25 - Ludo dice skins, always-visible roll results, bigger board, touch polish and a softer die sound

### Dice skins

- `src/lib/ludo/diceSkins.ts` defines six selectable die skins - `golden` (default), `ivory`, `ruby`, `sapphire`, `emerald` and `obsidian` - each with a name, description and CSS custom properties (`--die-*`). `Dice` renders the skin through those variables, so the dock die, the TurnCard result die and every picker preview stay visually identical.
- `settings-store` persists `diceSkin` inside the existing `chessverse-settings` blob (still hydration-safe: unknown/malformed stored values fall back to `golden` through `resolveDiceSkin`). `DiceSkinPicker` is a reusable radio group (`role="radiogroup"`, each option `role="radio"` with `aria-checked`) used in three places: the local table rail (`variant="compact"`), the live-room rail, and a new "Ludo dice" card in `/settings`. Selecting a skin updates all dice immediately and persists for this device.

### Roll stays visible without leaking to the wrong player

- `src/lib/ludo/roll.ts` derives roll presentation purely from `LudoState`: `rollPresentation(state)` returns the rolled value, the colour who rolled it, the outcome (`move`, `no-moves`, `forfeit`), whether the number is shown in the board dock (`phase === "move"`), whether the player rolls again, and a note for pass/forfeit; `dockDiceValue(state)` returns the face only when the active dock owns it (move phase) and `null` otherwise.
- `LudoTurnCard` shows the result whenever the last action was a roll and the game is not finished, including no-legal-move passes and third-six forfeits, and also while a move is pending. `LudoBoard`'s dock shows the rolled face only during `phase === "move"`; after a pass or forfeit the dock is blank for the next player, so a 3 never appears on the opponent's die. Results show in the rail on desktop and directly below the board on phones.

### Board size, layout and touch

- Local and live-room playing views put the board alone in the main column and move everything else to the rail: TurnCard/ResultCard first, then Players/Seats, Dice skin, Table/Voice, Activity/Chat. The Ludo `.board-fit` reserve dropped from `28rem` (D23) to `14.6rem` with `--board-max: 50rem`, and playing/finished rooms use the same values; the waiting-room preview uses `16.5rem`/`46rem` to leave space for its "Get the table ready" card. On a 1440x900 desktop the board grew from 602 px to a measured 642 px (no page scroll), and 768 px at 1920x1080/focus mode; at 1366x768 it is 510 px, also without scroll. On phones the PageContainer (`px-2.5`) and frame padding keep the inner board edge-to-edge at 358 px at 390 px viewport - matching the chess board (356 px at the same viewport).
- Touch playability: the whole active roll dock is a single `<button aria-label="Roll the die">`, legal tokens get an expanded pseudo-element hit area without changing visuals, legal-move chips are at least 40 px tall with `touch-action: manipulation`, and the new skin options are included in the `prefers-reduced-motion` block.

### Warmer dice sound

- `scripts/generate-sounds.mjs` `makeDice()` is now a warm wooden/felt tumble: a low-passed felt-noise roll bed under seven soft band-passed knocks (about 820-1240 Hz friction over 152-226 Hz low thumps with 4 ms attacks), finished with a 2.2 kHz low-pass. The dice validation now insists on 5-8 onsets, 380-460 ms, a dominant frequency of 110-1500 Hz and no more than 16% of energy above 2.2 kHz. Regenerated `public/sounds/dice.wav` is 38,852 bytes (under the 40 KB cap), 440 ms, 7 detected onsets and a 137 Hz dominant frequency.

### Verification

- Added `tests/ludo-dice-roll.test.ts` (7 tests: skin resolution/fallback, idle/move/finished presentation, no-move pass keeps the number but not in the next dock, no-move six rolls again, third-six forfeit still shows the 6). `npx tsc --noEmit`, `npm run lint`, `npm test` (187/187, 49 suites) and `npm run build` pass.
- Browser-verified on `/ludo/play` at 1440x900, 1920x1080, 1366x768, 390x844 and 360x740 (normal and focus mode): computed layout/board sizes above, no horizontal overflow and no console errors; rolling at 1440 showed "Amber Bot rolled 1 - No legal move - turn passes." in the TurnCard with the die, a blank next-player dock, and a 6 move showing "Die showing 6" in the dock; selecting Ruby/emerald persisted `diceSkin` and recoloured dock and result dice; `/settings` lists all six skins and persists the choice. Live rooms were verified end-to-end against the real Socket.IO server: lobby create -> waiting room -> add bot -> Start game -> roll, with the board/TurnCard/dice-skin rail in both desktop and 390 px mobile layouts. `public/sounds/dice.wav` verification passes inside `node scripts/generate-sounds.mjs`.

## D26 - Chess check-highlight fix, real draw rules, and eight piece sets with live preview

### No phantom check highlight

- Root cause: `selectStatus` in `src/stores/game-store.ts` cached status by `${startFen}#${viewPly}`. A different line reaching the same ply inherited the earlier line's status, including `checkSquare`, so a king square stayed red after branching or starting a new game at the same ply count. The cache key is now the full replayed SAN line (`${startFen}#${line}`), and status is computed by replaying the line from the start (`positionAfterHistory`).
- `positionAfterHistory(startFen, sans)` in `src/lib/chess/game.ts` builds the position by moving through SAN history, which also gives chess.js the move history required by history-dependent rules. `selectStatus` uses it; `/play` derives its position from replayed history (not a bare `new Chess(fen)`); `GameReplay` now reads the store's `selectStatus`; `ChessboardPanel` combines `storeStatus.isGameOver || chess.isGameOver()` so full-history draws end the board even though the local position-only instance cannot see them.

### Threefold repetition, stalemate, insufficient material and 50-move draws

- With history preserved, `getGameStatus` now reports `Draw by threefold repetition`, `Stalemate`, `Draw by insufficient material` and `Draw by fifty-move rule` (in addition to existing checkmate) with result `1/2-1/2`, and both local and multiplayer paths share the same `getGameStatus` logic. Multiplayer already rebuilt positions by replaying stored SANs on the server.
- Added `tests/chess-rules.test.ts` (6 tests): threefold repetition detected only with replayed history, stalemate and insufficient material, 50-move rule, checkmate result/check square, and a regression test asserting that a quiet line at the same ply count as a checking line has `checkSquare === null`.

### Eight original piece sets across four silhouette families

- `src/components/chess/pieces/geometry.tsx` now contains four original 45x45 SVG families - `classic` (balanced house shapes), `staunton` (carved wooden tournament profile), `neo` (bold flat silhouettes in the chess.com mould) and `tournament` (crisp outlined pieces in the lichess mould) - each with pawn, knight, bishop, rook, queen and king. No third-party Cburnett/CBY-SA artwork is bundled; everything remains original to this repo.
- `src/lib/chess/piece-sets.ts` combines the families with palettes and line treatments into eight sets: Classic, Staunton, Neo, Tournament, Alpha, Modern, Minimal and the new Royal (cream and gilded violet). `renderPiece` now takes a family and stroke/detail line widths so dark and light pieces can have different detail colours.
- `/board-studio` replaced the Preview/Apply workflow with clickable `PieceSetCard` buttons in a 1/2/4-column responsive grid. Each card renders all 12 real white and black pieces for that set (6x2 preview grid) and applies the set immediately on click with `aria-pressed` state and a toast; the separate preview state/buttons were removed. The same set data drives play, promotion dialog and settings.

### Verification

- `npx tsc --noEmit`, `npm run lint`, `npm test` (187/187, 49 suites) and `npm run build` pass.
- Browser-verified on `/play`: 1. e4 f6 2. Qh5+ highlights e8 with `var(--board-check)` and shows "Check"; after starting a new game and playing 1. e4 e5 2. Nf3 (same ply count) e8 has no check overlay and no check text; a full threefold sequence (Nf3 Nf6 Ng1 Ng8 repeated) shows "Draw - Draw by threefold repetition". On `/board-studio` all 8 piece cards render 12 pieces, clicking Neo sets `aria-pressed`, updates `chessverse-settings` (`pieceSet: "neo"`) and shows the applied toast; inspected screenshots confirm the four families are visually distinct. No console errors in any run.

## D27 - Checkers (English draughts), live rooms, voice and shell navigation

### Rules engine and coordinates

- `src/lib/checkers/types.ts` defines the shared types: `board` (64 cells), `turn`, `chain`, `winner`, `winReason` (`no-pieces | no-moves | resign`), `drawReason` (`forty-move | repetition`), `lastMove`, `history`, `quietPlies`, `positionCounts`, `moves` and `captures`. `src/lib/checkers/engine.ts` is pure and shared by the browser, bot, bot driver and socket server.
- Red occupies rows 5-7 and moves upward; Black occupies rows 0-2 and moves downward; Red moves first. Only dark squares (`(row + col) % 2 === 1`) are playable. Men move one square diagonally forward but capture along all four diagonals; kings move and capture one square in any diagonal direction. Captures are mandatory and a chain must continue from the landing square until no further jump exists for that piece. Promotion to king ends the turn and chain immediately. A side with no pieces or no legal move loses; resignation awards the win to the opponent; 80 quiet half-moves (40 moves each) or threefold repetition draws. `turn` switches to the opponent when a turn completes even if the result is terminal; during a chain `turn` stays with the mover and `moves` does not increment; `lastMove.path` accumulates chain landings and `lastMove.to` is the latest landing.
- Coordinate helpers: `squareName` maps row 0 to rank 8 and column 0 to file a; `parseBoard(rows)` accepts `r/R/b/B/.` (`_` and `-` also empty) and rejects pieces on light squares.

### Bots, local table and sound cues

- `src/lib/checkers/bot.ts` exposes `chooseBotMove(state, level, rng)`: easy chooses a random legal move, medium searches 2 plies, hard searches 4 plies with alpha-beta pruning. Evaluation covers material (man 100, king 165), advancement, centre control and back-row guard; move ordering tries captures and promotions first. Bots always play legal moves and continue open chains.
- `/checkers/play` (`CheckersLocalGame`): Red is always the human "You"; Black toggles between human pass-and-play (`Player 2`) and a bot (`Onyx Bot`) on easy/medium/hard. The bot timer runs 650 ms after each Black turn or chain step. Resign is offered on human turns with confirmation; restart and setup changes confirm too. Finished games record once through `recordLocalGame({ passAndPlay, result, level })`, where `result` is `draw`, `human` (Red wins or pass-and-play) or `bot`.
- Local stats live in `localStorage` under `chessverse_checkers_stats` (`src/stores/checkers-store.ts`): `totalGames`, `humanWins`, `botWins`, `draws`, `passAndPlay` and per-level `{ games, humanWins, draws }` so draws count in games without inflating wins. The store snapshot is cached and listens to `storage`; nothing is faked before a game finishes.
- `src/lib/checkers/sounds.ts` derives cues (`move | capture | promote | win | draw`) purely from state transitions; `useCheckersSounds` plays them through the existing pool and respects the shared move-sounds setting. It stays silent on first load and rematch resets.

### Live rooms (`/checkers` Socket.IO namespace)

- `server/checkers.ts` attaches a self-contained namespace after Ludo (`attachCheckers(io)`). Rooms are in-memory with TTL sweeps, 5-character codes from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (`^[A-HJ-NP-Z2-9]{5}$`), and fixed seats `red`/`black`. The creator takes Red and hosts; the second human takes Black; later joiners become spectators. Seat tokens are stored per room in `sessionStorage` (`chessverse_checkers_token_<CODE>`) and reclaim seats after refresh/reconnect; display name and last room use `chessverse_checkers_name` and `chessverse_checkers_last_room_<CODE>`.
- Host controls: add a Black bot (level easy/medium/hard), update its level, or remove it while waiting; `add-bot` updates an existing bot and reopens a finished room to waiting. Start requires both seats filled. Only the host may start or rematch. Resign is allowed for any seated human (including against a bot) and awards the win to the opponent.
- The server validates every move with the pure engine (clients send only `{ from, to }`), owns turn/chain/result state, and drives bot seats plus disconnected humans after a delay (medium if `botLevel` is null). Every accepted command broadcasts `PublicCheckersRoom`; commands use acknowledgements.
- Chat: `checkers:chat` validates trimmed 1-280 character text with a per-socket rate limit, keeps the last 50 messages in memory and replays them on join; never persisted. Voice: signaling relay (`checkers:voice-join`, `checkers:voice-leave`, `checkers:voice-state`, `checkers:voice-signal`, `checkers:voice` roster) with a WebRTC mesh in `useCheckersVoice` using the same deterministic initiator, ICE queue, STUN + optional `NEXT_PUBLIC_TURN_*`, mute state and local speaking detection as Ludo. Unsupported browsers and blocked/missing microphones show plain messages.

### UI, shell navigation and splash

- `CheckersBoard` renders an 8×8 grid of accessible square buttons in a walnut frame with cream/green squares, glossy red/black disc pieces, crown kings, legal-source rings, quiet/capture destination markers, chain selection and last-move/captured-square highlights; decorative mode powers the splash, overview, rules and waiting previews. `CheckersPlayers`, `CheckersTurnCard`, `CheckersResultCard` (trophy pop + confetti), `ChatPanel` and `VoicePanel` mirror Ludo conventions. `globals.css` adds `--checkers-*` tokens (dark and light themes), `data-checkers-color` -> `--checkers-fill/--checkers-deep/--checkers-on`, board/piece/seat/avatar/chip/confetti classes, animations and reduced-motion overrides.
- Routes: `/checkers` overview (hero, local record with draws and per-level W/D/L, ways to play, highlights, rules summary), `/checkers/play`, `/checkers/multiplayer` lobby (display name, create, join by code, last-room link, features), `/checkers/room/[code]` live room (waiting preview, host bot controls and level selector, start, playing board with turn card, finished result with host rematch, resign dialog, seat cards with You/Host/Away/voice badges, chat/voice rail, reconnect states) and `/checkers/rules`.
- `AppShell` gains Checkers nav groups, a Checkers breadcrumb (`HAK › Checkers › page`), Checkers page labels and switch-game links between Ludo and Checkers; the brand links back to `/`. The chess sidebar gains an “Explore games” group linking All games (`/`), Checkers (`/checkers`) and Ludo (`/ludo`). `/` (`GamePicker`) is now a three-game splash with real Chess, Ludo and Checkers preview boards, feature chips and last-room links for both Ludo and Checkers; root metadata mentions all three games.

### Verification and honest gaps

- Tests: `tests/checkers.test.ts` (37 tests: setup/coordinates, movement, mandatory captures, multi-jumps, promotion, kings, wins/draws/resignation, descriptions, bots and sound cues) and `tests/checkers-socket.test.ts` (14 integration tests: rooms/seats, host controls, leave/host transfer/TTL, move authority/chains/promotion, bot and away drivers, rematch, resignation, chat and voice relay). `npx tsc --noEmit`, `npm run lint`, `npm test` and `npm run build` pass.
- Honest gaps: Checkers rooms/chat/voice signaling live only in the single socket process's memory; local stats are per-browser `localStorage`; live voice still needs a manual two-person microphone check (unsupported and blocked-microphone paths are verified in headless browser checks), and strict NATs may require TURN.

## D28 - UNO (local, bots, live rooms, poker-table POV) and classification v3

### UNO rules engine

- `src/lib/uno/` is pure TypeScript shared by the browser, bots, bot driver and socket server: `types.ts`, `engine.ts`, `bot.ts`, `sounds.ts`, `protocol.ts`, `validation.ts`, `client.ts`.
- House rules: standard 108-card deck (one 0 and two 1-9 of each colour, two Skip/Reverse/Draw Two per colour, four Wild and four Wild Draw Four), 7 cards each, 2-10 players (humans and bots); player 0 starts and draws/plays from the seeded shuffle (`rngState` is part of the state so every replay is deterministic).
- Matching: play a card matching the top card's colour or rank (number, Skip, Reverse, Draw Two); Wild and Wild Draw Four match anything. Skip skips the next active player; Reverse flips direction and acts as Skip with two active players; Draw Two makes the next active player draw two and lose their turn. Wild Draw Four is legal only when the player holds no card of the active colour, and makes the next active player draw four and lose their turn. There is no stacking: a draw card is always answered by drawing.
- Drawing: draw one card; if it is playable the player may play it or pass, otherwise the turn ends automatically. If the deck empties, the discard pile (except its top card) is reshuffled into the draw pile.
- UNO call: `call-uno` is allowed only while holding exactly two cards before playing. Playing down to one card with `unoCalled` set is safe; without it the player immediately draws two. The flag resets on draw, pass, turn change and Wild colour choice.
- First-card rules: Wild -> player 0 chooses a colour then plays; Skip -> player 0 is skipped; Reverse -> direction flips and play starts with the next active player; Draw Two -> player 0 draws two and is skipped; Wild Draw Four is reshuffled and redrawn.
- First to empty their hand wins. Resigning eliminates a player and returns their hand to the draw pile; the last active player wins. There are no draws.
- `publicUnoState(state, viewerSeat)` redacts everything per viewer: own `yourHand`, other players' hand counts, no draw pile or RNG state; `getPublicPlayableCardIds(state, viewerSeat)` recomputes legality from the redacted view. `tests/uno.test.ts` and `tests/uno-support.test.ts` cover deck composition, shuffle determinism, every action and effect, first-card rules, draw-one/play-or-pass, UNO call/penalty, win/resignation, redaction, bot legality/strength and sound cues.

### UNO local table, live rooms and UI

- Local table `/uno/play` (`UnoLocalGame`): 2-10 seats, seat 0 is "You", every other seat toggles human (pass-and-play) or a bot on easy/medium/hard; bots act on a cleaned-up timer through the same pure engine. Pass-and-play hands are hidden behind a "Show hand" privacy gate. Restart/resign have confirmations; finished games record once in `localStorage` under `chessverse_uno_stats` (`totalGames`, `humanWins`, `botWins`, `passAndPlay`, and per-level `{ games, humanWins }`; `passAndPlay` means no bots were seated).
- Overview `/uno` (`UnoOverview`): hero, real local record, ways to play, rules summary and a decorative table preview. Rules `/uno/rules`: full rule reference (setup, matching, action cards, drawing, UNO call, wins/resignation, controls).
- Live rooms `/uno/multiplayer` (lobby) and `/uno/room/[code]` (`UnoRoomClient`): no account needed. 5-character room codes from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`; the creator takes seat 0 and hosts, later humans fill seats while the waiting room has room (up to 10 total humans + bots), and anyone joining a full or in-progress room becomes a spectator. Seat tokens live in `sessionStorage` under `chessverse_uno_token_<CODE>` and reclaim the seat after refresh/reconnect; display name under `chessverse_uno_name` and last room under `chessverse_uno_last_room_<CODE>`.
- Host controls while waiting: add a bot (easy/medium/hard), change a bot's level, remove a bot or an empty seat, start when at least 2 seats are filled. After `finished`, host bot/seat edits reopen the room to waiting; host-only rematch restarts with the same seats. Seated humans can resign.
- `server/uno.ts` attaches the `/uno` Socket.IO namespace: in-memory rooms with TTL sweeps, server-authoritative actions validated with the shared engine and Zod schemas (`validation.ts`), a server bot/away driver (disconnected humans are auto-played after a delay), and acknowledgements `{ ok: true, ... } | { ok: false, code, error }`. Events: `uno:create/join/leave/add-bot/update-bot/remove-seat/start/rematch/reopen/action/chat/voice-join/voice-leave/voice-state/voice-signal`; broadcasts `uno:room`, `uno:chat`, `uno:chat-error`, `uno:error`, `uno:voice`, `uno:voice-signal`. `tests/uno-socket.test.ts` (15 integration tests with a real Socket.IO server and clients) covers rooms/seats/reclaim, spectators, roster edits, start/action authority, bot and away drivers, rematch/reopen and resignation.
- Chat keeps the last 50 messages in memory (1-280 chars, 500 ms per-socket rate limit, replay on join) and is never persisted. Voice is a WebRTC mesh signalled through the `/uno` namespace with STUN by default and optional TURN via `NEXT_PUBLIC_TURN_*`; `useUnoVoice` uses deterministic initiator ordering, ICE candidate queueing, mute state and local speaking detection, with plain messages for unsupported browsers or blocked microphones. `tests/uno-chat-voice.test.ts` covers chat/voice validation and relay helpers. Both are open to spectators too.
- Sounds (`src/lib/uno/sounds.ts`, `useUnoSounds`): pure cue derivation from `{ actionSeq, winner }` snapshots - play / special / draw / penalty / UNO / win. First snapshot, unchanged state and rematch reset stay silent; all cues go through the existing shared audio pool (`move`, `check`, `tick`, `capture`, `promote`, `win`) and respect the `moveSounds` setting.
- Poker-table POV redesign (`UnoBoard`, `UnoHand`, `UnoCard`): the table is an oval felt with the viewer anchored at the bottom. Other seats are placed around the rim by their relative seat offset (`angle = 90 + direction * offset * 360 / players`, positioned from x/y radii), so the whole ring mirrors when direction reverses, and each seat card shows avatar, name, hand count, Bot tag, active-turn dot, a fanned mini row of face-down cards (capped at 5), and UNO / Out / Away flags. A spectator has no anchor and sees every player around the table. The centre holds the draw pile (clickable when drawing is legal, with count badge) and the discard pile with an active-colour ring; meta chips show direction, active colour and player count, followed by the latest-action ticker and live status line. The viewer's hand sits in a dock below the felt with a header (avatar/name/count, Your turn / UNO called badges) and a fanned arc of cards: each card is rotated/lifted by its distance from the centre via inline CSS variables (`--fan-rot`, `--fan-lift`, `--fan-z`), neighbours overlap through a negative margin driven by container-query units (`--uno-fan-overlap`), playable cards lift and scale on hover/focus, and hands over 11 cards become horizontally scrollable (`.is-crowded`). Tables with 7+ players switch to compact seat cards and 8+ widen the placement radii. Callers (`UnoLocalGame`, `UnoRoomClient`) feed the same component, so local and live play behave identically. All new animations/transitions are disabled under `prefers-reduced-motion`.
- Shell and splash: UNO appears in the `/` game picker (real table preview + last-room link), the chess "Explore games" group, the Ludo/Checkers/UNO switch links, the `AppShell` UNO nav/breadcrumb/labels, and page metadata.

### Chess classification v3 and opening book

- `CLASSIFICATION_VERSION = 3` in `src/lib/chess/classify.ts`. Ordinary move labels are graded by **win-probability loss** in percentage points (`winProbability(cp) = 100 / (1 + exp(-0.00368208 * cp))`, mover-relative and clamped at 0) with thresholds `excellent <= 2pp`, `good <= 5pp`, `inaccuracy <= 10pp`, `mistake <= 20pp`, above that `blunder`. Centipawn loss is still recorded and the Gaussian accuracy estimate (`sigma = 60cp`) is unchanged.
- Brilliant requires the engine's first choice, win-probability loss <= 2pp, uniqueness margin >= 150cp, a real measured sacrifice >= 200cp and `evalAfter >= -200cp`; the v2 quiet-gain path was removed. Great requires the engine's first choice, win-probability loss <= 2.5pp, margin >= 100cp, and either a sacrifice >= 100cp or a save (before win probability <= 40% and after >= 45%); the generic evaluation-gain path was removed.
- Uniqueness margins only compare MultiPV alternative lines reported at the same final search depth as the primary evaluation: `src/lib/engine/stockfish.ts` filters collected lines at `bestmove` to the primary line's `lastInfo.depth`, and `src/lib/analysis/rows.ts` filters lines to `line.depth === before.depth` and clamps `marginCp` at 0. No comparable alternative line means no margin and no brilliant/great.
- `src/lib/chess/openings.ts` was expanded (~150 verified legal lines) across open games, Sicilian/French/Caro-Kann/Scandinavian/Pirc/Modern/Alekhine, closed games (QGD/QGA/Slav/Semi-Slav/Gruenfeld/Nimzo/Bogo/Catalan/KID/Dutch/Benoni/Benko/London/Trompowsky) and flank openings; the illegal Alekhine Four Pawns line was fixed. `tests/openings.test.ts` replays every line through chess.js and asserts legality, canonical SAN (including `+`/`#`), unique move sequences, longest-prefix identification and the 4-ply King's Gambit Accepted prefix.
- `docs/CLASSIFICATION.md` was rewritten for v3; `ClassificationBadge` hints/board badges and `coach.ts` save wording follow the win-probability wording. Tests: `tests/classify.test.ts` (win-probability curve and loss, v3 brilliant/great rules, win-probability threshold boundaries, black perspective), `tests/analysis-rows.test.ts` (end-to-end granted great/brilliant, withheld without evidence, stale-depth filtering), `tests/analysis-coach.test.ts`, `tests/analysis-report.test.ts`.

### Verification

- `npx tsc --noEmit`, `npm run lint`, `npm test` (329/329, 76 suites) and `npm run build` pass.
- UNO tests: `tests/uno.test.ts`, `tests/uno-support.test.ts`, `tests/uno-socket.test.ts` (15), `tests/uno-chat-voice.test.ts`. Browser verification covers local and live UNO (desktop + mobile, spectator, reload/reclaim), the poker-table layout, no overflow and no console errors.

## D29 - DoodleRush (multiplayer-only real-time drawing and guessing)

### Product rules and honesty

- DoodleRush is **multiplayer-only**: there are no bots, no AI opponents, no fake participants and no local/single-player mode. Every player in a room is a real human who joined over Socket.IO. Rooms need **2-10 players including the host**; an 11th join is rejected (`RoomFull`), and the host cannot start with fewer than 2 active players.
- Routes: `/games/doodlerush` (landing: profile, create private room, join by link/code, last-room pointer), `/games/doodlerush/room/[code]` (lobby → word choice → drawing → turn results → final leaderboard, with `?invite=<token>`), and `/games/doodlerush/rules`.
- A new seat requires the full invitation link (`?invite=<raw token>`). A bare room code only works in a browser that already holds a seat token (or invitation) for that room; `doodle:preview` lets the landing page explain that the room exists and is private without granting access. Invitation tokens are stored server-side as SHA-256 hashes; the raw token is returned only to the host and is never echoed in room broadcasts. Seat tokens are separate from the invite token, so kicking a seat bans that token hash without invalidating the room invitation.
- Client storage: `chessverse_doodlerush_token_<CODE>` (sessionStorage seat token), `chessverse_doodlerush_invite_<CODE>` (invitation token, written only after the server accepts a join), `chessverse_doodlerush_last_room`, `chessverse_doodlerush_name`, `chessverse_doodlerush_avatar`, and `chessverse_doodlerush_mute`. A first-time invite visitor must finish the name/avatar gate; typing a draft name alone does not auto-join. Only `NameTaken`/`Invalid` profiles are editable from the fatal screen; missing, invalid or banned invitations show "Invitation required" with a link back to the landing page.
- Lobby: room name, player cards with avatars and host/ready/away indicators, `N/10 players`, copyable invite link, host-editable settings (validated again on every patch), ready toggle, host start, kick with confirmation, close room with confirmation, leave/rejoin, and host migration when the host disconnects for `30s`.
- Settings: rounds `1-5` (default 3), drawing duration `30/45/60/80/100/120s` (default 80), word choices `2/3/4` (default 3), hints `0-3`, difficulty `easy/medium/hard/mixed`, categories `animals/food/objects/technology/sports/movies/places/nature/professions/everyday/mixed`, and optional custom words. Custom words are trimmed, normalized, deduplicated and validated server-side; the public view exposes only `customWordCount`, never the words themselves.
- Turn progression: each match shuffles a fixed initial turn order (`turnOrder`); every active player draws once per round; each new round rotates the start (`A B C D` → `B C D A`) by `(round - 1) % N`. A drawer with no pick gets an auto-picked choice at the 15s choice deadline. A disconnected drawer is skipped after `12s`; a drawer who leaves mid-match finishes the turn. Each turn is `choosing → drawing → turn-results` (5s) → next turn or `finished`.
- Word secrecy: the word bank (`src/lib/doodlerush/words.ts`) runs only on the server. Per-viewer room snapshots (`doodle:room`) expose `wordChoices` only to the drawer during `choosing` and `secretWord` only to the drawer during `drawing` (and to everyone only during `turn-results`). Guessers see a masked pattern (`null` for hidden letters) plus the category during drawing. A new match (including a rematch) clears the room chat log and emits `doodle:chat-reset`, so words revealed by the previous match's "Round over" messages cannot leak into a fresh match.
- Guessing and chat: Enter submits, empty guesses are ignored, lengths and per-socket rate limits are enforced (guesses `300ms`, chat `1000ms`). Matching is case-insensitive normalized exact match or a listed alias — no broad partial matching. Wrong guesses appear in chat; a correct guess announces that the player guessed without revealing the word, and locks that player out of further guessing/chat until the turn ends. The drawer cannot post chat containing the secret word or its aliases. Reporting a message flags it to the room, and notifications can be muted locally.
- Server-authoritative scoring: a correct guesser earns `max(50, round(1000 * remainingMs / durationMs))`; the drawer earns `100` per correct guesser; points are computed only on the server, scores broadcast immediately, and client-submitted scores, words or timers are never trusted. Early turn end happens when every eligible guesser has guessed. Final results include the winner, rankings with score/correct guesses/drawer points, best drawer, fastest guess, turns completed and rounds played. Match history is persisted through `onMatchFinished` to `DoodleRushGameHistory` (wired in `server/socket.ts`); live rooms are ephemeral with TTL sweeps (empty rooms expire after 3 minutes).

### Canvas protocol and rendering

- Canvas uses logical `1200 × 800` coordinates and normalized points. The drawer can use mouse, touch or pen (pointer events, pointer capture, single active stroke) with brush, eraser, whole-canvas fill bucket, undo, redo, clear (with confirmation dialog), brush-size slider (`2-72`), 13 preset colours and a custom colour picker. `B`/`E` keyboard shortcuts switch brush/eraser outside inputs.
- Socket events: `doodle:draw-begin`, `doodle:draw-points` and `doodle:draw-end` carry stroke id, player id, tool, colour, size and normalized points; batches are capped at 64 points with sequence/duplicate protection on the server. `doodle:draw-sync` broadcasts full snapshots to everyone for fill/undo/redo/clear and late join/reconnect (`doodle:join` returns `drawing`). Stroke history keeps up to 400 undo steps, 1600 ops per turn and 4000 points per stroke. Broadcasts of drawing events go to the other sockets in the room (`socket.to(room)`); the sender updates optimistically and reconciles via acks/snapshots.
- `DoodleCanvas` renders on Canvas 2D with the same pure helpers (`src/lib/doodlerush/drawing.ts`) the server uses to apply ops and build snapshots, so snapped/redrawn canvases match across clients.

### Architecture, UI and tests

- Pure shared modules in `src/lib/doodlerush/`: `types.ts` (shared constants/patterns/types/category labels), `words.ts` (word bank, normalization, aliases, hints), `protocol.ts` (socket event typings), `validation.ts` (Zod schemas), `scoring.ts`, `drawing.ts`, and `client.ts` (browser socket/storage/invite helpers). Mongoose models: `DoodleRushRoom`, `DoodleRushGame`, `DoodleRushGameHistory`, `DoodleRushWord`.
- `server/doodlerush.ts` attaches the `/doodlerush` Socket.IO namespace with an injectable clock and RNG, room TTL sweeps, host/drawer grace timers, and a `doodle:*` event set (`create/join/preview/leave/settings/ready/kick/close/start/word-select/guess/chat/draw-*/fill/undo/redo/clear/rematch/return-lobby/report`). Per-viewer `doodle:room` carries `youAreHost`, word choices and secret word only where allowed; private `you` (seat token, host invite token) is returned only on create/join.
- UI follows the ChessVerse dark-first design system with DoodleRush's own tokens in `globals.css`: `DoodleLobby` landing, `DoodleLobbyScreen` + `DoodleSettingsPanel` + `DoodleAvatar` lobby, `DoodleGameScreen` with a 3-column desktop layout at `xl` (sticky scoreboard / stage with prompt, timer and canvas / sticky chat rail), a two-column tablet layout with the stage full-width on top, and a canvas-first vertical stack on mobile (stage, scoreboard, chat), `DoodleCanvas`, `DoodleChat`, and the final leaderboard/rematch panel. The landing card appears in `GamePicker`, the shell adds DoodleRush nav/breadcrumb/switch links, and `layout.tsx` metadata describes the game.
- Tests: `tests/doodlerush.test.ts` (29 unit tests: words/custom words/normalization/hints/patterns/scoring/drawing history/shuffle/validation) and `tests/doodlerush-socket.test.ts` (11 integration tests with a real Socket.IO server and clients: rooms/invites/seats/10-cap/preview, settings, ready/kick/close/leave, host migration, drawing relay + snapshot/late join, guessing/scoring/lockout/chat filtering/rate limits/reports, turn rotation and early end, final results/history persistence, rematch + chat reset + lobby return, drawer drop/skip and host migration). `npx tsc --noEmit`, `npm run lint`, `npm test` and `npm run build` pass, plus a headless multi-tab desktop/mobile live run covering creation, invite copy, reload reclaim, stranger gates, three-player matches, rematch, canvas tool sync/resync, chat/report/mute, leave/rejoin, kick and close.
- Honest gaps: live rooms and chat live only in the single socket process's memory (match summaries persist to MongoDB); there is no voice chat, spectator mode, bot mode or single-player mode by design; custom words are room-scoped and not added to a global word bank; the canvas fill tool floods the whole canvas rather than performing region-limited bucket fill.

## D30 - Snakes & Ladders (classic board, local play, live rooms, animated dice and portals)

### Product shape and routes

- Snakes & Ladders is the sixth game in the multi-game app, with routes `/snake-and-ladders` (overview), `/snake-and-ladders/play` (local table), `/snake-and-ladders/multiplayer` (lobby), `/snake-and-ladders/room/[code]` (live room) and `/snake-and-ladders/rules`.
- The `/` game picker (`GamePicker`) gains a sixth Snakes & Ladders card with a real `SnakeBoard` preview (demo state with tokens on 28/47/64/87 and die 4), a `Spline` icon, feature chips and a last-room link (`chessverse_snake_last_room`); the intro/footer copy now says "Six games, one home".
- `AppShell` gains `SNAKE_NAV_GROUPS`, snake path detection, breadcrumb/page labels, a snake shell config, and Snakes & Ladders switch links in the Chess/Ludo/Checkers/UNO/DoodleRush navigation groups. Branding uses `Spline` (Lucas has no `Snake` icon); snake stats use `TrendingDown`.

### Rules engine and state

- `src/lib/snake/{types,board,engine,protocol,validation,client,sounds}.ts` is pure TypeScript shared by the browser, local bot timer and `/snake` socket server.
- Board: classic 10x10 serpentine grid, squares 1-100; tokens start at position 0 in the dark Start tray. `SnakeState` holds `players`, `positions`, `turn`, `dice`, `sixStreak`, `phase` (`roll | finished`), `winner`, `lastAction`, `recentActions` (ring of the latest 32), `rolls`, `actions`, and per-colour `ladders`/`snakes` counters.
- Turn rules: players roll in seat order. A six grants another roll; three consecutive sixes forfeit the turn without moving (`kind: "forfeit"`). Landing on a ladder or snake resolves the portal once immediately after moving, and a six that lands on a snake (or overshoots 100 and stays put) still grants the extra roll. Exact roll is required to finish on 100; overshoots leave the token in place. First token to reach 100 wins and the phase becomes `finished`.
- `SnakeAction` is `{ id, kind: "roll" | "forfeit", color, dice, from, landing, portal, to, skipped, extraTurn, next, won }`. `describeAction` renders human-readable lines, including a second-person win line (`You win the game!` when the player name is `You`).
- Portals are the classic set: ladders `1->38, 4->14, 9->31, 21->42, 28->84, 36->44, 51->67, 71->91, 80->100`; snakes `16->6, 47->26, 49->11, 56->53, 62->19, 64->60, 87->24, 93->73, 95->75, 98->78`.
- Seats: 2 players red/blue, 3 red/green/blue, 4 red/green/yellow/blue. Bot names: Rattler, Mamba, Cobra, Viper Bot. Bots are honest dice rollers with no strategic difficulty; local setup exposes bot pace (`quick` 450 ms, `normal` 950 ms, `relaxed` 1500 ms).
- Local stats are stored in `localStorage` under `chessverse_snake_stats` (`totalGames`, `humanWins`, `botWins`, `passAndPlay`).

### Geometry and animation

- `board.ts` owns `SNAKE_PORTAL_GEOMETRY` and `samplePortal(portal, t)` for every ladder (rails + rungs) and snake (curved body, head at `portal.from`, tail at `portal.to`); the same geometry drives the SVG overlay and the rAF token glide. Snake heads carry eyes offset along the head tangent.
- `SnakeBoard` renders a 1000x1080 viewBox (10x10 cells plus 80-unit tray) as HTML tiles/tokens plus an SVG portal overlay and a single top dice band with the active-player prompt and die. Tiles use four pastel tones from `(row % 2) * 2 + floor(col / 2) mod 4`; tokens are keyed by colour, positioned in percentages of the viewBox, and stacked/fanned when sharing a square. The `.is-portal-gliding` class disables left/top transitions while the rAF glide owns the position.
- `SnakeDice` is a CSS 3D cube (faces 1 front, 6 back, 3 right, 4 left, 5 top, 2 bottom; orientation map `{1:{0,0},6:{0,180},3:{0,-90},4:{0,90},5:{-90,0},2:{90,0}}`). A roll applies `rotateX(rx + rolls*360) rotateY(ry + rolls*360)` over a 900 ms transition; `toss-a`/`toss-b` alternate to restart the toss animation without remounting the cube.
- `useSnakeAnimator` keeps display positions and replays unseen `recentActions` by id in order. For each action it walks the token square by square (70-120 ms per hop, capped at 600 ms), then glides along `samplePortal` (560 ms ladder, 660 ms snake) with a free `portalPoint`, and emits one-shot effects (`move`, `ladder`, `snake`, `skipped`, `forfeit`, `win`). First snapshots, rematches and missed history snap directly to the authoritative state. It exposes `{ positions, movingColor, activePortal, portalPoint, effect, busy }`.
- `useSnakeSounds` derives cues purely from `{ rolls, winner }` snapshots (`dice`, `move`, `ladder`, `snake`, `win`) mapped onto the shared audio pool (`dice`, `move`, `promote`, `capture`, `win`) and staggered across the replay (0/380/760/900/1250 ms); first snapshot and unchanged/rematch states are silent.
- CSS in `globals.css` adds the snake palette tokens in `:root` and `.light`, `[data-snake-color]` fill/deep/on mappings, frame, dice band/dock, tiles/tones/tray, SVG portals, tokens, fx overlays, 3D die, seats/avatars/result/confetti and all `snake-*` keyframes; a snake `prefers-reduced-motion` block disables all motion.

### Local and live play

- `SnakeLocalGame` at `/snake-and-ladders/play`: 2-4 seats where Red is always You; every other seat toggles human pass-and-play or a bot; bot pace selector; the top dice band prompt/die is the roll control; side rail has turn/action ticker, seat cards, result card with rankings and Play again / Change setup. Finished games record once in local stats. Rolling is gated by `canRoll = myTurn && !animator.busy && pending !== "roll"` (and not finished); local bot timers wait for `!animator.busy`.
- `server/snake.ts` mirrors `server/ludo.ts`: attaches the `/snake` Socket.IO namespace once in `server/socket.ts`, keeps in-memory rooms with TTL sweeps and 5-character codes, supports create/join/reclaim (seat tokens in `sessionStorage` as `chessverse_snake_token_<CODE>`), spectators, host add/remove bots, start and host-only rematch, server-authoritative rolls validated through the shared engine, and an auto-roll driver for bots and away seats (defaults 1200/1400 ms). Chat keeps the last 50 messages in memory with a 500 ms per-socket rate limit; voice is a signaling-only WebRTC relay (`snake:voice-*`) using the same STUN + optional `NEXT_PUBLIC_TURN_*` setup as Ludo/Checkers/UNO.
- `SnakeRoomClient` connects one socket per `(code, name, retry)`, reclaims seats on reconnect, renders the waiting preview with lobby controls, the live board with animator/sounds/chat/voice, and the result card with host rematch; `SnakeLobby` handles display name, create/join, last-room link and room format; `ChatPanel`, `VoicePanel` and `useSnakeVoice` are dedicated snake components.

### Verification and honest gaps

- Tests: `tests/snake.test.ts` (23 tests: board geometry, portal geometry/sampling, setup/turn order, rolling, ladders/snakes, exact finish, history/rankings/descriptions, full random games, validation), `tests/snake-sounds.test.ts` (7 tests: cue mapping and silence rules) and `tests/snake-socket.test.ts` (11 tests: rooms/seats, host controls, leave/host transfer/TTL sweep, server roll/turn authority, bot and away auto-roll, finish/rematch/reopen, chat rate limit/history, voice relay scoping). Full `npm test` is 410/410 across 101 suites; `npx tsc --noEmit`, `npm run lint` and `npm run build` pass.
- Headless browser checks (`800x582` Chromium viewport, no screenshots available): the sixth `/` card and last-room link, `/snake-and-ladders` overview with real local record after a finished game, `/snake-and-ladders/rules`, local setup 2-4 seats and bot pace, a full 2-player vs-bot local game to the winner card (confetti, local stats persisted, rematch reset), and a live room (create, host bot, start, roll with `is-moving`/`is-active`/`is-ladder`/`fx` replay mutations, bot auto-roll, chat send and replay to a spectator tab, spectator read-only board with no roll button, blocked-microphone voice message, finish card with 18 confetti pieces, host rematch, and refresh seat reclaim). No console errors or horizontal overflow were seen. The first browser pass caught and fixed: the Start-tray hint claiming a 6 was required to leave the tray (any roll moves), the result card saying "You wins!", duplicate "Bot" after bot names, the die back-spin on rematch reset, and misleading "is rolling" waiting labels during replay animations.
- Honest gaps: rooms, chat and voice signaling live only in the single socket process's memory (no persistence/moderation/multi-replica support); local stats are per-browser `localStorage`; live voice still needs a manual two-person microphone check on real microphones; bots are pure dice rollers with no strategy levels (only pacing); responsive checks beyond the 800x582 headless viewport rely on the shared CSS patterns rather than real phone/desktop screenshots.
