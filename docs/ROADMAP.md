# Roadmap

Status key: **done** · **partial** · **todo** · **blocked**

Nothing marked *todo* is implemented. Pages that are not built yet render an
explicit `PhaseNotice` naming the phase instead of a fake UI.

---

## Phase 1 — Foundation · **done**

- [x] Next.js 16.5.3 (App Router, TypeScript strict, Tailwind v4, `src/`, `@/*`)
- [x] shadcn/ui components (21) + design tokens in `globals.css`
- [x] MongoDB connection helper + six Mongoose models with indexes
- [x] Chess core: `game.ts`, `pgn.ts`, `openings.ts` (ECO book), `themes.ts`,
      `piece-sets.ts`, `material.ts`
- [x] Game store (FEN + ply list, branching history, promotion, take-back)
- [x] Settings store (persisted to `localStorage`)
- [x] `docs/DECISIONS.md`, `docs/ROADMAP.md`, `.env.example`

## Phase 2 — Local play, theming, sound · **done**

- [x] `/play` — full local game: click-to-move and drag, legal-move dots,
      last-move and check highlights, promotion dialog, take-back, step/go-to,
      flip, PGN copy, new-game confirmation
- [x] `/board-studio` — 8 board themes × 8 piece sets across 4 original SVG families, applied live on click with all 12 pieces shown on every card (D26)
- [x] `/settings` — orientation, coordinates, sounds, Ludo dice skin, theme preferences
- [x] Move sounds (11 synthesised WAVs) with mute toggle
- [x] Real draw rules on `/play` and in multiplayer: threefold repetition, stalemate, insufficient material and 50-move rule; stale check-highlight cache fixed (D26)
- [x] `/dashboard` — real DB-backed counts, honest empty/unconfigured/error
      states; counts are scoped to this browser's owner cookie (D10), never
      global — a shared cluster would otherwise present other projects'
      rows as this app's figures
- [ ] Unit tests for the rules layer (§13) — **todo**
- [ ] Keyboard navigation on the board — **todo**
- [ ] Drag-and-drop verified with real pointer input (synthetic events do not
      drive dnd-kit) — **partial**: click-to-move path is verified end to end,
      drag path is code-reviewed but not yet exercised with a real pointer

## Phase 3 — PGN import and game library · **done**

- [x] `POST /api/games` — Zod-validated PGN import, multi-game split,
      `contentHash` dedupe (pre-filter + unique index, `ordered:false`)
- [x] `GET /api/games` — paginated list, `q` + `result` filters
- [x] `GET/DELETE /api/games/[id]` — read one, delete one (the delete also
      removes that game's stored analyses, so no orphaned analysis can
      survive its game), both owner-scoped
- [x] `/import` — paste/upload a PGN, local validate, preview, save, outcome
      panel (duplicates / rejected games reported per game)
- [x] `/games` — library list, search + result filters, pagination, honest
      empty / unconfigured / unreachable states
- [x] `/games/[id]` — replay with the shared board, move list and navigation,
      PGN download, delete with confirmation
- [ ] PGN export of a multi-game selection — **todo** (single-game PGN
      download exists on the review page; bulk export does not)
- [ ] Auto-save of games played on `/play` — **todo** (a finished local game
      is not written to the library yet)
- [ ] Import/edit of game metadata (players, event, result) after import —
      **todo**

## Phase 4 — Stockfish analysis · **done**

- [x] Stockfish WASM (npm `stockfish` 19.0.2, lite-single build) in a Web
      Worker speaking UCI — `src/lib/engine/`, files copied verbatim to
      `public/engine/` by `npm run engine` (D2, D11)
- [x] GPL obligations shipped: `/engine/Copying.txt` (licence text) and
      `/engine/SOURCE.md` (Corresponding Source pointer), linked from the
      `/analysis` panel; version/paths read from `engine.json` manifest so
      they describe the installed bytes
- [x] `/analysis` — live evaluation, best-line (PV) arrow, depth/nodes/nps
      readout, eval bar, stop/resume of a run
- [x] Move classification (book/best/great/brilliant/excellent/good/
      inaccuracy/mistake/blunder/forced) from real engine output only, via one
      shared derivation (`deriveAnalysis`) used by both the browser and the
      server (see `docs/CLASSIFICATION.md`); v3 grades by win-probability loss
      and requires real sacrifice/save evidence plus same-depth MultiPV lines
      for brilliant/great (D28)
