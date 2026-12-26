"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Chess, type Square } from "chess.js";
import {
  Crosshair,
  Database,
  Loader2,
  Play,
  Save,
  Square as StopIcon,
  TriangleAlert,
} from "lucide-react";

import { ChessboardPanel } from "@/components/chess/ChessboardPanel";
import { GameControls } from "@/components/chess/GameControls";
import {
  AnalysisMoveTable,
  ClassificationSummary,
} from "@/components/analysis/AnalysisMoveTable";
import { ClassificationBadge } from "@/components/analysis/ClassificationBadge";
import { EvalBar, formatEval } from "@/components/analysis/EvalBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

import { parsePgn, type PgnGame } from "@/lib/chess/pgn";
import { CLASSIFICATION_VERSION, moverEval } from "@/lib/chess/classify";
import { formatOpening } from "@/lib/chess/openings";
import { buildPositions } from "@/lib/chess/positions";
import { pvToSan, uciToSan } from "@/lib/chess/uci-move";
import { deriveAnalysis } from "@/lib/analysis/rows";
import type { StoredAnalysis } from "@/lib/analysis/types";
import {
  analyseGame,
  type LiveProgress,
  type PositionEval,
} from "@/lib/engine/analyse";
import type { EngineManifest } from "@/lib/engine/manifest";
import {
  startEngine,
  type EngineIdentity,
  type EngineSession,
} from "@/lib/engine/stockfish";
import type { GameSummary } from "@/lib/api/games";
import { useGame } from "@/stores/game-store";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";

type Tab = "library" | "pgn" | "position";

interface GameSource {
  kind: "game";
  key: string;
  sans: string[];
  startFen?: string;
  white: string;
  black: string;
  result: string;
  /** Present only for games already in the library — those can be saved. */
  gameId: string | null;
}

interface PositionSource {
  kind: "position";
  key: string;
  fen: string;
}

type Source = GameSource | PositionSource;

interface RunState {
  /** Identifies which source this run belongs to; stale runs are ignored. */
  key: string;
  status: "starting" | "running" | "complete" | "stopped" | "error";
  evals: PositionEval[];
  live: LiveProgress | null;
  /** From the engine's own `id name` / `id author` — never hardcoded. */
  identity: EngineIdentity | null;
  error: string | null;
}

interface DetailState {
  gameId: string;
  game: PgnGame | null;
  error: string | null;
}

export interface AnalysisWorkbenchProps {
  /** Newest page of the owner's library, for the picker. */
  games: GameSummary[];
  dbConfigured: boolean;
  dbError: string | null;
  /** Written by `scripts/install-engine.mjs`; `null` means not installed. */
  manifest: EngineManifest | null;
}

const DEPTHS = [8, 10, 12, 14, 16, 20] as const;

/**
 * The analysis workbench: pick a game (or paste a PGN / FEN), run Stockfish
 * over every position in a Web Worker, and read the classifications,
 * accuracies and evaluations that come back.
 *
 * The engine only ever runs here, in the browser. The server receives
 * evaluations and re-derives every label itself (see `src/lib/api/analysis.ts`),
 * so what is stored cannot disagree with what is shown.
 */
