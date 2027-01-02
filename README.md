# HAK — Horse and King

A multi-game platform: chess (play, PGN import and library, Stockfish
analysis with move classification, bots, puzzles and private 1v1 multiplayer)
Ludo (2–4 players, bots, local pass-and-play and private live rooms with text
and voice chat), Checkers (English draughts with mandatory captures, chained
multi-jumps, king promotion, bots and live rooms with chat and voice), UNO
(2–10 players, bots, local pass-and-play, live rooms with chat and voice and a
poker-table POV), DoodleRush (multiplayer-only real-time drawing and
guessing for 2–10 real players in private invite rooms, with a synced canvas,
server-authoritative guessing, hints, timers and scoring) and Snakes & Ladders
(classic 10×10 board for 2–4 players, bots, local play, live rooms with chat
and voice, exact roll to finish, animated 3D dice and animated ladder/snake
portals) — dark-first, board-first. (Formerly ChessVerse; internal keys such as the
`chessverse_owner` cookie, `chessverse-settings`, `chessverse_ludo_stats`,
`chessverse_checkers_*`, `chessverse_uno_*`, `chessverse_doodlerush_*` and
`chessverse_snake_stats` storage keys are kept stable so existing sessions
and saved preferences keep working.)

**Status:** Phases 1–5 complete for chess (local play, theming, sound,
dashboard, PGN import/library, Stockfish analysis with move classification,
Auth.js accounts and private 1v1 multiplayer over a separate Socket.IO
server). Private chess rooms also support Copy PGN for any room member
(guests and spectators included), takeback requests between seated players,
and ephemeral room chat. The premium dark-first UI refresh, Stockfish bots on
`/play`, and a playable mate-puzzle trainer (`/puzzles`) with easy/medium/hard
rating bands are in (D20-D21). The multi-game splash at `/` and full Ludo
(local table, bots, live rooms, text chat and WebRTC voice) are in (D22);
chess room side selection (White / Black / random) and the colourful Ludo
board with dice on the active team's side are in (D23); the darker animated
Ludo die, board sound cues (dice, move, capture, home, win) and capture/home/win
effects are in (D24). Ludo polish (six dice skins, always-visible roll results,
bigger boards and touch fixes, a warmer dice sound) is in (D25); chess gained a
stale check-highlight fix, full draw rules (threefold repetition, stalemate,
insufficient material, 50-move rule) and eight piece sets across four original
SVG families with click-to-apply Board Studio cards (D26). Full Checkers
(English draughts rules engine, three bot levels, local pass-and-play, live
rooms with chat and WebRTC voice, dedicated shell and a three-game splash) and
a chess-shell “Explore games” group are in (D27). Full UNO (108-card rules
engine, easy/medium/hard bots, local 2–10 player table, live rooms with chat
and WebRTC voice, and a poker-table POV with the viewer anchored at the bottom
and opponents around the oval felt) is in (D28), alongside chess
classification v3 — win-probability-loss thresholds, real sacrifice/save
evidence for Brilliant and Great, same-depth MultiPV filtering and a validated
opening book (also D28). DoodleRush — multiplayer-only real-time drawing and
guessing with private invite rooms for 2–10 real players, a synchronized
canvas, server-authoritative guessing/hints/timers/scoring and a DoodleRush
card in the `/` splash — is in (D29). Full Snakes & Ladders (classic 10×10
serpentine board, exact roll to finish, ladders and snakes, six-roll bonus and
three-six forfeit, 2–4 players with bots, local play, live rooms with chat
and WebRTC voice, an animated 3D die and animated portal glides) is in (D30).
Phase 6 (polish/deployment) is not built yet; unfinished items say so on
screen instead of showing fake UI. See [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Quick start

```bash
npm install          # also installs the Stockfish engine files (npm run engine)
cp .env.example .env.local   # add MONGODB_URI (required for accounts/multiplayer)
npm run dev          # web app on :3000
npm run socket       # realtime server on :3001 (multiplayer)
```

Open <http://localhost:3000>.

## Hosting on Hostinger Web Apps

The app is a Next.js 16 Node.js server and deploys on Hostinger Web Apps
(web/cloud plans) with these settings:

- **Framework preset:** Next.js · **Branch:** `main` · **Node version:** 22.x
  · **Runtime:** Node.js · **Root directory:** `/`
- **Build settings:** leave Hostinger's default Next.js settings
  (`npm install` / `npm run build`, output `.next`). `npm run build` runs
  `next build --webpack` because Hostinger's build servers cannot run Next.js
  16.3.3+ Turbopack builds; `postcss.config.mjs` + `@tailwindcss/postcss`
  keep Tailwind working under webpack. `public/engine/` is committed to the
  repository (D18), so the Stockfish files deploy even when a host skips
  `postinstall`/`prebuild`; those scripts still regenerate them on install
  and build.
- **Engine on the hosted site:** analysis and live evaluation both load the
  cache-versioned `/engine/stockfish-19-lite-single.v2.js` + `.wasm` in the
  browser (the exact URLs come from `engine.json`). After deploying, run
  `npm run engine-check -- https://your-domain` (or open the manifest URLs).
  It verifies the files return 200 and that the `.wasm` is a real wasm binary.
  Hostinger serves `.wasm` as `text/plain`, so the worker entry is HAK's small
  loader wrapper (`scripts/engine-worker-loader.js`): it matches the MIME
  requirement and falls back to compiling an ArrayBuffer when streaming is
  refused, then imports the unmodified Stockfish core (D18). `next.config.ts`
  also sets `application/wasm` for hosts that honour Next headers. Hostinger
  caches `.js` for 7 days (`max-age=604800`), so the `v*` asset tag in the
  filenames must be bumped whenever the loader/core/wasm changes; otherwise
  browsers keep running the old cached worker. If the files return 404, the
  host is not serving the repository's `public/` output or is on an older
  deployment.
- **Environment variables** (set in Hostinger before deploying; `.env.local`
  is git-ignored and not uploaded):

  | Key | Required | Value |
  | --- | --- | --- |
  | `MONGODB_URI` | yes | MongoDB Atlas connection string, e.g. `mongodb+srv://user:pass@cluster.mongodb.net/chessverse?retryWrites=true&w=majority` |
  | `AUTH_SECRET` | yes | long random secret (`openssl rand -base64 32`); the socket host must use the **same** value |
  | `AUTH_URL` | yes | public site URL, e.g. `https://hak.example.com` |
  | `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | optional | Google OAuth credentials; redirect URI `https://<your-domain>/api/auth/callback/google` |
  | `NEXT_PUBLIC_SOCKET_URL` | for multiplayer | `https://<railway-service>.up.railway.app` — public URL of the separately hosted Socket.IO server (chess, Ludo, Checkers, UNO, DoodleRush and Snakes & Ladders rooms) |
  | `NEXT_PUBLIC_TURN_URL` / `NEXT_PUBLIC_TURN_USERNAME` / `NEXT_PUBLIC_TURN_CREDENTIAL` | optional | TURN relay for Ludo, Checkers, UNO and Snakes & Ladders voice chat on strict NATs; `NEXT_PUBLIC_TURN_URL` accepts comma-separated `turn:`/`turns:` URLs. Unset = STUN only |

  `NEXT_PUBLIC_SOCKET_URL` and the optional TURN variables are inlined at
  build time — change them, then redeploy. The Ludo voice relay itself needs
  no server-side secret; it runs on the same `/ludo` Socket.IO namespace.

- **Multiplayer limitation:** Hostinger Web Apps block **inbound WebSockets**
  and only allow one process/port per site, so `server/socket.ts` (Socket.IO)
  cannot run there. Everything else works on Hostinger: local Play, Analysis
  (Stockfish runs in the browser), PGN import/library, accounts, skins,
  dashboard, settings and replay, plus the local Ludo, Checkers, UNO and
  Snakes & Ladders tables. For full live multiplayer (chess, Ludo, Checkers,
  UNO, DoodleRush and Snakes & Ladders rooms with chat/voice signalling), host
  only the Socket.IO server on a Railway Free service (guide below) and point
  `NEXT_PUBLIC_SOCKET_URL` at it
  — cross-domain auth works through short-lived signed socket tickets (D16),
  so Hostinger cookies never need to reach Railway; Ludo, Checkers, UNO,
  DoodleRush and Snakes & Ladders rooms need no account and use the same
  server. DoodleRush is
  multiplayer-only and has no local table, so it requires the socket server.
  Without a reachable socket server the room UIs honestly report that live
  play is unavailable.

## Live multiplayer: Hostinger web + Railway Free socket

This is the no-cost split: the Next.js app stays on Hostinger Web Apps and
only `server/socket.ts` runs on Railway's Free plan (no credit card). The
browser asks Hostinger's own `/api/multiplayer/[roomId]/socket-ticket` for a
5-minute signed ticket, then presents it to the Railway socket, so cookies
never cross domains.

### 1. Railway — Free service (socket server only)

1. Sign in at <https://railway.com> with GitHub (no card is requested). Create
   a project → **Deploy from GitHub repo** → `looplaugh7890-dotcom/HAK`
   (branch `main`).
2. Open the service → **Settings**:
   - **Root Directory:** leave empty
   - **Build → Custom Build Command:** `npm ci`
   - **Deploy → Custom Start Command:** `npm run socket:start`
   - **Deploy → Healthcheck Path:** `/healthz`
3. Open **Variables → Raw Editor** and add:

   | Key | Value |
   | --- | --- |
   | `MONGODB_URI` | the **same** Atlas URI as Hostinger |
   | `AUTH_SECRET` | the **same** value as Hostinger |
   | `AUTH_URL` | your Hostinger public URL, e.g. `https://hak.example.com` (no trailing slash) |

   Do **not** set `SOCKET_PORT`, `NEXT_PUBLIC_SOCKET_URL` or `PORT` on
   Railway — Railway injects `PORT`, and the server already binds `0.0.0.0`.
4. **Settings → Networking → Public Networking**: generate/copy the
   `https://<service>.up.railway.app` domain. Open
   `https://<service>.up.railway.app/healthz` — it must return
   `{"ok":true,"service":"hak-socket"}`. The deploy log should show
   `[socket] HAK realtime server listening on :<PORT>`.

Railway's 30-day trial includes a one-time $5 credit and no idle sleep. After
the trial (or when that credit runs out), open **Plans** → choose **Free** →
redeploy. Free gives **$5 of usage every month**, still no card: a service
sleeps after 5–10 minutes without outbound traffic, wakes on the next request,
and active WebSocket connections keep it awake. If the monthly credit runs
out the service pauses until the next month — there is no surprise bill.
`npm run socket:start` reads only injected environment variables; local
`npm run socket` still loads `.env.local`.

### 2. Hostinger — point the web app at the socket host

1. Hostinger Web Apps → your app → **Environment variables** → add or update
   `NEXT_PUBLIC_SOCKET_URL=https://<service>.up.railway.app`.
2. Confirm `AUTH_URL` is the exact public Hostinger URL, and that
   `AUTH_SECRET` and `MONGODB_URI` match Railway exactly.
3. **Redeploy** (required because `NEXT_PUBLIC_SOCKET_URL` is inlined at
   build time).

### 3. Test a real game

1. On `https://hak.example.com/multiplayer`, create a room (as a signed-in
   user or as a guest).
2. Open the invite link in another browser or incognito window, enter a
   display name and join as Black.
3. Both sockets should sit on Railway (ticket auth) and moves should sync
   both ways. The socket server keeps enforcing room membership; tickets
   prove identity only.
4. In the room, try **Copy PGN** (works for anyone in the room without an
   account), **Request takeback** / **Accept** / **Decline** (seated players
   only), and **Room chat** (anyone connected; plain text, in memory only).

If the first move after a Railway sleep stalls, wait a few seconds for the
socket to wake and reconnect; the ticket is fetched again automatically on
every connect/reconnect. A mismatch in `AUTH_SECRET` (tickets rejected) or
`AUTH_URL` (CORS origin mismatch) is the usual cause of a refused handshake.

Without `MONGODB_URI` everything except database-backed pages works; the
dashboard shows an explicit "database not configured" state. Without
`NEXT_PUBLIC_SOCKET_URL` the multiplayer room says live play is
unavailable instead of pretending to connect.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server (Turbopack) |
| `npm run socket` | Standalone Socket.IO realtime server locally (multiplayer; needs `.env.local`) |
| `npm run socket:start` | Start the Socket.IO server from injected env vars only — used by Railway (`PORT`, `MONGODB_URI`, `AUTH_SECRET`, `AUTH_URL`) |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (Next 16 removed `next lint`) |
| `npm run engine` | Copy the Stockfish WASM engine into `public/engine/` and write its manifest (also runs on `postinstall` / `predev` / `prebuild`; the generated files are committed so hosts that skip scripts still serve them) |
| `npm run engine-check -- https://your-domain` | Verify a deployed site serves the engine manifest, loader + core scripts, a valid wasm binary (noting its MIME), and GPL files |
| `node scripts/generate-sounds.mjs` | Regenerate the WAV assets in `public/sounds/` |
| `node scripts/api-smoke.mjs` | API smoke test for import/dedupe/pagination/ownership/delete — needs the dev server running and `MONGODB_URI` set; it deletes everything it creates |
| `npm run socket-smoke` | Realtime protocol smoke test (56 checks: guest/signed-in auth, signed socket tickets, seating, moves, rollback, public PGN, takeback requests, ephemeral chat, clocks, resignation, reconnect, cleanup) — needs the socket server running and `.env.local`; it deletes every room it creates |

## Layout

```
src/
  app/                 routes: / (game picker splash), dashboard, play, puzzles,
                       board-studio, settings, analysis (engine workbench),
                       games + import (live), signin (Auth.js), multiplayer +
                       multiplayer/join + multiplayer/[roomId], ludo +
                       ludo/play + ludo/multiplayer + ludo/room/[code] +
                       ludo/rules, checkers + checkers/play +
                       checkers/multiplayer + checkers/room/[code] +
                       checkers/rules, uno + uno/play + uno/multiplayer +
                       uno/room/[code] + uno/rules,
                       snake-and-ladders + snake-and-ladders/play +
                       snake-and-ladders/multiplayer +
                       snake-and-ladders/room/[code] + snake-and-ladders/rules,
                       and games/doodlerush + games/doodlerush/room/[code] +
                       games/doodlerush/rules
  components/
    analysis/          AnalysisWorkbench, AnalysisMoveTable, EvalBar,
                       ClassificationBadge
    auth/              SignInForm
    chess/             ChessboardPanel, MoveList, GameControls, PromotionDialog,
                       PlayerCard, pieces/geometry (four original 45x45 SVG
                       families: classic, staunton, neo, tournament)
    games/             GameReplay, DeleteGameButton
    home/              GamePicker (splash cards for Chess, Ludo, Checkers, UNO,
                       DoodleRush and Snakes & Ladders)
    import/            ImportForm (live PGN preview)
    layout/            AppShell, ThemeToggle, PhaseNotice
    doodlerush/        DoodleLobby, DoodleRoomClient, DoodleRoomScreens,
                       DoodleLobbyScreen, DoodleGameScreen, DoodleCanvas,
                       DoodleChat, DoodleSettings, DoodleAvatar, DoodlePreview
    uno/               UnoBoard (poker-table POV), UnoHand (fanned dock),
                       UnoCard, UnoPlayers, UnoPreview, UnoTurnCard,
                       UnoResultCard, UnoChatPanel, UnoVoicePanel,
                       useUnoVoice, UnoLocalGame, UnoLobby, UnoRoomClient,
                       UnoOverview
    checkers/          CheckersBoard, CheckersPlayers, CheckersTurnCard,
                       CheckersResultCard, ChatPanel, VoicePanel,
                       useCheckersVoice, CheckersLocalGame, CheckersLobby,
                       CheckersRoomClient, CheckersOverview
    ludo/              LudoBoard, Dice, DiceSkinPicker, LudoPlayers,
                       LudoTurnCard, LudoResultCard, ChatPanel, useLudoVoice,
                       VoicePanel, LudoLocalGame, LudoLobby, LudoRoomClient,
                       LudoOverview
    snake/             SnakeBoard, SnakeDice, SnakePlayers, SnakeTurnCard,
                       SnakeResultCard, ChatPanel, VoicePanel, useSnakeVoice,
                       SnakeLocalGame, SnakeLobby, SnakeRoomClient,
                       SnakeOverview
    multiplayer/       LobbyClient, JoinGate, RoomClock, LiveEval
    puzzles/           PuzzleTrainer (board + coaching rail), PuzzleSpotlight
    ui/                shadcn components (premium panel primitives)
  hooks/               useBoardTheme, useMoveSound, useMultiplayerRoom,
                       useLudoSounds, useCheckersSounds, useUnoSounds,
                       useSnakeSounds, useSnakeAnimator
  lib/
    mongodb.ts         cached connection + isDatabaseConfigured()
    auth.ts            Auth.js config (JWT sessions, Mongo adapter)
    auth-actions.ts    sign-in / register / sign-out server actions
    owner.ts           anonymous owner cookie + account claim (D10/D12)
    api/games.ts       library queries: import, list, read, delete
    api/analysis.ts    analysis queries + server-side validation (D11)
    api/multiplayer.ts room create/list/get + invite-token hashing (D12)
    multiplayer/socketTicket.ts signed cross-domain socket tickets (D16)
    validation/        Zod schemas for the games/analysis/multiplayer APIs
    engine/            UCI parsing, Web Worker client, run loop, manifest,
                       bot.ts + bot-levels.ts (two-worker Stockfish bots)
    analysis/rows.ts   deriveAnalysis — the single move classifier (D11)
    puzzles/           types, logic (replay/mating-move helpers), curated
                       PUZZLES data (12 verified mate puzzles)
    multiplayer/       time controls, public game state, protocol types,
                       signed socket tickets and client helpers
    ludo/              types, board, engine (rules), bot, layout, protocol,
                       validation, client (socket + storage helpers), diceSkins
                       (six skins), roll (derived roll presentation)
    checkers/          types, engine (English draughts rules), bot, sounds,
                       protocol, validation, client (socket + storage helpers)
    uno/               types, engine (108-card UNO rules), bot, sounds,
                       protocol, validation, client (socket + storage helpers)
    doodlerush/        types, words (word bank + normalization + hints),
                       protocol, validation, scoring, drawing, client
    snake/             types, board (10x10 serpentine layout + portal
                       geometry), engine (rules), protocol, validation,
                       client (socket + storage), sounds
    chess/             game, pgn, openings, themes, piece-sets, material,
                       classify (classification + accuracy), positions, uci-move
  models/              User, Game, GameAnalysis, MultiplayerGame,
                       BoardTheme, UserSettings, DoodleRushRoom,
                       DoodleRushGame, DoodleRushGameHistory,
                       DoodleRushWord (indexes in schema)
  stores/              game-store (chess state), settings-store (persisted),
                       bot-store (serialisable bot configuration only),
                       puzzle-store (persisted `chessverse-puzzles` progress),
                       ludo-store (local `chessverse_ludo_stats` + name),
                       checkers-store (local `chessverse_checkers_stats` + name),
                       uno-store (local `chessverse_uno_stats` + name),
                       doodlerush-store (remembered name/avatar),
                       snake-store (local `chessverse_snake_stats` + name)
server/                socket.ts — standalone Socket.IO room server (D12/D22/D27/D28/D29/D30);
                       ludo.ts — `/ludo` namespace (rooms, bots, chat, voice relay);
                       checkers.ts — `/checkers` namespace (rooms, bots, chat, voice relay);
                       uno.ts — `/uno` namespace (rooms, bots, chat, voice relay);
                       snake.ts — `/snake` namespace (rooms, bots, chat, voice relay);
                       doodlerush.ts — `/doodlerush` namespace (private invite rooms,
                       drawing sync, server-authoritative guessing/scoring)
scripts/               install-engine.mjs (npm run engine), engine-check.mjs,
                       engine-worker-loader.js (wasm MIME fallback wrapper),
                       generate-sounds.mjs, api-smoke.mjs, socket-smoke.mjs
docs/                  DECISIONS.md, ROADMAP.md, CLASSIFICATION.md
public/engine/         Stockfish WASM + licence/source pointers (tracked in
                       git, D18; `npm run engine` refreshes them, `npm run
                       engine-check -- <url>` verifies a deployment)
```

## Rules and data honesty

- Every move is validated by `chess.js`. The board component never decides
  legality on its own, and the server will never trust a client-supplied
  position: the multiplayer room server rebuilds every game by replaying
  stored SAN moves from the initial FEN before accepting a request (D12).
- Status, check highlights and draws come from replaying the full move history
  with `positionAfterHistory` (D26). Checkmate, threefold repetition,
  stalemate, insufficient material and the 50-move rule are reported in both
  local and multiplayer games, and the status cache is keyed by the full line
  so a checking line can never leave a stale red square on a later branch or
  new game.
- Numbers on the dashboard are real database counts, or an explicit
  "not configured" message — never placeholders.
- Importing re-parses the PGN with `chess.js` on the server; the preview on
  `/import` is computed by the same parser locally and nothing positional is
  ever sent from the browser.
- Opening a stored game re-parses its PGN before replaying it. If a record
  ever fails to parse, the raw PGN is shown and offered for download instead
  of being silently dropped or half-replayed.
- Games belong to the signed-in account when there is one, and otherwise to
  an httpOnly owner cookie that `/api/auth/claim` merges into the account on
  sign-in — see D10 and D12 in `docs/DECISIONS.md` for what that does and
  does not guarantee. Known gap: there is no sign-in rate limiting yet.
- Engine evaluations, classifications and accuracy on `/analysis` come from a
  real Stockfish WASM search running in the browser's Web Worker. The server
  never runs the engine: it validates the submitted evaluations against the
  game's actual positions before storing them (D11). Classification v3 grades
  moves by win-probability loss and only grants Brilliant/Great with real
  same-depth MultiPV evidence plus a measured sacrifice or save — see
  [`docs/CLASSIFICATION.md`](docs/CLASSIFICATION.md).
- Multiplayer side selection (D23): when creating a chess room the host
  chooses **White**, **Black** or **Random**. The host's resolved colour fills
  that seat immediately (`random` is drawn server-side from a crypto byte at
  creation); the invite link always takes the opposite seat, so a host who
  picks Black makes the first joiner White. The lobby result card, room waiting
  card and join landing page name the host's colour and the open seat. White
  always moves first and the clock starts when the guest arrives; the existing
  White-only list behaviour is preserved as the default when `sidePreference`
  is omitted.
- Multiplayer room extras (D17):
  - **Copy PGN** is available to anyone connected to the room — signed in,
    guest or unseated spectator. The server rebuilds a real PGN from the
    stored SANs with White/Black/Result headers and sends it in every state
    snapshot; nothing is assembled by string guessing.
  - **Takeback requests** work only between the two seated players during a
    live game: request → opponent accepts/declines, or the requester cancels.
    The server rolls the position back by 2 plies when it is the requester's
    turn (their last move and the reply) or 1 ply when they just moved, checks
    the clock first (a flag ends the game instead), then persists before
    broadcasting. A move, resignation, timeout or full disconnect clears any
    pending request.
  - **Room chat** is plain text, trimmed, 1–280 characters, rate-limited per
    socket. Guests and spectators can chat too. It lives only in the socket
    server's memory (last 50 messages replayed to joiners) — it is never
    written to the database, so it disappears when the room is evicted or the
    server restarts.

## Analysis upgrade — report, coaching, variations, resign, "Analyse this game"

The `/analysis` page received a full UX upgrade. All numbers below come from a
real Stockfish WASM search (D11/D18) — nothing is invented.

- **Game review card** (`src/lib/analysis/report.ts`, `AnalysisReport`): the
  report sits in the main column directly below the board (not buried in the
  scrolling rail) and switches to a two-column overview/breakdown layout at
  `md+`. It shows formatted counts of every classification — book, best, great,
  brilliant, excellent, good, inaccuracy, mistake, blunder, forced — each with
  White, Black and Total columns, plus a total row. Critical moments
  (swings ≥ 150cp) are retained.
- **Accuracy cards**: per-side accuracy estimates from centipawn loss
  (`docs/CLASSIFICATION.md`).
- **Coaching explanations** (`src/lib/analysis/coach.ts`): one-line teaching
  notes per move derived strictly from real analysis fields (eval change, best
  move, classification, terminal state) — never invented tactics.
- **Variation explorer** (`src/lib/analysis/variation.ts`): custom move
  calculation on the board through a controlled board (FEN override, last move,
  square badges). Variations never mutate the analysed game; moving from an
  earlier view truncates the future branch. Engine evaluation reuses the
  existing Stockfish session only when a full-game run is not active, capped at
  depth 12.
- **Move-grade pointers/badges**: classifications are shown above board moves
  and squares (badges) and alongside each move in the move list, with keyboard
  variation navigation. The on-board pointer uses an opaque dark fill with
  bright text (`boardClassName` in `ClassificationBadge.tsx`) so it stays
  legible over pieces and light squares; report/tables keep the softer token
  styling.
- **Local resign**: `/play` has a Resign action with confirmation. Resigning
  sets an overlay ("resigned") that overrides the result/reason to Resignation,
  disables the board, and shows an inline “Analyse this game” button.
- **“Analyse this game” CTA**: finished games — local mate/draw/resign, replay
  of a library game, or a multiplayer game that ended by checkmate, draw,
  leave, timeout or opponent going offline — show a prominent button that
  navigates to `/analysis` and auto-starts analysis. Direct links:
  `/analysis?gameId=<id>&auto=1` for library games,
  `/analysis?pgn=<encoded>&auto=1` for local/multiplayer PGNs, and
  `/analysis?storedPgn=1&auto=1` for PGNs over 3500 characters (held in
  `sessionStorage` under `hak_analysis_pgn`).
- **Prominent multiplayer chat**: a header “Chat” button scrolls the chat card
  into view and focuses the input; the chat card sits above the move list and
  its log scrolls by `scrollTop` only (never page scroll). Finished, aborted
  and opponent-offline room states all show the “Analyse this game” CTA.

## Play vs Stockfish bots

`/play` can play a local game against Stockfish at seven levels, from complete
beginner to full strength (D20). The Elo figures are rough opponent-picking
guides, not ratings — every level runs the same installed Stockfish build.

| Level | Skill Level | Bot search depth | Guide Elo |
| --- | --- | --- | --- |
| Beginner | 0 | 1 ply | ~400 |
| Novice | 3 | 2 plies | ~800 |
| Intermediate (default) | 6 | 4 plies | ~1200 |
| Advanced | 10 | 6 plies | ~1600 |
| Expert | 14 | 8 plies | ~2000 |
| Master | 18 | 10 plies | ~2400 |
| Grandmaster | 20 | 12 plies | ~2800 |

- **Two workers per bot game** (`BotEngine` in `src/lib/engine/bot.ts`): the
  bot worker plays at the chosen `Skill Level` and depth, while a separate
  full-strength coach worker (Skill Level 20) computes the evaluation bar
  (depth 10) and hints (depth 12). A weak opponent therefore still gives
  accurate advice, and `setoption` is never changed mid-search. Engine moves
  are parsed as strict UCI and validated through chess.js before they reach
  the board; malformed moves or bogus promotion suffixes are rejected.
- **Evaluation bar** sits beside the board in bot games when the setting is on
  (default on) and is keyed to the current FEN so stale numbers from an
  earlier position are never shown. The bar and hint always come from the
  full-strength coach worker.
- **Hints**: the toolbar Hint button asks the coach for the best move and draws
  an amber arrow plus a dark SAN badge on the board, with a “Best: SAN” chip
  and the same hint in the bot panel. It is available only at the live
  position on your turn, clears on a move, navigation, takeback or new game,
  and restarts the evaluation after the hint search finishes.
- **Takebacks and resignation**: taking back against a bot removes the bot's
  reply as well as your move (two plies), or just your move while the bot is
  still thinking, so it is your turn again. It stays available after mate or a
  draw, but not after resignation or before you have moved. Resign always
  records the human's colour as the resigning side.
- **Stopping / retries**: Stop bot keeps the current position as a local game;
  an engine load failure shows the error with a Retry button instead of a
  dead board.
- **PGN and analysis**: Copy PGN and “Analyse this game” write real headers
  (`Event "Bot game"`, `White`/`Black` as `You` and `Stockfish <Level>`, the
  actual result and any custom starting FEN), so a finished bot game opens in
  `/analysis` and auto-starts the same review as any other game.

Bot settings that need to survive renders (`vsBot`, level, player colour,
attempt counter) live in `src/stores/bot-store.ts`; Web Workers themselves are
owned by the Play page's local refs/effects and are always disposed on level
change, stop or unmount.

## Puzzles and premium UI (D21)

- **Puzzle trainer (`/puzzles`, nav under Play):** 12 curated mate puzzles, four
  per difficulty band — **Easy 600–1199**, **Medium 1200–1799**, **Hard
  1800+** — each with a curated puzzle-Elo rating inside its band and a
  unique theme (back-rank, deflection, smothered, queen/rook sacrifice).
  Every FEN and SAN line is replayed with `chess.js` and checked with
  Stockfish (depth 12); `tests/puzzles.test.ts` brute-forces every defence to
  prove each line is a forced checking mate of exactly the declared length
  with no shorter checking mate.
- **Board gameplay:** the board is fully controlled by chess.js. Solver
  plies must match the validated solution; the scripted defence answers
  automatically after a short beat; the final ply accepts any legal mating
  move (`isMatingMove`), displaying the actual SAN played. Wrong moves are
  rejected without moving a piece and counted as mistakes. Two-stage hints
  highlight the piece and then the target square without revealing the move
  (hint usage is recorded). Reset, Show solution, Prev/Next, a per-band
  queue and solved ticks all work; progress (solved, mistakes, hints) is
  stored locally under `chessverse-puzzles` and rendered hydration-safely
  via `usePuzzleHydrated` (`useSyncExternalStore`).
- **Dashboard spotlight:** `PuzzleSpotlight` shows live puzzle counts and
  rating ranges per band (no fake per-user numbers) and links into
  `/puzzles`.
- **Premium UI system (`src/app/globals.css`, D21):** lacquered obsidian
  tokens with a single emerald accent and warm porcelain light theme;
  hairline-bordered `.panel` surfaces with top-light sheen and ambient
  shadow (`.panel-hover`), checker-fade hero, restrained gradient text,
  upgraded sheen buttons/badges/dialogs/cards, sidebar emerald wash, rail
  nav, board frame and player cards. `PageHeader`/`SectionHeader`,
  `EmptyState`/`NoticeCard` and `PageContainer` are now used consistently
  across dashboard, settings, games, import, multiplayer and board studio.
  All board-fit reserves, rail widths, focus-mode and collapsed-sidebar
  behaviours are preserved unchanged.

## Piece sets and Board Studio (D26)

- **Four original SVG families, eight sets:** `src/components/chess/pieces/geometry.tsx`
  holds four 45×45 silhouette families — `classic` (balanced house shapes),
  `staunton` (carved tournament profile), `neo` (bold flat silhouettes in the
  chess.com mould) and `tournament` (crisp outlined pieces in the lichess
  mould) — each with all six piece types. `src/lib/chess/piece-sets.ts`
  combines them with palettes and detail strokes into eight selectable sets:
  Classic, Alpha, Modern, Minimal and Royal (classic family), Staunton, Neo
  and Tournament. No third-party Cburnett/CBY-SA artwork is bundled;
  everything is original to this repository.
- **Click-to-apply `/board-studio`:** the old Preview/Apply step is gone.
  `PieceSetCard` buttons sit in a responsive 1/2/4-column grid, each rendering
  all 12 real white and black pieces (6×2) for that set, and clicking applies
  the set immediately with `aria-pressed` state, a confirmation toast and the
  persisted `pieceSet` setting. The same data drives `/play`, promotion
  dialogs and settings previews.

## Ludo and the game picker (D22)

- **Splash (`/`):** the app opens on a game picker instead of redirecting to
  the chess dashboard. Chess opens `/dashboard`; Ludo opens `/ludo`. The Ludo
  card preview is the real board renderer. A "Return to your last Ludo room"
  link appears only after this browser has joined a room.
- **Rules (`/ludo/rules`):** Ludo King-style house rules — roll 6 to leave the
  yard, move clockwise around the 52-cell ring into your private 5-cell home
  lane, exact roll to reach home, capture opponents on unsafe cells (all
  opponents on that cell), safe cells are the four starts and four star
  squares, stacking allowed and no blocking. A 6, a capture or reaching home
  earns another roll; entering the home lane alone does not. Three 6s in a row
  forfeit the turn; a 6 with no legal move rolls again; first to bring all
  four tokens home wins. Two players use Red + Yellow (diagonal corners), three
  use Red + Green + Yellow, four use all corners.
- **Local table (`/ludo/play`):** 2/3/4 seats; Red is always you; every other
  seat toggles human (pass-and-play) or a bot; one difficulty for all bots
  (easy, medium, hard). The board marks legal destinations with dashed rings,
  the active team's die sits on that team's side of the board (top Red/Green,
  bottom Blue/Yellow) with a "Tap here to roll the dice" prompt, the turn card
  holds the legal-move chips and action ticker, and a finished game shows
  standings with Rematch / Change setup. Finished local
  games are recorded once in `localStorage` under `chessverse_ludo_stats`
  (total games, human/bot wins, pass-and-play count and per-difficulty
  wins/losses); the overview page renders those real counts or an honest
  "no local games yet" state.
- **Live rooms (`/ludo/multiplayer`, `/ludo/room/[code]`):** no account
  needed. Create a 2/3/4-player room (the creator takes Red and hosts) or
  join by 5-character code; open seats fill first while the room is waiting,
  and full/in-progress rooms admit spectators. The host can add/remove bots in
  open seats and starts when at least two seats are filled. The server rolls
  dice and validates moves through the same pure engine; bots and disconnected
  humans are auto-played server-side. Seats are reclaimed across refresh with
  a sessionStorage token. Chat keeps the last 50 messages in memory (1–280
  chars, 500 ms rate limit) and voice is a WebRTC mesh with signaling relayed
  by the `/ludo` namespace — STUN by default with optional TURN via
  `NEXT_PUBLIC_TURN_*`. Unsupported browsers and blocked/missing microphones
  show exact messages.
- **Board visuals and dice docks (D23):** the Ludo board was rebuilt around a
  vivid Ludo King-inspired look — a bright blue patterned frame, saturated
  red/green/yellow/blue yards with white plates and team labels inside each
  yard, coloured start/home paths, star safe squares and a gold centre badge.
  The frame has dice bands above (Red, Green) and below (Blue, Yellow) the
  board: idle seats show a compact name pill, and only the active team shows
  its die, name, Bot tag and a prompt. When it is this browser's turn the die
  is the roll button; the die rolls/lands with animations, the active yard
  glows, legal tokens pulse, and moves play a landing pop (reduced-motion
  disables all of it). Decorative boards (splash, overview, rules, setup and
  waiting-room previews) keep the same frame, labels and colours without dice.
- **Die, sound and liveliness (D24):** the Ludo die is a glossy dark amber
  cube with deep near-black pips. While it can be rolled it gives a gentle
  idle wiggle; rolling tumbles it for 640 ms while the pips flicker through
  random faces before settling on the real value. A generated
  `public/sounds/dice.wav` (nine plastic clicks, ~430 ms) joins the set
  (`node scripts/generate-sounds.mjs` now writes eleven WAVs), and Ludo plays
  sounds derived from game-state transitions: dice rattle on every roll, a
  knock on a move, a heavier hit on a capture, a chime on reaching home and a
  win flourish — covering your own, bot and opponent turns in both the local
  table and live rooms, respecting the shared "Move sounds" setting and
  staying silent on first load or rematch. Captures flash a shockwave and a
  token reaching home a golden burst on the board, winners get a trophy pop
  with falling colour confetti, and the frame, active yard and safe stars
  carry subtle ambient motion (all disabled under `prefers-reduced-motion`).
- **Ludo polish (D25):**
  - **Six dice skins:** Golden (default), Ivory, Ruby, Sapphire, Emerald and
    Obsidian, defined in `src/lib/ludo/diceSkins.ts` with CSS custom
    properties. `DiceSkinPicker` is a radio group on the local table rail, the
    live-room rail and the `/settings` "Ludo dice" card; the choice persists in
    `chessverse-settings` as `diceSkin` and recolours the dock die, the result
    die and every preview at once.
  - **Roll result always visible:** `src/lib/ludo/roll.ts` derives the roll
    presentation from game state. `LudoTurnCard` shows the rolled number with
    the die after every roll — including no-legal-move passes and third-six
    forfeits — while the board dock only displays the face during the move
    phase, so the number never appears on the next player's die.
  - **Bigger board, touch-friendly:** local and live-room playing views put the
    board alone in the main column and the TurnCard/ResultCard first in the
    rail; `.board-fit` uses `14.6rem` reserve and `50rem` max (642 px at
    1440×900, 768 px at 1920×1080 with no page scroll, 510 px at 1366×768;
    waiting-room preview `16.5rem`/`46rem`), and phones match the chess board
    edge-to-edge (358 px at 390 px). The whole active roll dock is one
    `<button aria-label="Roll the die">`, legal tokens have larger hit areas,
    and move chips are at least 40 px tall.
  - **Warmer dice sound:** `makeDice()` is a 440 ms felt-noise bed with seven
    soft low-mid knocks, low-passed at 2.2 kHz (38,852 bytes, 137 Hz dominant);
    the generator's validation enforces 5–8 onsets, 380–460 ms, 110–1500 Hz
    dominant and ≤16% energy above 2.2 kHz, and `public/sounds/dice.wav` was
    regenerated.
- **Honest gaps:** Ludo rooms/chat are ephemeral in the single socket
  process (no database, moderation or multi-replica sharing); voice on strict
  NATs may need TURN; live voice with real microphones still needs a manual
  two-person check (permission-denied/unsupported paths are verified in the
  browser). See D22 in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Checkers and shell navigation (D27)

- **Rules engine (`src/lib/checkers/engine.ts`):** English draughts on the 32
  dark squares of an 8×8 board. Red fills rows 5–7 and moves up; Black fills
  rows 0–2 and moves down; Red moves first. Men move forward but capture in all
  four diagonal directions; captures are mandatory and a multi-jump chain must
  be played to the end. Reaching the far row crowns a king and ends the turn
  immediately (no chain continuation after promotion). Kings move and capture
  one square diagonally in any direction. Wins are by capturing every piece,
  leaving no legal move, or resignation; draws are the 40-move rule (80 quiet
  half-moves) and threefold repetition. Every move is validated by the pure
  engine on both client and server.
- **Bots and local table (`/checkers/play`):** easy picks a random legal move,
  medium searches 2 plies, hard searches 4 plies with alpha-beta pruning
  (material, advancement, centre control and back-row guard). Red is always
  you; Black toggles between a human (pass-and-play) and a bot at any level.
  The board marks legal sources, quiet destinations and capture targets
  distinctly, supports keyboard/screen-reader move chips in the turn card, and
  shows last-move/captured-square markers and crowned kings. Finished local
  games are recorded once in `localStorage` under `chessverse_checkers_stats`
  (total, human/bot wins, draws, pass-and-play and per-level W/D/L).
- **Live rooms (`/checkers/multiplayer`, `/checkers/room/[code]`):** no account
  needed. Five-character codes from the unambiguous alphabet
  `A-HJ-NP-Z2-9`; the creator takes Red and hosts, the second human joins
  Black, later visitors watch as spectators. The host can add, change the
  level of, or remove the Black bot while waiting; both seats must be filled
  to start. `server/checkers.ts` owns the `/checkers` Socket.IO namespace —
  rooms are in-memory with a TTL sweep, seat tokens live in `sessionStorage`
  (`chessverse_checkers_token_<CODE>`) for refresh/reconnect reclaim, and the
  server validates every move with the same engine. Bots and disconnected
  humans auto-play server-side. Finished rooms offer a host-only rematch;
  seated humans can resign (confirmed) and host bot edits reopen a finished
  room to waiting. Chat keeps the last 50 messages in memory (1–280
  characters, rate-limited); voice is a WebRTC mesh signalled through
  `/checkers` with STUN by default and optional TURN via `NEXT_PUBLIC_TURN_*`.
- **UI and navigation:** the splash at `/` shows Chess, Ludo, Checkers and UNO
  cards with real board previews and last-room links. Checkers has
  its own shell/nav/breadcrumb plus a `/checkers/rules` page; the Ludo shell
  links to Checkers, and the chess sidebar gains an “Explore games” group
  linking All games, Checkers and Ludo. Sound cues (move, capture, promote,
  win, draw) are derived purely from state transitions and respect the shared
  move-sounds setting.
- **Verification and honest gaps:** `tests/checkers.test.ts` (rules, bot,
  sounds) and `tests/checkers-socket.test.ts` (rooms, seats, chains, bot
  driver, rematch, resignation, chat and voice relay) cover the feature
  alongside the full suite. Rooms/chat are ephemeral in one socket process and
  local stats are per-browser only; live voice still needs a manual
  two-person microphone check (unsupported/blocked paths are exercised
  headless).

## UNO and classification v3 (D28)

### UNO

- **Rules engine (`src/lib/uno/engine.ts`):** pure, immutable and shared by the
  browser, bots, bot driver and socket server. Standard 108-card deck, 7 cards
  each, 2–10 players (humans and bots); player 0 starts on a deterministic
  seeded shuffle. Play matches colour or rank; Skip, Reverse (Skip with two
  active players), Draw Two, Wild and Wild Draw Four (legal only with no card
  of the active colour) apply their effects; there is no stacking. Draw one
  card and play it or pass; if the deck empties the discard pile reshuffles.
  Call UNO while holding exactly two cards before playing — forgetting costs
  an immediate two-card penalty. First to empty their hand wins; resigning
  eliminates a seat and returns its hand to the draw pile, and the last active
  player wins (no draws). `publicUnoState` redacts each viewer's snapshot to
  their own hand and public counts.
- **Bots and local table (`/uno/play`):** easy/medium/hard bots, 2–10 seats
  where seat 0 is you and every other seat toggles human (pass-and-play) or a
  bot. Pass-and-play hands stay hidden behind a "Show hand" gate. Local stats
  persist under `chessverse_uno_stats` (totals, human/bot wins, pass-and-play,
  per-level). Sound cues are derived purely from state transitions and reuse
  the existing audio pool.
- **Live rooms (`/uno/multiplayer`, `/uno/room/[code]`):** no account needed.
  Create or join a 5-character code; the creator hosts seat 0, later humans
  fill seats until 10 total, and late arrivals watch as spectators. The host
  can add/change/remove bots and empty seats, start with 2+ players, and rematch
  or reopen after a finish. Seat tokens in `sessionStorage`
  (`chessverse_uno_token_<CODE>`) reclaim seats after refresh/reconnect. The
  server validates every action with the same engine and drives bots and
  disconnected humans; chat keeps 50 messages in memory and voice is a WebRTC
  mesh signalled over the `/uno` namespace with optional TURN.
- **Poker-table POV (`UnoBoard`, `UnoHand`):** an oval felt with the viewer
  anchored at the bottom; other seats sit around the rim by relative seat
  offset and mirror when direction reverses. Seat cards show avatar, name,
  count, Bot tag, active-turn dot, minis of fanned card backs and UNO/Out/Away
  flags; spectators see all seats. The centre holds draw/discard piles with an
  active-colour ring; the viewer's hand is a docked fan below the felt with
  container-query overlap, hover/focus lift and horizontal scrolling for big
  hands. Meta chips, action ticker, live status line and the Wild colour
  dialog complete the table; layout adapts for 7+/8+ player tables and phones,
  with all motion disabled under `prefers-reduced-motion`.

### Classification v3

- Ordinary moves are graded by **win-probability loss** (percentage points)
  instead of raw centipawn loss; thresholds are 2pp / 5pp / 10pp / 20pp.
  Centipawn loss and the documented accuracy estimate are still shown.
- **Brilliant** requires the engine's first choice, ≤ 2pp loss, a ≥ 150cp
  same-depth uniqueness margin, a real ≥ 200cp measured sacrifice and an
  evaluation after the move of at least −200cp (no quiet-gain path).
- **Great** requires the engine's first choice, ≤ 2.5pp loss, a ≥ 100cp
  margin, and either a ≥ 100cp sacrifice or a genuine save from a worse
  position (before ≤ 40% win probability, after ≥ 45%). Generic evaluation
  gains no longer qualify.
- MultiPV alternatives count only when reported at the same final depth as
  the primary line (`stockfish.ts` filters at `bestmove`; `rows.ts` filters
  again before deriving the margin). The curated opening book was expanded
  and every line is validated for legality and canonical SAN by
  `tests/openings.test.ts`. Full contract: [`docs/CLASSIFICATION.md`](docs/CLASSIFICATION.md).

## DoodleRush (D29)

- **Multiplayer-only:** real people in private invite rooms; there are no
  bots, no AI opponents, no fake players and no local single-player mode.
  Rooms hold 2–10 players including the host (an 11th join is rejected) and
  the host can start with 2+ active players. Routes are `/games/doodlerush`
  (landing: profile, create room with settings/custom words, join, last-room
  link), `/games/doodlerush/room/[code]` (lobby → game → final leaderboard,
  with `?invite=<token>`) and `/games/doodlerush/rules`.
- **Private invitations:** creating a room returns a copyable
  `…/games/doodlerush/room/<CODE>?invite=<token>` link. The server stores only
  SHA-256 hashes of the invitation and per-seat tokens; a bare room code only
  works in a browser that already holds a seat/invitation token, otherwise the
  landing page shows a preview explaining the room is private and needs the
  full link. Seat tokens in `sessionStorage`
  (`chessverse_doodlerush_token_<CODE>`) reclaim a seat after refresh and
  reconnect; the last room is remembered under `chessverse_doodlerush_last_room`.
- **Lobby and settings:** room name, avatars, host/ready/away badges,
  `N/10 players`, invite copy, ready toggle, host-only kick/close (both
  confirmed) and leave/rejoin, with host migration if the host stays
  disconnected for 30s. Host-editable settings validated on the server:
  rounds 1–5 (default 3), drawing time 30/45/60/80/100/120s (default 80),
  word choices 2–4 (default 3), hints 0–3, difficulty
  easy/medium/hard/mixed, categories (animals, food, objects, technology,
  sports, movies & entertainment, places, nature, professions, everyday
  activities, mixed) and optional deduped custom words (the public view only
  exposes the custom-word count).
- **Turns and secrecy:** each match shuffles the initial turn order and every
  player draws once per round, with each round's start rotated
  (`A B C D` → `B C D A`). The drawer privately picks one of the offered words
  (server auto-picks at the deadline); guessers see a masked pattern and
  category, never the word. The server owns the countdown; a disconnected
  drawer is skipped after 12s. When every eligible guesser has guessed
  correctly the turn ends early, results reveal the word for 5s, then the
  next turn or final leaderboard begins.
- **Guessing, chat and scoring:** Enter submits guesses; matching is
  case-insensitive normalized exact match or alias (no fuzzy partials).
  Wrong guesses appear in chat, correct ones announce the player without
  revealing the word, and guessed players are locked out of chat/guessing
  until the turn ends. The drawer cannot post the secret word, messages can
  be reported to the host, and notifications can be muted locally. Scores are
  computed only on the server: guessers earn
  `max(50, round(1000 × remainingMs / durationMs))`, the drawer earns 100 per
  correct guesser. Final results show the winner, rankings, best drawer,
  fastest guess and turns completed; a rematch or return to lobby is
  host-only. Starting a new match clears the chat log so previously revealed
  words cannot leak into a rematch.
- **Canvas sync (`src/lib/doodlerush/drawing.ts`):** a logical 1200×800
  canvas drawn with Canvas 2D, normalized points, mouse/touch/pen pointer
  input, brush, eraser, fill bucket, undo, redo, clear (confirmed), a
  brush-size slider, 13 preset colours plus a custom colour picker and `B`/`E`
  shortcuts. Strokes travel as `doodle:draw-begin` / `doodle:draw-points`
  (batched up to 64 points) / `doodle:draw-end` with stroke ids,
  sequence/duplicate protection and server-side caps (400 undo steps, 1600
  ops/turn, 4000 points/stroke); fill/undo/redo/clear broadcast a full
  snapshot (`doodle:draw-sync`) and late joiners or reconnecting tabs get the
  same snapshot from `doodle:join`.
- **Server and models:** `server/doodlerush.ts` attaches the `/doodlerush`
  Socket.IO namespace (wired in `server/socket.ts`) with in-memory rooms,
  TTL sweeps (empty rooms expire after 3 minutes), authoritative state
  machines and acknowledgements; completed matches are mirrored through
  `onMatchFinished` to `DoodleRushGameHistory` via Mongoose models
  (`DoodleRushRoom`, `DoodleRushGame`, `DoodleRushGameHistory`,
  `DoodleRushWord`). Match history is persisted; live rooms and chat are
  ephemeral in one socket process and have no voice or spectator mode.
- **UI and verification:** `src/components/doodlerush/` contains the landing,
  lobby, settings, avatars, canvas, chat and game screens; desktop uses three
  columns (scoreboard / stage / chat), tablet stacks the stage above the
  scoreboard and chat, and mobile is canvas-first. The `/` game picker shows a
  fifth DoodleRush card, and the shell adds nav, breadcrumb and switch links.
  Tests: `tests/doodlerush.test.ts` (29 unit tests) and
  `tests/doodlerush-socket.test.ts` (11 Socket.IO integration tests); verified
  with `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` and a
  headless multi-tab desktop/mobile live run across two matches.

## Snakes & Ladders (D30)

- **Rules engine (`src/lib/snake/engine.ts`):** pure and shared by the browser,
  helper driver and socket server. Classic 10×10 serpentine board numbered
  1–100 with a dark Start tray for position 0. Up to four players (red, then
  green, yellow, blue); players roll in seat order. A six grants another roll,
  but three consecutive sixes forfeit the turn. Ladders and snakes resolve
  once after each move (landing on a six-headed snake still grants the extra
  roll, as does overshooting on a six; the overshoot itself leaves the token
  in place). Exact roll is required to finish on 100. First player to 100
  wins. `SnakeAction` records every roll/forfeit with dice, from, landing,
  portal, to, skipped, extraTurn, next and won; `recentActions` is a ring of
  the last 32 actions and `describeAction` produces the human-readable feed.
- **Portals:** ladders `1→38, 4→14, 9→31, 21→42, 28→84, 36→44, 51→67, 71→91,
  80→100`; snakes `16→6, 47→26, 49→11, 56→53, 62→19, 64→60, 87→24, 93→73,
  95→75, 98→78`. `SNAKE_PORTAL_GEOMETRY` and `samplePortal` define the bezier
  curves (ladder rails/rungs, snake body with head at the ladder/start square)
  used by both the SVG board overlay and the token glide.
- **Local table (`/snake-and-ladders/play`):** 2–4 seats, Red is always you;
  every other seat toggles human (pass-and-play) or a bot (Rattler, Mamba,
  Cobra, Viper). Bot pace is honest and selectable (`quick` 450 ms, `normal`
  950 ms, `relaxed` 1500 ms). The single top dice band shows the active player
  prompt and the 3D die; the side rail holds the turn card/action ticker, seat
  cards and result card. Finished games are recorded once in `localStorage`
  under `chessverse_snake_stats` (`totalGames`, `humanWins`, `botWins`,
  `passAndPlay`), rendered by the overview.
- **Animated board and dice (`SnakeBoard`, `SnakeDice`, `useSnakeAnimator`):**
  - emerald/jungle frame around a pastel 4-tone 10×10 board, dark Start tray
    and glossy colour-coded tokens (stacked when sharing a square);
  - SVG ladders with glowing rails/rungs and snakes with eyes and gradient
    bodies, plus a pulsed portal highlight when one is used;
  - a CSS 3D die that tumbles 900 ms and settles with the true face, restarting
    its bounce via alternating `toss-a`/`toss-b` classes; orientation map for
    all six faces;
  - `useSnakeAnimator` replays unseen actions in order: the token walks square
    by square (70–120 ms per hop, 600 ms cap), then glides along the exact
    ladder/snake curve via rAF `samplePortal` (560 ms ladder, 660 ms snake) and
    fires one-shot board effects (`move`, `ladder`, `snake`, `skipped`,
    `forfeit`, `win`). First snapshots, rematches and missed history snap
    straight to the new state. `busy` gates rolling until replay completes.
- **HUD and polish:** `SnakeTurnCard` shows whose turn it is, the last action
  text and the recent action ticker; `SnakePlayers` shows seat colour, name,
  Bot/You tags, square number and active-turn state; `SnakeResultCard` shows
  final rankings, trophy pop and colour confetti with host-only Rematch or
  local Play again / Change setup. Sounds (`src/lib/snake/sounds.ts`,
  `useSnakeSounds`) derive strictly from state snapshots `{ rolls, winner }`:
  dice, move, ladder, snake and win cues staggered across the replay and
  respecting the shared move-sounds setting.
- **Live rooms (`/snake-and-ladders/multiplayer`, `/snake-and-ladders/room/[code]`):**
  no account needed. The creator hosts and takes the first seat; joiners fill
  open seats up to four, later visitors watch as spectators. The lobby handles
  2/3/4-seat rooms, host add/remove bots, start when 2+ seats are filled and
  rematch; seat tokens in `sessionStorage` (`chessverse_snake_token_<CODE>`)
  reclaim seats after refresh/reconnect. `server/snake.ts` attaches the `/snake`
  Socket.IO namespace (wired once in `server/socket.ts`): in-memory rooms with
  a TTL sweep, server-authoritative rolls through the shared engine, an
  auto-roll driver for bots and away seats (defaults 1200/1400 ms), chat with
  the last 50 messages in memory and a 500 ms per-socket rate limit, and a
  WebRTC voice signaling relay (mesh, STUN by default, optional
  `NEXT_PUBLIC_TURN_*`). Rooms/chat/voice are ephemeral in the single socket
  process; live voice still needs a manual two-person microphone check.
- **Routes, shell and splash:** `/snake-and-ladders` overview (hero, local
  record, game modes, rules summary), `/snake-and-ladders/rules`, the routes
  above, `Spline` branding icons, snake navigation/breadcrumb/labels and
  switch-game links in `AppShell`, plus a sixth Snakes & Ladders card on `/`
  with a real `SnakeBoard` preview and last-room link. All animations are
  disabled under `prefers-reduced-motion`.
- **Verification:** `tests/snake.test.ts` (board geometry, portal sampling,
  turn order/extra rolls/forfeit/exact finish/portals, rankings, descriptions,
  full random games, validation), `tests/snake-sounds.test.ts` (cue mapping)
  and `tests/snake-socket.test.ts` (rooms/seats/reclaim/spectators, host bot
  controls, leave/host transfer/TTL, server roll authority, bot/away drivers,
  finish/rematch/reopen, chat rate limit/history, voice relay). Full
  `npm test` (410/410, 101 suites), `npx tsc --noEmit`, `npm run lint` and
  `npm run build` pass. Headless browser checks covered the sixth `/` card and
  last-room link, overview (real local record), rules, local setup (2-4 seats
  and pace), a full local game to the winner card (stats persisted, rematch
  resets), a live room (host bot, start, roll, ladder/snake replay classes,
  bot auto-roll, chat, spectator read-only view with chat replay, blocked-mic
  voice message, finish/rematch, refresh seat reclaim), with no console
  errors or horizontal overflow.

## Licensing

Read [`docs/DECISIONS.md`](docs/DECISIONS.md) before redistributing.

- App code: MIT.
- `chess.js` BSD-2-Clause, `react-chessboard` MIT, `cn` MIT.
- Piece artwork is original to this repository across four SVG families
  (the Cburnett-derived default set was avoided to keep share-alike licences
  out of the project).
- **Stockfish (GPL-3.0)** is used as an unmodified separate work: the
  official `stockfish` npm build (19.0.2) is copied verbatim into
  `public/engine/` and loaded into a Web Worker, spoken to only over UCI
  (D2). Its licence text and Corresponding Source pointer ship with the app
  and are linked from the `/analysis` panel:
  licence at `/engine/Copying.txt`, source at `/engine/SOURCE.md` (upstream:
  <https://github.com/official-stockfish/stockfish>).
  `public/engine/` is tracked in the repository (D18) and refreshed by
  `npm run engine`; see D11 and D18 in `docs/DECISIONS.md`.

## Deployment (Phase 6)

- **Web:** Hostinger Web Apps (`npm run build` = `next build --webpack`; see
  the Hostinger settings above).
- **Realtime:** the standalone Socket.IO server (`server/socket.ts`) on a
  Railway Free service (`npm ci` build, `npm run socket:start`, see the
  Railway steps above), or any Node host that permits inbound WebSockets and
  injects `PORT`. Hostinger Web Apps cannot accept inbound WebSockets.
- Both hosts share `MONGODB_URI` and `AUTH_SECRET`; `AUTH_URL` is the public
  web URL. Signed socket tickets (D16) carry identity from the web app to the
  socket host, so cross-domain cookies are not required.
- Secrets live in environment variables only (`.env.example`); never upload
  `.env.local`.