- [x] Accuracy per side from centipawn loss (estimated, labelled as such)
- [x] `GameAnalysis` persistence per `(gameId, owner)` — server re-derives
      and validates evaluations (count, UCI shape, legality in each position)
      before storing; cross-owner reads/writes return the same “missing” as
      a non-existent game (D10)
- [x] Stored analyses reload with the game: rows, accuracy, eval bar and
      best-move arrow all work from stored data without re-running the engine
- [x] Analysis report (all 10 classifications × White/Black/Total + total row)
      and accuracy cards (`src/lib/analysis/report.ts`); critical moments retained
- [x] Coaching explanations derived strictly from real `AnalysisRow` fields
      (`src/lib/analysis/coach.ts`); no invented tactics
- [x] Variation explorer on a controlled board that never mutates the analysed
      game; engine eval reuses the Stockfish session only when a full run is
      not active, depth capped at 12 (`src/lib/analysis/variation.ts`)
- [x] Direct “Analyse this game” CTA with auto-start from local/resign,
      replay and multiplayer finish/abort/offline states; PGN and gameId links
      (`src/lib/analysis/links.ts`)
- [x] Local resign with confirm overlay; finished local games (mate/draw/resign)
      show the CTA (`src/app/play/page.tsx`, `src/components/chess/GameControls.tsx`)
- [x] Stockfish bots on `/play` (D20): 7 levels from Beginner to Grandmaster
      with per-level `Skill Level` + search depth (`src/lib/engine/bot-levels.ts`),
      two-worker `BotEngine` (weakened bot + full-strength coach), serialisable
      `bot-store`, bot-aware PGN headers and resign, stop/retry engine handling
      (`src/lib/engine/bot.ts`, `src/stores/bot-store.ts`, `src/app/play/page.tsx`)
- [x] Bot-game learning aids: evaluation bar beside the board (setting default
      on, position-keyed, full-strength coach depth 10), Hint button with amber
      arrow + dark SAN badge + panel/toolbar readout (coach depth 12, clears on
      move/nav/takeback/new game), 2-ply takeback / 1-ply while bot thinks
- [x] Game review moved out of the analysis rail into the main column directly
      under the board, responsive two-column report at `md+`; on-board
      move-grade pointer uses opaque dark fills for legibility
      (`AnalysisWorkbench.tsx`, `AnalysisReport.tsx`, `ClassificationBadge.tsx`)
- [x] Multiplayer chat made prominent: header “Chat” button scrolls the chat
      card into view and focuses input; chat card above Moves; log scrolls by
      `scrollTop` only (`src/app/multiplayer/[roomId]/page.tsx`)
- [ ] Multi-game / bulk analysis queue — **todo** (one game per run)
- [ ] Analysis of positions from live multiplayer games — **todo** (Phase 6)
- [x] Unit tests for the classifier against fixed eval fixtures
      (`tests/classify.test.ts`, `tests/analysis-rows.test.ts`,
      `tests/openings.test.ts`, v3 rules — D28)

## Phase 5 — Accounts and private multiplayer · **done**

- [x] Auth.js (JWT sessions): email/password with Argon2id, optional Google
      (shown disabled until its env vars exist), Mongo adapter on its own
      `MongoClient` (D12), sign-in on `/signin`
- [x] Anonymous → account migration: `POST /api/auth/claim` merges the
      owner cookie's data into the signed-in account, idempotently
- [x] Private 1v1 via invitation links — raw token shown once at creation,
      only its SHA-256 stored in `MultiplayerGame`
- [x] Separate Socket.IO server (`npm run socket`); server-authoritative
      move validation, per-room FIFO queue, SAN replay rebuild, clocks with
      timeout sweep (D12)
- [x] `/multiplayer` lobby (create/list), `/multiplayer/join` invite
      resolver, `/multiplayer/[roomId]` live room (board, clocks, move
      list, resign, connection banners)
- [x] Reconnection/resume (token from URL or `sessionStorage`, `game:sync`
      resync) and live evaluation opt-in per player (client-side Stockfish
      depth 12, same `scoreToWhite` conversion as `/analysis`)