export function AnalysisWorkbench({
  games,
  dbConfigured,
  dbError,
  manifest,
}: AnalysisWorkbenchProps) {
  const [tab, setTab] = useState<Tab>(games.length > 0 ? "library" : "pgn");
  const [selectedGameId, setSelectedGameId] = useState<string | null>(
    games[0]?.id ?? null,
  );
  const [pgnText, setPgnText] = useState("");
  const [fenText, setFenText] = useState("");
  const [depth, setDepth] = useState<number>(12);

  const [run, setRun] = useState<RunState | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [storedEntry, setStoredEntry] = useState<{
    gameId: string;
    analysis: StoredAnalysis | null;
  } | null>(null);

  const sessionRef = useRef<EngineSession | null>(null);
  const cancelRef = useRef<{ cancelled: boolean } | null>(null);

  const newGame = useGame((s) => s.newGame);
  const loadGame = useGame((s) => s.loadGame);
  const goTo = useGame((s) => s.goTo);
  const step = useGame((s) => s.step);
  const viewPly = useGame((s) => s.viewPly);

  /* ----------------------------- source picking ---------------------------- */

  const deferredPgn = useDeferredValue(pgnText);
  const deferredFen = useDeferredValue(fenText);

  const pgnParsed = useMemo(() => {
    const text = deferredPgn.trim();
    if (!text) return { game: null as PgnGame | null, error: null as string | null };

    try {
      const { games: parsed, errors } = parsePgn(text);
      const chosen = parsed.find((g) => g.sans.length > 0) ?? parsed[0];
      if (!chosen) {
        return {
          game: null,
          error: errors[0]?.message ?? "No game was found in this text.",
        };
      }
      if (chosen.sans.length === 0) {
        return { game: null, error: "This game has no moves to analyse." };
      }
      return { game: chosen, error: null };
    } catch (cause) {
      return {
        game: null,
        error: cause instanceof Error ? cause.message : "This PGN could not be parsed.",
      };
    }
  }, [deferredPgn]);

  const fenParsed = useMemo(() => {
    const text = deferredFen.trim();
    if (!text) return { fen: null as string | null, error: null as string | null };
    try {
      return { fen: new Chess(text).fen(), error: null };
    } catch (cause) {
      return {
        fen: null,
        error: cause instanceof Error ? cause.message : "This FEN is not valid.",
      };
    }
  }, [deferredFen]);

  const detailForSelected =
    detail && detail.gameId === selectedGameId ? detail : null;

  const source = useMemo<Source | null>(() => {
    if (tab === "library") {
      if (!selectedGameId || !detailForSelected?.game) return null;
      const game = detailForSelected.game;
      if (game.sans.length === 0) return null;
      return {
        kind: "game",
        key: `library:${selectedGameId}`,
        sans: game.sans,
        startFen: game.initialFen,
        white: game.whitePlayer,
        black: game.blackPlayer,
        result: game.result,
        gameId: selectedGameId,
      };
    }

    if (tab === "pgn") {
      const game = pgnParsed.game;
      if (!game) return null;
      return {
        kind: "game",
        key: `pgn:${deferredPgn}`,
        sans: game.sans,
        startFen: game.initialFen,
        white: game.whitePlayer,
        black: game.blackPlayer,
        result: game.result,
        gameId: null,
      };
    }

    if (!fenParsed.fen) return null;
    return { kind: "position", key: `fen:${fenParsed.fen}`, fen: fenParsed.fen };
  }, [tab, selectedGameId, detailForSelected, pgnParsed, deferredPgn, fenParsed]);

  const sourceKey = source?.key ?? `empty:${tab}`;

  const sourceError = useMemo(() => {
    if (tab === "library") {
      if (detailForSelected?.error) return detailForSelected.error;
      if (selectedGameId && !detailForSelected) return null; // still loading
      if (games.length === 0) return null;
      if (!selectedGameId) return "Choose a game from your library.";
      return null;
    }
    if (tab === "pgn") return pgnParsed.error;
    return fenParsed.error;
  }, [tab, selectedGameId, detailForSelected, pgnParsed, fenParsed, games.length]);

  /* ------------------------------- effects -------------------------------- */

  // Load the picked game into the shared store so the board, move list and
  // navigation are the same components used everywhere else.
  useEffect(() => {
    if (!source) return;
    try {
      if (source.kind === "position") {
        newGame(source.fen);
      } else {
        loadGame(source.sans, {
          startFen: source.startFen,
          meta: { white: source.white, black: source.black, result: source.result },
        });
      }
    } catch {
      // Unreachable: every source was built by replaying these moves with
      // chess.js a moment ago. Kept so a future change fails soft.
    }
  }, [source, newGame, loadGame]);

  // Switching position abandons any run in flight: its token stops being
  // polled and the current search is interrupted.
  useEffect(() => {
    if (cancelRef.current) cancelRef.current.cancelled = true;
    sessionRef.current?.stop();
  }, [sourceKey]);

  // Keyboard stepping through the analysed game: ←/→ move one ply, Home/End
  // jump to the start or the last move. Ignored while typing in a field or
  // when a modifier key is held so it never fights browser shortcuts.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          step(-1);
          break;
        case "ArrowRight":
          event.preventDefault();
          step(1);
          break;
        case "Home":
          event.preventDefault();
          goTo(0);
          break;
        case "End":
          event.preventDefault();
          goTo(Number.MAX_SAFE_INTEGER);
          break;
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [step, goTo]);

  useEffect(
    () => () => {
      sessionRef.current?.dispose();
      sessionRef.current = null;
    },
    [],
  );

  // Fetch the PGN of the selected library game (and, separately, whether an
  // analysis is already stored for it).
  useEffect(() => {
    if (tab !== "library" || !selectedGameId) return;
    if (detail?.gameId === selectedGameId) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/games/${selectedGameId}`);
        const body = (await response.json().catch(() => null)) as {
          game?: { pgn: string };
          error?: string;
        } | null;
        if (!response.ok || !body?.game) {
          throw new Error(body?.error ?? `The game could not be loaded (HTTP ${response.status}).`);
        }
        const { games: parsed } = parsePgn(body.game.pgn);
        const game = parsed[0] ?? null;
        if (!cancelled) {
          setDetail({
            gameId: selectedGameId,
            game,
            error: game ? null : "The stored PGN could not be parsed.",
          });
        }
      } catch (cause) {
        if (!cancelled) {
          setDetail({
            gameId: selectedGameId,
            game: null,
            error: cause instanceof Error ? cause.message : "The game could not be loaded.",
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tab, selectedGameId, detail]);

  // Guard on the state itself rather than a ref: React's development
  // double-invoke re-runs this effect before the first response lands, and a
  // ref set on the first pass would cancel the only request that could still
  // deliver. Re-running when the answer is already here costs one request at
  // most; being wrong costs a missing stored analysis.
  useEffect(() => {
    if (tab !== "library" || !selectedGameId) return;
    if (storedEntry?.gameId === selectedGameId) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/analysis?gameId=${selectedGameId}`);
        const body = (await response.json().catch(() => null)) as {
          analysis?: StoredAnalysis | null;
        } | null;
        if (!cancelled) {
          setStoredEntry({ gameId: selectedGameId, analysis: body?.analysis ?? null });
        }
      } catch {
        if (!cancelled) {
          setStoredEntry({ gameId: selectedGameId, analysis: null });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tab, selectedGameId, storedEntry]);

  /* ------------------------------ run state ------------------------------- */

  const activeRun = run && run.key === sourceKey ? run : null;
  const running =
    activeRun?.status === "starting" || activeRun?.status === "running";

  const getSession = useCallback(async (): Promise<EngineSession> => {
    if (sessionRef.current) return sessionRef.current;
    if (!manifest) {
      throw new Error(
        "The engine files are not installed — run `npm run engine` and reload.",
      );
    }
    const session = await startEngine(manifest.script);
    sessionRef.current = session;
    return session;
  }, [manifest]);

  const startAnalysis = useCallback(async () => {
    if (!source || running) return;

    const key = source.key;
    const token = { cancelled: false };
    cancelRef.current = token;
    setLoadedKey(null);
    setRun({ key, status: "starting", evals: [], live: null, identity: null, error: null });

    try {
      const session = await getSession();
      setRun((prev) =>
        prev && prev.key === key
          ? { ...prev, status: "running", identity: session.identity }
          : prev,
      );

      const sans = source.kind === "game" ? source.sans : [];
      const startFen = source.kind === "game" ? source.startFen : source.fen;

      const result = await analyseGame({
        session,
        sans,
        startFen,
        depth,
        // Three lines per position: the classifier measures how unique the
        // best move is (brilliant/great evidence) from the alternates.
        multiPv: 3,
        onPosition: (position) =>
          setRun((prev) =>
            prev && prev.key === key
              ? { ...prev, evals: [...prev.evals, position] }
              : prev,
          ),
        onProgress: (progress) =>
          setRun((prev) =>
            prev && prev.key === key ? { ...prev, live: progress } : prev,
          ),
        isCancelled: () => token.cancelled,
      });

      setRun((prev) =>
        prev && prev.key === key
          ? {
              ...prev,
              status: result.cancelled ? "stopped" : "complete",
              evals: result.evals,
              live: null,
            }
          : prev,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setRun((prev) =>
        prev && prev.key === key
          ? { ...prev, status: "error", error: message, live: null }
          : prev,
      );
    }
  }, [source, running, depth, getSession]);

  const stopAnalysis = useCallback(() => {
    if (cancelRef.current) cancelRef.current.cancelled = true;
    sessionRef.current?.stop();
  }, []);

  /* ------------------------------ derivation ------------------------------ */

  const positions = useMemo(() => {
    if (!source) return [];
    return source.kind === "game"
      ? buildPositions(source.sans, source.startFen)
      : buildPositions([], source.fen);
  }, [source]);

  const derived = useMemo(() => {
    if (!source || !activeRun || activeRun.evals.length === 0) return null;
    return source.kind === "game"
      ? deriveAnalysis(activeRun.evals, source.sans, source.startFen)
      : deriveAnalysis(activeRun.evals, [], source.fen);
  }, [source, activeRun]);

  const stored =
    storedEntry && selectedGameId && storedEntry.gameId === selectedGameId
      ? storedEntry.analysis
      : null;

  const hasLiveRows = (derived?.rows.length ?? 0) > 0;
  const showStored = Boolean(stored) && !running && (loadedKey === sourceKey || !hasLiveRows);

  const identity = activeRun?.identity ?? null;

  const displayed = useMemo(() => {
    if (showStored && stored) {
      return {
        rows: stored.moveAnalyses,
        white: stored.whiteAccuracy,
        black: stored.blackAccuracy,
        opening: stored.openingInformation,
        depth: stored.analysisDepth,
        engine: `${stored.engineName} ${stored.engineVersion}`,
        partial: false,
        critical: stored.criticalPositions,
        classificationVersion: stored.classificationVersion,
      };
    }
    if (derived && activeRun) {
      const opening = derived.opening;
      return {
        rows: derived.rows,
        white: derived.whiteAccuracy,
        black: derived.blackAccuracy,
        opening: opening
          ? { eco: opening.eco, name: formatOpening(opening) }
          : undefined,
        depth,
        engine: identity ? identity.name : null,
        partial: activeRun.status === "stopped" || derived.rows.length < (source?.kind === "game" ? source.sans.length : 0),
        critical: derived.criticalPositions,
        classificationVersion: derived.classificationVersion,
      };
    }
    return null;
  }, [showStored, stored, derived, activeRun, depth, identity, source]);

  // A run stopped early can leave one side with no judged moves; 0.0% would
  // read as "played terribly" when it actually means "not judged yet".
  const judgedSides = useMemo(() => {
    const sides = { white: false, black: false };
    for (const row of displayed?.rows ?? []) {
      if (row.color === "w") sides.white = true;
      else sides.black = true;
    }
    return sides;
  }, [displayed]);

  // The review's jump list: the plies where the evaluation really moved,
  // each with the move that was played and how it was classified. Capped so
  // the card keeps a predictable height — the full list lives in the move
  // table, and the count above it says how many there are in total.
  const criticalMoments = useMemo(() => {
    const critical = displayed?.critical ?? [];
    return critical.slice(0, 5).map((entry) => ({
      ply: entry.ply,
      swing: entry.swing,
      san: source?.kind === "game" ? source.sans[entry.ply] : null,
      row: displayed?.rows[entry.ply],
    }));
  }, [displayed, source]);

  const canSave =
    source?.kind === "game" &&
    Boolean(source.gameId) &&
    activeRun?.status === "complete" &&
    activeRun.evals.length === source.sans.length + 1 &&
    Boolean(identity?.name) &&
    Boolean(manifest);

  const saveAnalysis = useCallback(async () => {
    if (!canSave || !source || source.kind !== "game" || !source.gameId) return;
    if (!activeRun || !identity?.name || !manifest) return;

    setSaving(true);
    try {
      const response = await fetch("/api/analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: source.gameId,
          engineName: identity.name,
          engineVersion: manifest.version,
          depth,
          settings: { flavor: manifest.flavor, ranIn: "browser" },
          evals: activeRun.evals.map((point) => ({
            ply: point.ply,
            cp: point.cp,
            mate: point.mate,
            bestMove: point.bestMove,
            pv: point.pv,
            depth: point.depth,
            nodes: point.nodes,
            // MultiPV alternates — the server re-checks their legality and
            // derives uniqueness evidence (brilliant/great) from them.
            lines: point.lines,
          })),
        }),
      });
      const body = (await response.json().catch(() => null)) as {
        analysis?: StoredAnalysis;
        error?: string;
      } | null;

      if (!response.ok || !body?.analysis) {
        toast.error("Could not save the analysis", {
          description: body?.error ?? `HTTP ${response.status}`,
        });
        return;
      }

      setStoredEntry({ gameId: source.gameId, analysis: body.analysis });
      setLoadedKey(source.key);
      toast.success("Analysis saved", {
        description: `Depth ${body.analysis.analysisDepth}, ${body.analysis.moveAnalyses.length} moves classified.`,
      });
    } catch {
      toast.error("Could not save the analysis", {
        description: "The server could not be reached.",
      });
    } finally {
      setSaving(false);
    }
  }, [canSave, source, activeRun, identity, manifest, depth]);

  /* -------------------------------- board -------------------------------- */

  const bestMoveArrow = useMemo(() => {
    // Sage accent (#82b879 = --primary) so the arrow matches the design
    // tokens used everywhere else on the board.
    const color = "#82b879";
    const uci = activeRun?.evals[viewPly]?.bestMove;
    if (uci && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
      return [
        {
          startSquare: uci.slice(0, 2) as Square,
          endSquare: uci.slice(2, 4) as Square,
          color,
        },
      ];
    }

    // A stored analysis keeps the engine's choice in SAN; resolve it against
    // the position it belongs to so the arrow is as real as the stored move.
    const row = displayed?.rows[viewPly];
    const position = positions[viewPly];
    if (!row || !position) return [];
    try {
      const move = new Chess(position.fen)
        .moves({ verbose: true })
        .find((candidate) => candidate.san === row.bestMove);
      return move
        ? [{ startSquare: move.from, endSquare: move.to, color }]
        : [];
    } catch {
      return [];
    }
  }, [activeRun, viewPly, displayed, positions]);

  const bar = useMemo(() => {
    if (running && activeRun?.live?.live) {
      const live = activeRun.live.live;
      return { cp: live.cp, mate: live.mate, live: true };
    }
    const point = activeRun?.evals[viewPly];
    if (point) return { cp: point.cp, mate: point.mate, live: false };

    // A stored analysis holds the same evaluations, one row per move: the
    // bar keeps working after a reload without re-running the engine.
    const rows = displayed?.rows;
    if (rows && rows.length > 0) {
      if (viewPly < rows.length) {
        const row = rows[viewPly];
        return { cp: row.evalBefore, mate: row.evalBeforeMate, live: false };
      }
      const last = rows[rows.length - 1];
      return { cp: last.evalAfter, mate: last.evalAfterMate, live: false };
    }

    return { cp: undefined, mate: undefined, live: false };
  }, [running, activeRun, viewPly, displayed]);

  const liveLine = useMemo(() => {
    const live = activeRun?.live;
    if (!live?.live?.pv?.length) return [];
    const position = positions[live.currentPly];
    if (!position) return [];
    return pvToSan(position.fen, live.live.pv).slice(0, 12);
  }, [activeRun, positions]);

  /**
   * What the engine panel says about the position on the board: the
   * evaluation, the depth it was searched to, the engine's first choice,
   * its alternatives (MultiPV) and the principal variation. Live runs come
   * from the raw search; a stored analysis comes from its rows — the same
   * numbers either way, never invented.
   */
  const readout = useMemo(() => {
    const position = positions[viewPly];
    if (!position) return null;

    const point = activeRun?.evals[viewPly];
    if (point) {
      const lines = point.lines ?? [];
      const marginCp =
        lines.length >= 2
          ? Math.max(
              0,
              moverEval(position.turn, lines[0].cp) -
                moverEval(position.turn, lines[1].cp),
            )
          : undefined;
      return {
        cp: point.cp,
        mate: point.mate,
        depth: point.depth,
        bestSan: uciToSan(position.fen, point.bestMove),
        marginCp,
        alternatives: lines.slice(1, 4).map((line) => ({
          san: uciToSan(position.fen, line.move) ?? line.move,
          evalText: formatEval(line.cp, line.mate),
        })),
        pv: pvToSan(position.fen, point.pv ?? []).slice(0, 10),
      };
    }

    const row = displayed?.rows[viewPly];
    if (row) {
      return {
        cp: row.evalBefore,
        mate: row.evalBeforeMate,
        depth: row.depth,
        bestSan: row.bestMove,
        marginCp: row.marginCp,
        alternatives: row.alternativeMove
          ? [{ san: row.alternativeMove, evalText: null }]
          : [],
        pv: row.pv.slice(0, 10),
      };
    }

    // Past the last move there is no row of its own; the final position's
    // evaluation is the last move's evaluation after it was played.
    const last = displayed?.rows[viewPly - 1];
    if (viewPly > 0 && last) {
      return {
        cp: last.evalAfter,
        mate: last.evalAfterMate,
        depth: last.depth,
        bestSan: null,
        marginCp: undefined,
        alternatives: [],
        pv: [],
      };
    }

    return null;
  }, [positions, viewPly, activeRun, displayed]);

  /* -------------------------------- render -------------------------------- */

  const totalPositions = source
    ? source.kind === "game"
      ? source.sans.length + 1
      : 1
    : 0;

  // Height budget for everything that is not the board: top bar, page
  // padding, the page header and the control strip under the board. The
  // notice cards above the grid appear only when something is missing, so
  // their height is added on top — the board gives up that space instead
  // of pushing the page into a scroll. The source picker lives in the
  // right rail, so its height never touches the board's budget.
  const noticeReserve =
    (!manifest ? 130 : 0) + (!dbConfigured ? 145 : 0) + (dbError ? 210 : 0);
  const boardReserve = `calc(13.25rem + ${noticeReserve}px)`;

  return (
    <PageContainer size="wide" className="page-enter pt-4 pb-3 lg:pt-4 lg:pb-3">
      <PageHeader
        className="mb-3"
        title="Game analysis"
        description="Every eval and classification is real Stockfish output."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {manifest ? (
              <>
                <Badge variant="outline" className="font-mono">
                  {manifest.package} {manifest.version} · {manifest.flavor}
                </Badge>
                <a
                  href={manifest.licenceFile}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Licence ({manifest.licence})
                </a>
                <a
                  href={manifest.sourceFile}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Engine source
                </a>
              </>
            ) : (
              <Badge variant="destructive">engine not installed</Badge>
            )}
            {identity ? (
              <Badge variant="secondary" className="font-mono">
                {identity.name}
              </Badge>
            ) : null}
          </div>
        }
      />

      {!manifest ? (
        <Card className="mb-4 border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-warning" aria-hidden="true" />
              Engine files are missing
            </CardTitle>
            <CardDescription>
              Run <span className="font-mono">npm run engine</span> (or{" "}
              <span className="font-mono">npm install</span>) and reload — the
              Stockfish files are copied into <span className="font-mono">public/engine/</span>{" "}
              at install time. Nothing else on the site needs them.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {!dbConfigured ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-base">Saving is disabled</CardTitle>
            <CardDescription>
              <span className="font-mono">MONGODB_URI</span> is not set, so
              analyses cannot be stored in your library. Everything else on
              this page — the engine, the classifications, the accuracy —
              still works, because it all runs in your browser.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {dbError ? (
        <Card className="mb-4 border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
              Could not reach the database
            </CardTitle>
            <CardDescription>The stored library could not be listed.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 font-mono text-xs text-destructive">
              {dbError}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-4">

          {/* ------------------------------- board ------------------------------ */}
          {/* `.board-fit` wraps the board AND the control strip under it, so
              the whole unit fits the viewport with no page scroll. The eval
              bar sits beside the board inside the wrapper; the clamp adds
              its width back, so the board keeps the full height budget. */}
          <div
            className="board-fit flex flex-col gap-1.5"
            style={
              {
                "--board-reserve": boardReserve,
                "--board-siblings": "3.75rem",
              } as React.CSSProperties
            }
          >
            <div className="flex min-w-0 gap-3">
              <EvalBar
                cp={bar.cp}
                mate={bar.mate}
                live={bar.live}
                caption={
                  running
                    ? "live"
                    : viewPly === 0
                      ? "start"
                      : `ply ${viewPly}`
                }
              />
              <div className="min-w-0 flex-1">
                <ChessboardPanel
                  allowMove={false}
                  allowArrows={false}
                  arrows={bestMoveArrow}
                />
              </div>
            </div>

            <GameControls />
          </div>
        </div>

        {/* -------------------------------- rail -------------------------------- */}
        {/* Capped to what is left after the page chrome and any notice
            cards, so the rail scrolls internally instead of stretching
            the page past the viewport. */}
        <aside
          className="scrollbar-thin flex min-w-0 flex-col gap-3 lg:sticky lg:top-[calc(4.75rem-var(--focus-shift,0px))] lg:max-h-[var(--rail-max)] lg:self-start lg:overflow-y-auto"
          style={
            { "--rail-max": `calc(100dvh - ${187 + noticeReserve}px + var(--focus-shift,0px))` } as React.CSSProperties
          }
        >
          {/* ------------------------------ source ------------------------------ */}
          <Card className="shrink-0">
            <CardContent className="flex flex-wrap items-center gap-2 pt-4">
              <Tabs
                value={tab}
                onValueChange={(value) => setTab(value as Tab)}
              >
                <TabsList>
                  <TabsTrigger value="library">Library game</TabsTrigger>
                  <TabsTrigger value="pgn">Paste PGN</TabsTrigger>
                  <TabsTrigger value="position">Position (FEN)</TabsTrigger>
                </TabsList>
              </Tabs>

              {tab === "library" ? (
                games.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No games yet —{" "}
                    <Link
                      href="/import"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      import a PGN
                    </Link>{" "}
                    first.
                  </p>
                ) : (
                  <Select
                    value={selectedGameId ?? ""}
                    onValueChange={(value) => setSelectedGameId(value)}
                  >
                    <SelectTrigger
                      className="h-9 w-full min-w-56 sm:w-72"
                      aria-label="Choose a game from your library"
                    >
                      <SelectValue placeholder="Choose a game" />
                    </SelectTrigger>
                    <SelectContent>
                      {games.map((game) => (
                        <SelectItem key={game.id} value={game.id}>
                          {game.white} vs {game.black} · {game.result} ·{" "}
                          {game.totalMoves} moves
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )
              ) : null}

              {tab === "pgn" ? (
                <>
                  <Label
                    htmlFor="analysis-pgn"
                    className="shrink-0 text-xs text-muted-foreground"
                  >
                    PGN — first game with moves
                  </Label>
                  <Textarea
                    id="analysis-pgn"
                    value={pgnText}
                    onChange={(event) => setPgnText(event.target.value)}
                    placeholder={'[Event "Casual game"]\n[White "Alice"]\n[Black "Bob"]\n\n1. e4 e5 2. Nf3 Nc6 *'}
                    className="min-h-20 w-full shrink-0 font-mono text-xs"
                    spellCheck={false}
                  />
                </>
              ) : null}

              {tab === "position" ? (
                <>
                  <Label
                    htmlFor="analysis-fen"
                    className="shrink-0 text-xs text-muted-foreground"
                  >
                    FEN — one position, not a game
                  </Label>
                  <Input
                    id="analysis-fen"
                    value={fenText}
                    onChange={(event) => setFenText(event.target.value)}
                    placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                    className="h-9 w-full min-w-56 shrink-0 font-mono text-xs sm:w-80"
                    spellCheck={false}
                  />
                </>
              ) : null}

              {sourceError ? (
                <p className="w-full text-xs text-destructive" role="alert">
                  {sourceError}
                </p>
              ) : null}

              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Label htmlFor="analysis-depth" className="text-xs text-muted-foreground">
                  Depth
                </Label>
                <Select
                  value={String(depth)}
                  onValueChange={(value) => setDepth(Number(value))}
                >
                  <SelectTrigger id="analysis-depth" className="h-8 w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPTHS.map((value) => (
                      <SelectItem key={value} value={String(value)}>
                        {value} plies
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {running ? (
                  <Button type="button" variant="destructive" onClick={stopAnalysis}>
                    <StopIcon className="size-3.5" aria-hidden="true" />
                    Stop
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => void startAnalysis()}
                    disabled={!source || !manifest || Boolean(sourceError)}
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    {activeRun ? "Analyse again" : "Start analysis"}
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void saveAnalysis()}
                  disabled={!canSave || saving}
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="size-3.5" aria-hidden="true" />
                  )}
                  Save to library
                </Button>

                {stored && hasLiveRows ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setLoadedKey(showStored ? null : sourceKey)}
                  >
                    <Database className="size-3.5" aria-hidden="true" />
                    {showStored ? "Show this run" : "Show stored analysis"}
                  </Button>
                ) : null}

                {source?.kind === "game" && !source.gameId ? (
                  <p className="w-full text-xs text-muted-foreground">
                    Ad-hoc analyses are not saved — import the PGN into your
                    library to keep one.
                  </p>
                ) : null}
                {source?.kind === "position" ? (
                  <p className="w-full text-xs text-muted-foreground">
                    A single position is evaluated but never stored; an
                    analysis needs a game from your library.
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
          {/* --------------------------- engine panel --------------------------- */}
          <Card className="shrink-0">
            <CardContent className="flex flex-col gap-2 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium" role="status" aria-live="polite">
                  {statusText(activeRun, totalPositions, depth)}
                </p>
                {activeRun?.identity ? (
                  <span className="font-mono text-xs text-muted-foreground">
                    {activeRun.identity.name} · {activeRun.identity.author}
                  </span>
                ) : null}
              </div>

              {running && activeRun?.live ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-muted-foreground">
                  <span>depth {activeRun.live.live.depth ?? "–"}</span>
                  <span>
                    {activeRun.live.live.nodes !== undefined
                      ? `${formatNumber(activeRun.live.live.nodes)} nodes`
                      : "–"}
                  </span>
                  <span>
                    {activeRun.live.live.nps !== undefined
                      ? `${formatNumber(activeRun.live.live.nps)} nps`
                      : "–"}
                  </span>
                  <span className="text-foreground">
                    {evalText(activeRun.live.live.cp, activeRun.live.live.mate)}
                  </span>
                </div>
              ) : null}

              {liveLine.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  <span className="text-dim">Line: </span>
                  <span className="font-mono">{liveLine.join(" ")}</span>
                </p>
              ) : null}

              {readout ? (
                <div className="flex flex-col gap-1 rounded-md border border-border bg-surface-sunken px-2.5 py-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
                    <span className="text-foreground">
                      {formatEval(readout.cp, readout.mate)}
                    </span>
                    <span className="text-muted-foreground">
                      depth {readout.depth}
                    </span>
                    {readout.bestSan ? (
                      <span className="text-muted-foreground">
                        best <span className="text-foreground">{readout.bestSan}</span>
                      </span>
                    ) : null}
                    {readout.marginCp !== undefined ? (
                      <span
                        className="text-muted-foreground"
                        title="Gap between the best and second-best line, from the mover's point of view."
                      >
                        margin {readout.marginCp}cp
                      </span>
                    ) : null}
                  </div>
                  {readout.alternatives.length > 0 ? (
                    <p className="font-mono text-xs text-muted-foreground">
                      <span className="text-dim">Alternatives: </span>
                      {readout.alternatives.map((alternative, index) => (
                        <span key={alternative.san}>
                          {index > 0 ? ", " : ""}
                          {alternative.san}
                          {alternative.evalText
                            ? ` (${alternative.evalText})`
                            : ""}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {readout.pv.length > 0 ? (
                    <p
                      className="truncate font-mono text-xs text-muted-foreground"
                      title={readout.pv.join(" ")}
                    >
                      <span className="text-dim">PV </span>
                      {readout.pv.join(" ")}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {activeRun?.status === "error" && activeRun.error ? (
                <p className="text-xs text-destructive">{activeRun.error}</p>
              ) : null}
            </CardContent>
          </Card>

          {/* --------------------------- game review ---------------------------- */}
          <Card className="min-h-0 lg:max-h-[45%] lg:overflow-y-auto">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Game review</CardTitle>
              <CardDescription>
                Estimates from centipawn loss — see docs/CLASSIFICATION.md
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border border-border bg-surface p-2">
                  <p className="text-xs text-muted-foreground">White</p>
                  <p className="font-mono text-lg tabular-nums">
                    {displayed && judgedSides.white
                      ? displayed.white.toFixed(1)
                      : "–"}
                    <span className="text-xs text-muted-foreground">%</span>
                  </p>
                </div>
                <div className="rounded-md border border-border bg-surface p-2">
                  <p className="text-xs text-muted-foreground">Black</p>
                  <p className="font-mono text-lg tabular-nums">
                    {displayed && judgedSides.black
                      ? displayed.black.toFixed(1)
                      : "–"}
                    <span className="text-xs text-muted-foreground">%</span>
                  </p>
                </div>
              </div>

              <p className="font-mono text-xs text-muted-foreground">
                {displayed
                  ? `depth ${displayed.depth} · ${displayed.engine ?? "engine unknown"}`
                  : "no analysis yet"}
              </p>

              {displayed?.opening?.name ? (
                <p className="text-xs text-muted-foreground">
                  {displayed.opening.eco ? `${displayed.opening.eco} · ` : ""}
                  {displayed.opening.name}
                </p>
              ) : null}

              {displayed && displayed.classificationVersion < CLASSIFICATION_VERSION ? (
                <p className="rounded-md border border-info/40 bg-info/10 px-2.5 py-1.5 text-xs text-info">
                  Saved with classification rules v
                  {displayed.classificationVersion} — the current rules are v
                  {CLASSIFICATION_VERSION}. Re-run the analysis to re-grade
                  these moves.
                </p>
              ) : null}

              {displayed?.partial ? (
                <p className="text-xs text-warning">
                  Partial: only the positions actually searched are classified.
                </p>
              ) : null}

              <ClassificationSummary rows={displayed?.rows ?? []} />

              {criticalMoments.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Crosshair className="size-3.5 text-warning" aria-hidden="true" />
                    Critical positions
                    <span className="font-mono tabular-nums text-dim">
                      {displayed?.critical.length}
                    </span>
                  </p>
                  <ul className="flex flex-col gap-0.5">
                    {criticalMoments.map((moment) => (
                      <li key={moment.ply}>
                        <button
                          type="button"
                          onClick={() => goTo(moment.ply + 1)}
                          title={`Evaluation moved ${(moment.swing / 100).toFixed(2)} pawns for ${moment.swing > 0 ? "White" : "Black"}`}
                          className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors hover:bg-accent"
                        >
                          <span className="w-10 shrink-0 font-mono text-muted-foreground">
                            {Math.floor(moment.ply / 2) + 1}
                            {moment.ply % 2 === 0 ? "." : "…"}
                          </span>
                          <span className="font-mono text-foreground">
                            {moment.san ?? `ply ${moment.ply}`}
                          </span>
                          {moment.row ? (
                            <ClassificationBadge
                              compact
                              classification={moment.row.classification}
                            />
                          ) : null}
                          <span className="ml-auto font-mono tabular-nums text-muted-foreground">
                            {moment.swing > 0 ? "+" : ""}
                            {(moment.swing / 100).toFixed(2)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {(displayed?.critical.length ?? 0) > criticalMoments.length ? (
                    <p className="text-xs text-dim">
                      …and {displayed!.critical.length - criticalMoments.length}{" "}
                      more in the move list.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <AnalysisMoveTable
            className="min-h-40 max-h-[24rem] flex-1 lg:max-h-none"
            sans={source?.kind === "game" ? source.sans : []}
            rows={displayed?.rows ?? []}
            selectedPly={viewPly}
            onSelect={goTo}
            analysing={running}
          />
        </aside>
      </div>
    </PageContainer>
  );
}

/* ------------------------------- helpers -------------------------------- */

function statusText(
  run: RunState | null,
  totalPositions: number,
  depth: number,
): string {
  if (!run) return "Ready — pick a game and start the engine.";

  switch (run.status) {
    case "starting":
      return "Starting the engine…";
    case "running": {
      const done = run.evals.length;
      const current = Math.min(done + 1, totalPositions);
      return `Searching position ${current} of ${totalPositions} · target depth ${depth}`;
    }
    case "complete":
      return `Analysed all ${run.evals.length} positions at depth ${depth}.`;
    case "stopped":
      return `Stopped after ${run.evals.length} of ${totalPositions} positions — the rows below cover only what was actually searched.`;
    case "error":
      return "The engine could not complete this run.";
  }
}

function evalText(cp: number | undefined, mate: number | undefined): string {
  return formatEval(cp, mate);
}

function formatNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}