- [ ] Auth rate limiting — **todo** (documented gap below)
- [x] Cross-domain socket authentication (D16): short-lived signed socket
      tickets from the web app let the web and Socket.IO server live on
      different domains (Hostinger Web Apps web + Railway Free socket)
- [x] Room extras (D17): Copy PGN for any room member (guests and spectators
      included), takeback request/accept/decline/cancel between seated
      players with authoritative rollback and clock handover, ephemeral
      room chat (plain text, 280 chars, last 50 replayed, in memory only)

## Puzzles and premium UI · **done** (D21)

- [x] `/puzzles` mate-puzzle trainer: 12 curated puzzles with easy (600–1199),
      medium (1200–1799) and hard (1800+) rating bands; all lines replayed with
      `chess.js`, verified with Stockfish depth 12 and brute-force checked for
      forced checking mate in the exact length (`tests/puzzles.test.ts`)
- [x] Fully controlled solver board: scripted defence auto-replies, final ply
      accepts any legal mating move (`isMatingMove`), wrong moves rejected and
      counted, two-stage hints, show solution/reset/prev/next, queue and
      solved counts; progress persisted locally in `chessverse-puzzles`
      (hydrated via `useSyncExternalStore`)
- [x] Puzzle nav item under Play and dashboard `PuzzleSpotlight` with real
      band counts and rating ranges
- [x] Premium UI refresh: obsidian/emerald tokens with porcelain light theme,
      `.panel` sheen surfaces, checker-fade hero, refined buttons/badges/
      dialogs/cards/sidebar/player cards; shared `PageHeader`/`PageContainer`/
      `EmptyState`/`NoticeCard` applied across dashboard, settings, games,
      import, multiplayer and board studio (board sizing untouched)
- [ ] More puzzles and user-rated dynamic puzzle Elo — **todo** (ratings are
      curated estimates today)

## Phase 6 — Polish · **todo**

- [ ] Custom piece-set upload (ZIP) — labelled Phase 6 in Board Studio today
- [ ] Tablet/mobile layout pass against the acceptance criteria
- [ ] Accessibility pass: focus order, ARIA on the board, reduced motion
- [x] Deployment engine assets: Stockfish files committed under
      `public/engine/` and served with `application/wasm` (D18), so hosted
      builds do not depend on lifecycle scripts
- [ ] Production deployment: Hostinger Web Apps (web) + Railway Free
      (Socket.IO), real env vars in both dashboards, `.env.example` kept as
      the documented template — setup documented and verified locally; the
      live service is switched to Railway Free after its trial

## Ludo and multi-game splash — **done** (D22)

- [x] Game picker splash at `/` (Chess -> `/dashboard`, Ludo -> `/ludo`) with
      shared theme toggle and optional last-room link; app chrome hidden on `/`
- [x] Pure Ludo library (`src/lib/ludo/`): types, 15x15 board geometry, rules
      engine, three bot levels, pure token layout, wire protocol, validation
      and browser helpers; `tests/ludo.test.ts` (26 tests)
- [x] Local table `/ludo/play`: 2/3/4 players, human/bot seats, easy/medium/hard
      bots, pass-and-play, legal-move hints, action log, result card; local
      stats persisted under `chessverse_ludo_stats`
- [x] Live rooms `/ludo/multiplayer` + `/ludo/room/[code]`: separate `/ludo`
      Socket.IO namespace (`server/ludo.ts`) with in-memory rooms, seat tokens,
      spectators, host bot roster edits, server-authoritative dice/moves,
      server bot/away driver, rematch, 50-message ephemeral chat
- [x] Ludo voice chat: WebRTC mesh signaled through the `/ludo` namespace,
      STUN + optional `NEXT_PUBLIC_TURN_*` TURN config, mute/speaking UI,
      honest unsupported/permission messages; `tests/ludo-socket.test.ts`
      (12 tests)
- [x] Separate Ludo shell/nav/breadcrumb in `AppShell`; rules page `/ludo/rules`;
      overview `/ludo` with real local-record tiles; docs (D22, README)
- [ ] Manual two-person voice check with real microphones on LAN and strict
      NAT (headless verification covers blocked-microphone/unsupported paths
      only) — **todo**
- [ ] Ludo room/chat persistence or multi-replica support — **todo** (rooms and
      chat are intentionally in-memory for now)

## Ludo visual overhaul and chess side selection — **done** (D23)

- [x] Ludo board visual overhaul: bright blue patterned frame, saturated
      red/green/yellow/blue yards with white plates and team labels, coloured
      start/home lanes, gold star safe cells and centre badge, vivid tokens
- [x] Per-side dice docks: top band Red/Green, bottom band Blue/Yellow; idle
      seats show compact pills, the active team shows its die and prompt on
      its own side (interactive roll button when it is this browser's turn);
      `LudoTurnCard` keeps status, legal-move chips and action ticker
- [x] Lively animations: dice roll/pip pop, active dock glow, prompt pulse,
      token landing pop and yard halo, board entrance, reduced-motion off
- [x] Chess multiplayer side selection: host picks White/Black/Random in the
      lobby, server resolves random from a crypto byte, host fills that seat,
      invite takes the opposite seat, waiting/join copy names both colours,
      White moves first and the clock starts when the guest joins
- [x] Tests: `tests/multiplayer-sides.test.ts` (10 tests) plus existing 158;
      docs updated (D23, README, roadmap); verified with `npx tsc --noEmit`,
      `npm run lint`, `npm test` (168) and `npm run build`

## Ludo die, board sounds and liveliness — **done** (D24)

- [x] Darker glossy amber die with deep near-black, larger pips and gloss
      highlight; roll-ready idle wiggle
- [x] Stronger 640 ms multi-hop tumble with pips flickering through random
      faces before settling on the real roll, including bot/opponent rolls
      (reduced-motion users see the settled face)
- [x] Generated dice rattle sound `public/sounds/dice.wav` (nine clicks,
      ~430 ms) added to `scripts/generate-sounds.mjs` and `useMoveSound`
      (eleven WAVs total); `public/sounds/README.md` updated
- [x] State-derived Ludo sound cues (`src/lib/ludo/sounds.ts`,
      `src/hooks/useLudoSounds.ts`): dice on roll, move, capture, home chime,
      delayed win flourish; wired into local play and live rooms, follows
      `moveSounds`, silent on first load/unchanged state/rematch
- [x] Extra liveliness: capture shockwave and home golden burst overlays,
      winner trophy pop + colour confetti, frame sheen, breathing active yard,
      twinkling safe stars, dock pop — all disabled under
      `prefers-reduced-motion`
- [x] Tests: `tests/ludo-sounds.test.ts` (8 tests) plus existing 168;
      docs updated (D24, README, roadmap); verified with `npx tsc --noEmit`,
      `npm run lint`, `npm test` (176), `npm run build` and browser probes

## Ludo polish and chess rules/piece sets — **done** (D25–D26)

- [x] Ludo dice skins (D25): six skins (`golden` default, `ivory`, `ruby`,
      `sapphire`, `emerald`, `obsidian`), persisted `diceSkin` setting and a
      reusable `DiceSkinPicker` on the local table, live rooms and `/settings`
- [x] Roll result always visible in `LudoTurnCard` even when a roll has no
      legal move or forfeits (third six), while the board dock only shows the
      face during the move phase so it never leaks onto the next player's die;
      pure `src/lib/ludo/roll.ts` helpers with tests
- [x] Bigger Ludo board and better touch play: board-only playing column with
      rail TurnCard/ResultCard, `14.6rem`/`50rem` fit (642 px at 1440x900,
      768 px at 1920x1080), phone board edge-to-edge matching chess, whole
      active dock is a roll button, larger token hit areas and 40 px+ chips
- [x] Warmer dice sound (D25): felt bed + seven soft low-mid knocks, 440 ms,
      38,852 bytes, 137 Hz dominant, <=16% energy above 2.2 kHz; validation
      updated and `public/sounds/dice.wav` regenerated
- [x] Chess check highlight fix and draw rules (D26): full-line status cache
      and history replay (`positionAfterHistory`), threefold repetition,
      stalemate, insufficient material and 50-move draws reported and used by
      local and multiplayer boards; regression tests for phantom check
- [x] Chess piece sets and live picker (D26): four original SVG families
      (classic, Staunton, Neo, Tournament) combined into eight selectable sets
      (Classic, Staunton, Neo, Tournament, Alpha, Modern, Minimal, Royal);
      Board Studio cards show all 12 pieces and apply on click with no
      Preview/Apply step
- [x] Tests: `tests/ludo-dice-roll.test.ts` (7) and `tests/chess-rules.test.ts`
      (6) plus existing 174; `npx tsc --noEmit`, `npm run lint`, `npm test`
      (187/187, 49 suites), `npm run build`; headless browser checks on local
      and live Ludo tables, `/board-studio`, `/play` and `/settings` with no
      console errors

## Checkers, live rooms and shell navigation — **done** (D27)

- [x] Pure English draughts engine (`src/lib/checkers/`): red/black setup,
      dark-square coordinates, forward man moves, all-direction captures,
      mandatory captures and chained multi-jumps, king promotion ending the
      turn, wins by no pieces/no moves/resignation and draws by 80 quiet
      half-moves or threefold repetition; `tests/checkers.test.ts` (37 tests)
- [x] Bots (`chooseBotMove`): easy random, medium 2-ply, hard 4-ply
      alpha-beta with material/advancement/centre/back-row evaluation
- [x] Local table `/checkers/play`: pass-and-play or bot on easy/medium/hard,
      resign/restart/setup confirmations, state-derived sound cues and local
      stats under `chessverse_checkers_stats` (including draws and per-level
      W/D/L)
- [x] Live rooms `/checkers/multiplayer` + `/checkers/room/[code]`: separate
      `/checkers` Socket.IO namespace (`server/checkers.ts`) with in-memory
      rooms, seat tokens, spectators, host bot add/update/remove and start,
      server-authoritative moves/chains, bot and away drivers, host rematch,
      seated resign, 50-message chat and WebRTC voice relay;
      `tests/checkers-socket.test.ts` (14 tests)
- [x] Checkers UI/CSS: board, pieces, turn/result cards, seat cards, chat and
      voice panels, overview `/checkers` and rules `/checkers/rules`, matching
      Ludo's board-first responsive quality with reduced-motion support
- [x] Shell and splash: Checkers nav/breadcrumb/labels in `AppShell`, Ludo ↔
      Checkers switch links, chess “Explore games” group (All games, Checkers,
      Ludo), brand returns to `/`; three-game `GamePicker` splash with real
      Checkers preview and last Checkers room; metadata updated
- [x] Docs (D27, README, sounds README); verified with `npx tsc --noEmit`,
      `npm run lint`, `npm test` (238/238, 60 suites), `npm run build` and
      headless browser checks
- [ ] Manual two-person Checkers voice check with real microphones on LAN and
      strict NAT — **todo** (unsupported/blocked-microphone paths verified
      headless)
- [ ] Checkers room/chat persistence or multi-replica support — **todo**
      (intentionally in-memory for now)

## UNO, poker-table POV and classification v3 — **done** (D28)

- [x] Pure UNO engine (`src/lib/uno/`): 108-card deck, 7-card deal, 2–10
      players (humans + bots), seeded deterministic shuffle, Skip/Reverse/
      Draw Two/Wild/Wild Draw Four, no stacking, draw-one-play-or-pass,
      automatic missed-UNO penalty, resignation returning the hand, per-viewer
      redaction; `tests/uno.test.ts` + `tests/uno-support.test.ts`
- [x] Bots (easy/medium/hard) and local table `/uno/play`: 2–10 seats,
      human/bot toggles, pass-and-play privacy gate, sound cues and local
      stats under `chessverse_uno_stats`
- [x] Live rooms `/uno/multiplayer` + `/uno/room/[code]`: `/uno` Socket.IO
      namespace (`server/uno.ts`), in-memory rooms, seat tokens, spectators,
      host bot/seat controls, start/rematch/reopen, bot and away drivers,
      50-message chat and WebRTC voice relay; `tests/uno-socket.test.ts`
      (15 tests)
- [x] Poker-table POV redesign: oval felt, viewer anchored at bottom,
      opponents around the rim mirrored by play direction, mini fanned card
      backs and flags, centred draw/discard piles with active-colour ring,
      meta chips, action ticker/status, fanned viewer hand dock with
      container-query overlap and scrolling for large hands; reduced-motion
      and phone layouts
- [x] Shell and splash: UNO in the `/` game picker, chess “Explore games”,
      switch-game links, `AppShell` nav/breadcrumb/labels and metadata
- [x] Chess classification v3: win-probability loss thresholds, real
      sacrifice for Brilliant, sacrifice/save for Great, same-depth MultiPV
      filtering, expanded and validated opening book; `docs/CLASSIFICATION.md`
- [x] Docs (D28, README, sounds README); verified with `npx tsc --noEmit`,
      `npm run lint`, `npm test` (329/329, 76 suites), `npm run build` and
      headless browser checks
- [ ] Manual two-person UNO voice check with real microphones on LAN and
      strict NAT — **todo** (unsupported/blocked-microphone paths verified
      headless)
- [ ] UNO room/chat persistence or multi-replica support — **todo**
      (intentionally in-memory for now)

## DoodleRush — **done** (D29)

- [x] Multiplayer-only real-time drawing and guessing: no bots, no AI
      opponents, no local/single-player mode; private invite rooms for 2–10
      real players (11th join rejected, 2 needed to start)
- [x] `/doodlerush` namespace (`server/doodlerush.ts`): in-memory rooms with
      TTL sweeps, hashed invitation + seat tokens, lobby ready/kick/close/
      leave/host migration, host-editable settings with server validation,
      custom words (count-only in public view), randomized turn order with
      per-round rotation, `choosing → drawing → turn-results → finished`,
      auto-pick at timeout and drawer-skip grace
- [x] Server-authoritative guessing, hints, timers, scoring (guesser
      `max(50, round(1000 * remaining/duration))`, drawer `100` per correct
      guesser), guessed-player lockout, drawer chat filter, exact/alias
      case-insensitive matching, rate limits and message reports; secret word
      and word choices redacted per viewer; new match clears chat
- [x] Canvas: logical 1200×800, pointer events (mouse/touch/pen), brush,
      eraser, whole-canvas fill, undo/redo/clear with confirm, size slider,
      13-colour palette + custom picker, B/E shortcuts; stroke-based Socket.IO
      protocol with batching, sequence/duplicate protection and full snapshots
      for late join/reconnect
- [x] UI (`src/components/doodlerush/`): landing/create/join, lobby,
      desktop 3-column and mobile canvas-first game screen, final leaderboard
      with rematch/back-to-lobby, rules page; DoodleRush card in the `/` picker
      and shell nav/breadcrumb/switch links
- [x] Mongo models (`DoodleRushRoom`, `DoodleRushGame`, `DoodleRushGameHistory`,
      `DoodleRushWord`); finished matches persisted via `onMatchFinished`
- [x] Tests: `tests/doodlerush.test.ts` (29) and
      `tests/doodlerush-socket.test.ts` (11 integration tests); verified with
      `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build` and a
      headless multi-tab desktop/mobile live run (create, invite copy, reload
      reclaim, gates, matches, rematch, canvas sync/resync, chat/report/mute,
      leave/rejoin, kick, close)
- [ ] DoodleRush rooms/chat persistence across socket restarts or multiple
      replicas — **todo** (intentionally in-memory; match history only is
      persisted)
- [ ] Region-limited bucket fill, DoodleRush voice chat or spectator mode —
      **todo** (fill floods the whole canvas; no voice/spectators by design
      so far)

## Snakes & Ladders — **done** (D30)

- [x] Pure Snakes & Ladders library (`src/lib/snake/`): classic 10x10
      serpentine board 1-100 with Start tray, exact roll to finish, classic
      ladder/snake portal set, six grants another roll, three-six forfeit,
      one-time portal resolution, action history ring and descriptions;
      `tests/snake.test.ts` (23 tests)
- [x] Local table `/snake-and-ladders/play`: 2-4 seats, human/bot toggles,
      honest bot pace (`quick|normal|relaxed`), single dice band with 3D die,
      turn/action ticker, result card, local stats under
      `chessverse_snake_stats`
- [x] Animated board and dice: 4-tone pastel board, SVG ladders and snakes,
      `useSnakeAnimator` hop-by-hop token walk + rAF portal glide along the
      exact curve, one-shot move/ladder/snake/skipped/forfeit/win effects,
      CSS 3D die with 900 ms tumble and alternating toss bounce, state-derived
      sound cues (`useSnakeSounds`), reduced-motion support
- [x] Live rooms `/snake-and-ladders/multiplayer` +
      `/snake-and-ladders/room/[code]`: `/snake` Socket.IO namespace
      (`server/snake.ts`), in-memory rooms and TTL sweep, seat tokens,
      spectators, host add/remove bots, start/rematch, server-authoritative
      rolls, bot/away auto-roll driver, 50-message chat and WebRTC voice relay;
      `tests/snake-socket.test.ts` (11 tests), `tests/snake-sounds.test.ts`
      (7 tests)
- [x] Overview `/snake-and-ladders` and rules `/snake-and-ladders/rules`;
      sixth card in the `/` game picker with a real board preview and
      last-room link; `AppShell` nav/breadcrumb/labels and switch links
- [x] Docs (D30, README, roadmap); verified with `npx tsc --noEmit`,
      `npm run lint`, `npm test` (410/410, 101 suites), `npm run build` and
      headless browser checks (sixth splash card, overview record, rules,
      local setup and a full local game to the winner card, live room create,
      bot, roll/replay, chat, spectator view, voice error, finish, rematch,
      refresh reclaim) with no console errors
- [ ] Manual two-person Snakes & Ladders voice check with real microphones
      on LAN and strict NAT — **todo** (unsupported/blocked-microphone paths
      verified headless)
- [ ] Snakes & Ladders room/chat persistence or multi-replica support —
      **todo** (intentionally in-memory for now)

---

## Known honest gaps

- **No auth rate limiting**: sign-in and registration accept unlimited
  attempts. Add rate limiting (or a WAF rule) before exposing the login
  form to the public internet.
- **Username uniqueness is application-level only** — two simultaneous
  registrations with the same username can race (email has a unique
  index).
- **OAuth account linking is disabled** (`allowDangerousEmailAccountLinking:
  false`): a Google sign-in and a password account with the same email stay
  separate identities, deliberately.
- **The invite link is shown once, at creation.** Only its SHA-256 is
  stored, so a room created in another browser cannot re-display its link —
  the lobby says so; there is no rotation endpoint either.
- **Cross-site cookies**: session cookies are `SameSite=Lax`, so they are
  only sent to the web app's own origin. Live multiplayer across hosts
  (Hostinger web + Railway socket) therefore uses short-lived signed socket
  tickets fetched by the web app itself (D16) rather than cookies; tickets
  expire after 5 minutes and are bound to one room, and the client fetches a
  fresh one on every connect/reconnect. Both hosts must share `AUTH_SECRET`
  and point `AUTH_URL` at the web origin for CORS.
- **Room chat and takeback are runtime-only**: chat history (last 50
  messages) and pending takeback requests live in the single socket
  process's memory, with no database persistence, moderation or reporting.
  They vanish on room eviction or a socket restart, and would not be shared
  across multiple socket replicas.
- **Hosted engine requires the static files**: analysis and live evaluation
  run Stockfish in the browser from `/engine/`; if a host does not serve the
  committed `public/engine/` files the engine cannot start. Hosts that send
  `.wasm` without `application/wasm` (Hostinger) are handled by the loader
  wrapper's ArrayBuffer fallback (verify with
  `npm run engine-check -- https://your-domain`, D18).
- Imported games belong to the signed-in account, or — before sign-in — to
  an anonymous per-browser owner cookie (D10). Clearing site data without
  signing in makes the library look empty; that is stated on `/import`.
- Analysis runs one game at a time; there is no bulk/queue analysis, and
  live multiplayer games cannot be analysed yet (Phase 6).
- “Brilliant” and “great” are only granted with real same-depth MultiPV
  uniqueness evidence plus a measured sacrifice or save (D28); a missing
  label means “the evidence was not there”, never “the move was ordinary”
  (`docs/CLASSIFICATION.md`).
- UNO local stats are per-browser `localStorage`; live rooms, chat and voice
  signalling live only in the single socket process's memory and are lost on
  restart. Live voice still needs a manual two-person microphone check.
- Snakes & Ladders local stats are per-browser `localStorage`; live rooms,
  chat and voice signalling live only in the single socket process's memory
  and are lost on restart. Live voice still needs a manual two-person
  microphone check, and bots are pure dice rollers with pace settings only.
- Accuracy is an estimate derived from centipawn loss with a documented
  formula, not a published metric.
- Bulk PGN export and auto-saving played games are not implemented.
- Custom piece upload is not implemented.
