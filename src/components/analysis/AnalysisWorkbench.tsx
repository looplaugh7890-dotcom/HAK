"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Chess, type Move, type Square } from "chess.js";
import {
  Database,
  FileText,
  Loader2,
  Play,
  Save,
  Square as StopIcon,
  TriangleAlert,
} from "lucide-react";

import { ChessboardPanel, type BoardBadge } from "@/components/chess/ChessboardPanel";
import { GameControls } from "@/components/chess/GameControls";
import { AnalysisMoveTable } from "@/components/analysis/AnalysisMoveTable";
import { AnalysisReport } from "@/components/analysis/AnalysisReport";
import { AnalysisCoach } from "@/components/analysis/AnalysisCoach";
import { VariationExplorer } from "@/components/analysis/VariationExplorer";
import { CLASSIFICATION_META } from "@/components/analysis/ClassificationBadge";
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
import { moverEval } from "@/lib/chess/classify";
import { formatOpening } from "@/lib/chess/openings";
import {
  buildPositions,
  type Position,
} from "@/lib/chess/positions";
import { pvToSan, uciToSan } from "@/lib/chess/uci-move";
import { deriveAnalysis, type AnalysisRow } from "@/lib/analysis/rows";
import type { StoredAnalysis } from "@/lib/analysis/types";
import { ANALYSIS_PGN_STORAGE_KEY } from "@/lib/analysis/links";
import {
  appendVariationMove,
  playVariationSan,
  variationFen,
  type VariationEvalState,
  type VariationMove,
  type VariationState,
} from "@/lib/analysis/variation";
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
import { scoreToWhite } from "@/lib/engine/uci";
import type { GameSummary } from "@/lib/api/games";
import {
  selectFen,
  useGame,
  type PromotionPiece,
} from "@/stores/game-store";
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
  /** Deep link: open this library game (even if outside the newest page). */
  initialGameId?: string | null;
  /** Deep link: PGN carried in the URL query string. */
  initialPgn?: string | null;
  /** Deep link: PGN stored in this tab's sessionStorage under the marker key. */
  initialStoredPgn?: boolean;
  /** Deep link: start the Stockfish run automatically once ready. */
  autoStart?: boolean;
}

const DEPTHS = [8, 10, 12, 14, 16, 20] as const;
/** Variation searches never need more than this many plies to teach a line. */
const VARIATION_DEPTH_CAP = 12;

/** `useSyncExternalStore` needs a stable subscribe; sessionStorage never notifies. */
const subscribeStorageNever = () => () => {};
function readStoredAnalysisPgn(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(ANALYSIS_PGN_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}
function readStoredAnalysisPgnOnServer(): string {
  return "";
}

function deriveMove(
  positions: Position[],
  sans: string[],
  ply: number,
): { from: Square; to: Square } | null {
  if (ply <= 0 || ply > sans.length) return null;
  const before = positions[ply - 1]?.fen;
  if (!before) return null;
  try {
    const move = new Chess(before)
      .moves({ verbose: true })
      .find((candidate) => candidate.san === sans[ply - 1]);
    return move ? { from: move.from, to: move.to } : null;
  } catch {
    return null;
  }
}

function arrowFromSan(
  fen: string,
  san: string | null | undefined,
  color: string,
): Array<{ startSquare: Square; endSquare: Square; color: string }> {
  if (!san) return [];
  try {
    const move = new Chess(fen)
      .moves({ verbose: true })
      .find((candidate) => candidate.san === san);
    return move ? [{ startSquare: move.from, endSquare: move.to, color }] : [];
  } catch {
    return [];
  }
}

/**
 * The analysis workbench: pick a game (or paste a PGN / FEN), run Stockfish
 * over every position in a Web Worker, and read the classifications,
 * accuracies, coaching explanations and variations that come back.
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
  initialGameId = null,
  initialPgn = null,
  initialStoredPgn = false,
  autoStart = false,
}: AnalysisWorkbenchProps) {
  const [tab, setTab] = useState<Tab>(
    initialGameId
      ? "library"
      : initialPgn || initialStoredPgn
        ? "pgn"
        : games.length > 0
          ? "library"
          : "pgn",
  );
  const [selectedGameId, setSelectedGameId] = useState<string | null>(
    initialGameId ?? games[0]?.id ?? null,
  );
  const [pgnDraft, setPgnDraft] = useState<string | null>(
    initialStoredPgn ? null : (initialPgn ?? ""),
  );
  // A long PGN parked in sessionStorage is read through an external-store
  // subscription: the server snapshot is "", the client snapshot picks the
  // stored text up right after hydration without an effect writing state.
  const storedSessionPgn = useSyncExternalStore(
    subscribeStorageNever,
    readStoredAnalysisPgn,
    readStoredAnalysisPgnOnServer,
  );
  const pgnText = pgnDraft ?? (initialStoredPgn ? storedSessionPgn : "");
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

  const [variation, setVariation] = useState<VariationState | null>(null);
  const [variationEval, setVariationEval] = useState<VariationEvalState | null>(null);

  const sessionRef = useRef<EngineSession | null>(null);
  const cancelRef = useRef<{ cancelled: boolean } | null>(null);
  const variationTokenRef = useRef<{ cancelled: boolean; active: boolean } | null>(null);
  const autoStartedRef = useRef(false);

  const newGame = useGame((s) => s.newGame);
  const loadGame = useGame((s) => s.loadGame);
  const goTo = useGame((s) => s.goTo);
  const step = useGame((s) => s.step);
  const viewPly = useGame((s) => s.viewPly);
  const storeFen = useGame(selectFen);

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
  }, [
    tab,
    selectedGameId,
    detailForSelected,
    pgnParsed,
    deferredPgn,
    fenParsed,
  ]);

  const sourceKey = source?.key ?? `empty:${tab}`;

  const sourceError = useMemo(() => {
    if (tab === "library") {
      if (detailForSelected?.error) return detailForSelected.error;
      if (selectedGameId && !detailForSelected) return null; // still loading
      if (games.length === 0) return null;
      if (!selectedGameId) return "Choose a game from your library.";
      return null;
    }
    if (tab === "pgn") {
      if (initialStoredPgn && !deferredPgn.trim()) {
        return "No stored PGN was found in this browser tab. Open the game and choose “Analyse this game” again.";
      }
      return pgnParsed.error;
    }
    return fenParsed.error;
  }, [
    tab,
    selectedGameId,
    detailForSelected,
    pgnParsed,
    fenParsed,
    games.length,
    initialStoredPgn,
    deferredPgn,
  ]);

  /* ------------------------------- effects -------------------------------- */

  const cancelVariationSearch = useCallback((stop = true) => {
    const token = variationTokenRef.current;
    if (token) {
      token.cancelled = true;
      if (stop && token.active) sessionRef.current?.stop();
    }
    variationTokenRef.current = null;
  }, []);

  // Load the picked game into the shared store so the navigation controls and
  // move list are the same components used everywhere else.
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
  // polled and the current search is interrupted. Trial lines are cleared by
  // the source-picker handlers (and by `startAnalysis`), so this effect only
  // touches refs and the worker — never React state synchronously.
  useEffect(() => {
    if (cancelRef.current) cancelRef.current.cancelled = true;
    sessionRef.current?.stop();
    cancelVariationSearch(true);
  }, [sourceKey, cancelVariationSearch]);

  useEffect(
    () => () => {
      cancelVariationSearch(false);
      sessionRef.current?.dispose();
      sessionRef.current = null;
    },
    [cancelVariationSearch],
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

    cancelVariationSearch(true);
    setVariation(null);
    setVariationEval(null);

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
  }, [source, running, depth, getSession, cancelVariationSearch]);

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
      const expected = source?.kind === "game" ? source.sans.length : 0;
      return {
        rows: derived.rows,
        white: derived.whiteAccuracy,
        black: derived.blackAccuracy,
        opening: opening
          ? { eco: opening.eco, name: formatOpening(opening) }
          : undefined,
        depth,
        engine: identity ? identity.name : null,
        partial:
          activeRun.status === "stopped" ||
          activeRun.status === "error" ||
          (activeRun.status === "complete" && derived.rows.length < expected),
        critical: derived.criticalPositions,
        classificationVersion: derived.classificationVersion,
      };
    }
    return null;
  }, [showStored, stored, derived, activeRun, depth, identity, source]);

  const rowByPly = useMemo(() => {
    const map = new Map<number, AnalysisRow>();
    for (const row of displayed?.rows ?? []) map.set(row.ply, row);
    return map;
  }, [displayed]);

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

  /* ------------------------------- variation ------------------------------ */

  const gameSans = useMemo(
    () => (source?.kind === "game" ? source.sans : []),
    [source],
  );
  const canExplore = Boolean(source) && !running && Boolean(manifest);
  const exploreDisabledReason = running
    ? "The full-game analysis is running — custom moves unlock when it finishes."
    : !manifest
      ? "The engine files are not installed, so variations cannot be evaluated yet."
      : !source
        ? "Load a game or position first."
        : null;

  const variationBaseFen = variation
    ? positions[variation.basePly]?.fen ?? storeFen
    : null;
  const variationCurrentFen =
    variation && variationBaseFen
      ? variationFen(variationBaseFen, variation.moves, variation.viewIndex)
      : null;
  const boardFen = variationCurrentFen ?? positions[viewPly]?.fen ?? storeFen;

  const gameLastMove = useMemo(
    () => deriveMove(positions, gameSans, viewPly),
    [positions, gameSans, viewPly],
  );
  const variationLastMove = useMemo(() => {
    if (!variation) return null;
    if (variation.viewIndex > 0) {
      const move = variation.moves[variation.viewIndex - 1];
      return move ? { from: move.from, to: move.to } : null;
    }
    return deriveMove(positions, gameSans, variation.basePly);
  }, [variation, positions, gameSans]);
  const boardLastMove = variation ? variationLastMove : gameLastMove;

  const clearVariation = useCallback(() => {
    cancelVariationSearch(true);
    setVariation(null);
    setVariationEval(null);
  }, [cancelVariationSearch]);

  const selectGamePly = useCallback(
    (ply: number) => {
      clearVariation();
      goTo(ply);
    },
    [clearVariation, goTo],
  );

  const handlePositionMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece): Move | null => {
      if (!source || running || !manifest) return null;
      const currentFen = variation ? variationCurrentFen : positions[viewPly]?.fen ?? null;
      if (!currentFen) return null;

      const chess = new Chess(currentFen);
      let move: Move | null = null;
      try {
        move = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
      } catch {
        return null;
      }
      if (!move) return null;

      const variationMove: VariationMove = {
        san: move.san,
        from: move.from,
        to: move.to,
        ...(move.promotion ? { promotion: move.promotion as PromotionPiece } : {}),
        fen: chess.fen(),
      };
      setVariation((prev) =>
        appendVariationMove(prev, variation ? variation.basePly : viewPly, variationMove),
      );
      return move;
    },
    [source, running, manifest, variation, variationCurrentFen, positions, viewPly],
  );

  const stepVariation = useCallback((delta: number) => {
    setVariation((prev) => {
      if (!prev) return prev;
      const viewIndex = Math.max(0, Math.min(prev.moves.length, prev.viewIndex + delta));
      return viewIndex === prev.viewIndex ? prev : { ...prev, viewIndex };
    });
  }, []);

  const goToVariation = useCallback((index: number) => {
    setVariation((prev) => {
      if (!prev) return prev;
      const viewIndex = Math.max(0, Math.min(prev.moves.length, index));
      return viewIndex === prev.viewIndex ? prev : { ...prev, viewIndex };
    });
  }, []);

  // Evaluate the currently viewed variation position with the same Stockfish
  // session, but only when a full-game run is not using it. Variation depth is
  // capped so exploration stays snappy.
  useEffect(() => {
    cancelVariationSearch(true);
    if (!variation || !variationCurrentFen || !canExplore) {
      return;
    }

    const fen = variationCurrentFen;
    const searchDepth = Math.max(1, Math.min(depth, VARIATION_DEPTH_CAP));
    const token = { cancelled: false, active: false };
    variationTokenRef.current = token;

    void (async () => {
      try {
        const session = await getSession();
        if (token.cancelled) return;
        token.active = true;
        const result = await session.analyze(fen, { depth: searchDepth, multiPv: 1 });
        token.active = false;
        if (token.cancelled) return;

        const turn = new Chess(fen).turn();
        const score = result.info.score
          ? scoreToWhite(result.info.score, turn)
          : { cp: 0 };
        setVariationEval({
          fen,
          status: "done",
          depth: result.info.depth ?? searchDepth,
          cp: score.cp,
          ...(score.mate !== undefined ? { mate: score.mate } : {}),
          bestSan: result.bestmove ? uciToSan(fen, result.bestmove) ?? null : null,
          pv: pvToSan(fen, result.info.pv ?? []).slice(0, 10),
        });
      } catch (cause) {
        token.active = false;
        if (token.cancelled) return;
        setVariationEval({
          fen,
          status: "error",
          error: cause instanceof Error ? cause.message : String(cause),
        });
      } finally {
        if (variationTokenRef.current === token) variationTokenRef.current = null;
      }
    })();

    return () => {
      cancelVariationSearch(true);
    };
  }, [variation, variationCurrentFen, canExplore, depth, getSession, cancelVariationSearch]);

  // The panel shows "searching" whenever no finished result exists for the
  // exact variation FEN on the board; results only ever arrive asynchronously
  // from the worker, never fabricated in an effect.
  const variationEvalForBoard = useMemo<VariationEvalState | null>(() => {
    if (!variation || !variationCurrentFen || !canExplore) return null;
    if (
      variationEval &&
      variationEval.fen === variationCurrentFen &&
      variationEval.status !== "searching"
    ) {
      return variationEval;
    }
    return { fen: variationCurrentFen, status: "searching" };
  }, [variation, variationCurrentFen, canExplore, variationEval]);

  const playVariationBest = useCallback(() => {
    if (
      !variation ||
      !variationCurrentFen ||
      !variationEvalForBoard ||
      variationEvalForBoard.fen !== variationCurrentFen ||
      variationEvalForBoard.status !== "done" ||
      !variationEvalForBoard.bestSan
    ) {
      return;
    }
    const nextMove = playVariationSan(variationCurrentFen, variationEvalForBoard.bestSan);
    if (!nextMove) {
      toast.error("The engine's move could not be played here.");
      return;
    }
    setVariation((prev) =>
      appendVariationMove(prev, prev?.basePly ?? variation.basePly, nextMove),
    );
  }, [variation, variationCurrentFen, variationEvalForBoard]);

  const coachRow =
    variation || viewPly <= 0 ? null : rowByPly.get(viewPly - 1) ?? null;
  const canPlayCoachBest = Boolean(
    coachRow &&
      !variation &&
      source &&
      !running &&
      manifest &&
      coachRow.bestMove !== coachRow.playedMove,
  );

  const playCoachBest = useCallback(() => {
    if (!coachRow || variation || running || !source || !manifest) return;
    const branchPly = viewPly - 1;
    if (branchPly < 0) return;
    const fen = positions[branchPly]?.fen;
    if (!fen) return;
    const branchMove = playVariationSan(fen, coachRow.bestMove);
    if (!branchMove) {
      toast.error("That engine move could not be replayed from this position.");
      return;
    }
    cancelVariationSearch(true);
    setVariationEval(null);
    goTo(branchPly);
    setVariation({ basePly: branchPly, moves: [branchMove], viewIndex: 1 });
  }, [coachRow, variation, running, source, manifest, viewPly, positions, cancelVariationSearch, goTo]);

  /* ------------------------------- auto start ------------------------------ */

  useEffect(() => {
    if (!autoStart || autoStartedRef.current) return;
    if (!manifest || !source || sourceError) return;
    if (source.kind === "game" && source.sans.length === 0) return;
    // Defer to a task: the run's first state updates then happen outside the
    // effect body, and StrictMode's setup→cleanup→setup still leaves one run.
    const timer = window.setTimeout(() => {
      if (autoStartedRef.current) return;
      autoStartedRef.current = true;
      void startAnalysis();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoStart, manifest, source, sourceError, startAnalysis]);

  /* ------------------------------- keyboard -------------------------------- */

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

      if (event.key === "Escape" && variation) {
        event.preventDefault();
        clearVariation();
        return;
      }

      if (variation) {
        switch (event.key) {
          case "ArrowLeft":
            event.preventDefault();
            stepVariation(-1);
            break;
          case "ArrowRight":
            event.preventDefault();
            stepVariation(1);
            break;
          case "Home":
            event.preventDefault();
            goToVariation(0);
            break;
          case "End":
            event.preventDefault();
            goToVariation(variation.moves.length);
            break;
          default:
            break;
        }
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
  }, [step, goTo, variation, clearVariation, stepVariation, goToVariation]);

  /* -------------------------------- board --------------------------------- */

  const boardArrow = useMemo(() => {
    // Sage accent (#82b879 = --primary) so the arrow matches the design
    // tokens used everywhere else on the board.
    const color = "#82b879";

    if (variation) {
      if (
        !variationCurrentFen ||
        !variationEvalForBoard ||
        variationEvalForBoard.fen !== variationCurrentFen ||
        variationEvalForBoard.status !== "done"
      ) {
        return [];
      }
      return arrowFromSan(variationCurrentFen, variationEvalForBoard.bestSan, color);
    }

    const point = activeRun?.evals[viewPly];
    if (point?.bestMove && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(point.bestMove)) {
      return [
        {
          startSquare: point.bestMove.slice(0, 2) as Square,
          endSquare: point.bestMove.slice(2, 4) as Square,
          color,
        },
      ];
    }

    // A stored analysis keeps the engine's choice in SAN; resolve it against
    // the position it belongs to so the arrow is as real as the stored move.
    const row = rowByPly.get(viewPly);
    const position = positions[viewPly];
    if (!row || !position) return [];
    return arrowFromSan(position.fen, row.bestMove, color);
  }, [variation, variationCurrentFen, variationEvalForBoard, activeRun, viewPly, rowByPly, positions]);

  const bar = useMemo(() => {
    if (variation) {
      if (variationEvalForBoard && variationEvalForBoard.fen === variationCurrentFen) {
        if (
          variationEvalForBoard.status === "done" ||
          (variationEvalForBoard.status === "searching" && variationEvalForBoard.cp !== undefined)
        ) {
          return {
            cp: variationEvalForBoard.cp,
            mate: variationEvalForBoard.mate,
            live: variationEvalForBoard.status === "searching",
          };
        }
      }
      return {
        cp: undefined,
        mate: undefined,
        live: variationEvalForBoard?.status === "searching",
      };
    }

    if (running && activeRun?.live?.live) {
      const live = activeRun.live.live;
      return { cp: live.cp, mate: live.mate, live: true };
    }
    const point = activeRun?.evals[viewPly];
    if (point) return { cp: point.cp, mate: point.mate, live: false };

    // A stored analysis holds the same evaluations, one row per move: the
    // bar keeps working after a reload without re-running the engine.
    const nextRow = rowByPly.get(viewPly);
    if (nextRow) {
      return { cp: nextRow.evalBefore, mate: nextRow.evalBeforeMate, live: false };
    }
    const rows = displayed?.rows;
    if (rows && rows.length > 0) {
      const last = rows[rows.length - 1];
      return { cp: last.evalAfter, mate: last.evalAfterMate, live: false };
    }

    return { cp: undefined, mate: undefined, live: false };
  }, [variation, variationEvalForBoard, variationCurrentFen, running, activeRun, viewPly, displayed, rowByPly]);

  const squareBadges = useMemo<Partial<Record<string, BoardBadge>>>(() => {
    if (variation || viewPly <= 0 || !gameLastMove) return {};
    const row = rowByPly.get(viewPly - 1);
    if (!row) return {};
    const meta = CLASSIFICATION_META[row.classification];
    return {
      [gameLastMove.to]: {
        symbol: meta.symbol || meta.label,
        label: meta.label,
        hint: `${row.playedMove} — ${meta.label}. ${meta.hint}`,
        className: meta.boardClassName,
      },
    };
  }, [variation, viewPly, gameLastMove, rowByPly]);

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
   * its alternatives (MultiPV) and the principal variation. Live runs and
   * variations come from the raw search; a stored analysis comes from its
   * rows — the same numbers either way, never invented.
   */
  const readout = useMemo(() => {
    if (variation) {
      if (
        !variationCurrentFen ||
        !variationEvalForBoard ||
        variationEvalForBoard.fen !== variationCurrentFen ||
        variationEvalForBoard.status !== "done"
      ) {
        return null;
      }
      return {
        cp: variationEvalForBoard.cp ?? 0,
        mate: variationEvalForBoard.mate,
        depth: variationEvalForBoard.depth ?? 0,
        bestSan: variationEvalForBoard.bestSan ?? null,
        marginCp: undefined as number | undefined,
        alternatives: [] as Array<{ san: string; evalText: string | null }>,
        pv: variationEvalForBoard.pv ?? [],
      };
    }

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

    const row = rowByPly.get(viewPly);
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
    const last = rowByPly.get(viewPly - 1);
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
  }, [variation, variationCurrentFen, variationEvalForBoard, positions, viewPly, activeRun, rowByPly]);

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
  const selectedOutsideList =
    selectedGameId !== null && !games.some((game) => game.id === selectedGameId);

  const whiteName = source?.kind === "game" ? source.white : undefined;
  const blackName = source?.kind === "game" ? source.black : undefined;
  const gameResult = source?.kind === "game" ? source.result : undefined;

  return (
    <PageContainer size="wide" className="page-enter pt-4 pb-3 lg:pt-4 lg:pb-3">
      <PageHeader
        className="mb-3"
        title="Game analysis"
        description="Real Stockfish grades, coaching explanations and custom variations."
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
                  variation
                    ? "variation"
                    : running
                      ? "live"
                      : viewPly === 0
                        ? "start"
                        : `ply ${viewPly}`
                }
              />
              <div className="min-w-0 flex-1">
                <ChessboardPanel
                  allowMove={canExplore}
                  allowArrows={false}
                  arrows={boardArrow}
                  fenOverride={boardFen}
                  lastMoveOverride={boardLastMove}
                  onPositionMove={handlePositionMove}
                  squareBadges={squareBadges}
                />
              </div>
            </div>

            <GameControls onNavigate={clearVariation} />
          </div>

          {/* ----------------------------- report ------------------------------ */}
          {/* Kept in the main column directly under the board so the review is
              immediately readable instead of being buried below the analysis
              rail on smaller screens. */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                Game review
              </CardTitle>
              <CardDescription>
                Accuracy, every move grade and the game&apos;s turning points.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {displayed ? (
                <AnalysisReport
                  rows={displayed.rows}
                  whiteAccuracy={displayed.white}
                  blackAccuracy={displayed.black}
                  judgedSides={judgedSides}
                  whiteName={whiteName}
                  blackName={blackName}
                  result={gameResult}
                  opening={displayed.opening}
                  engine={displayed.engine}
                  depth={displayed.depth}
                  partial={displayed.partial}
                  positionOnly={source?.kind === "position"}
                  classificationVersion={displayed.classificationVersion}
                  criticalPositions={displayed.critical}
                  sans={gameSans}
                  rowByPly={rowByPly}
                  onSelectPly={selectGamePly}
                />
              ) : (
                <p className="rounded-lg border border-dashed border-border px-3 py-4 text-xs leading-relaxed text-muted-foreground">
                  Start an analysis to see both players&apos; accuracy, the full
                  count of brilliant, best, good, inaccuracy, mistake and
                  blunder grades, and the critical moments of the game.
                </p>
              )}
            </CardContent>
          </Card>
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
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                Analyse a game
              </CardTitle>
              <CardDescription>
                Pick a library game, paste a PGN, or evaluate one position.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              <Tabs
                value={tab}
                onValueChange={(value) => {
                  clearVariation();
                  setTab(value as Tab);
                }}
              >
                <TabsList>
                  <TabsTrigger value="library">Library game</TabsTrigger>
                  <TabsTrigger value="pgn">Paste PGN</TabsTrigger>
                  <TabsTrigger value="position">Position (FEN)</TabsTrigger>
                </TabsList>
              </Tabs>

              {tab === "library" ? (
                games.length === 0 && !selectedGameId ? (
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
                    onValueChange={(value) => {
                      clearVariation();
                      setSelectedGameId(value);
                    }}
                  >
                    <SelectTrigger
                      className="h-9 w-full"
                      aria-label="Choose a game from your library"
                    >
                      <SelectValue placeholder="Choose a game" />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedOutsideList && selectedGameId ? (
                        <SelectItem value={selectedGameId}>
                          {detailForSelected?.game
                            ? `${detailForSelected.game.whitePlayer} vs ${detailForSelected.game.blackPlayer} · ${detailForSelected.game.result} · ${detailForSelected.game.totalMoves} moves`
                            : "Game from link"}
                        </SelectItem>
                      ) : null}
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
                    onChange={(event) => {
                      clearVariation();
                      setPgnDraft(event.target.value);
                    }}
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
                    onChange={(event) => {
                      clearVariation();
                      setFenText(event.target.value);
                    }}
                    placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
                    className="h-9 w-full font-mono text-xs"
                    spellCheck={false}
                  />
                </>
              ) : null}

              {sourceError ? (
                <p className="w-full text-xs text-destructive" role="alert">
                  {sourceError}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="analysis-depth" className="text-xs text-muted-foreground">
                  Depth
                </Label>
                <Select
                  value={String(depth)}
                  onValueChange={(value) => setDepth(Number(value))}
                >
                  <SelectTrigger id="analysis-depth" className="h-8 w-24">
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

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {running ? (
                    <Button type="button" variant="destructive" size="sm" onClick={stopAnalysis}>
                      <StopIcon className="size-3.5" aria-hidden="true" />
                      Stop
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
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
                    size="sm"
                    onClick={() => void saveAnalysis()}
                    disabled={!canSave || saving}
                  >
                    {saving ? (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="size-3.5" aria-hidden="true" />
                    )}
                    Save
                  </Button>
                </div>
              </div>

              {stored && hasLiveRows ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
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
            </CardContent>
          </Card>

          {/* --------------------------- engine status --------------------------- */}
          <Card className="shrink-0">
            <CardContent className="flex flex-col gap-2 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium" role="status" aria-live="polite">
                  {statusText(activeRun, totalPositions, depth)}
                </p>
                {activeRun?.identity ? (
                  <span className="font-mono text-xs text-muted-foreground">
                    {activeRun.identity.name}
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
                <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface-sunken px-2.5 py-2">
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

          {/* ------------------------------ coach ------------------------------ */}
          <AnalysisCoach
            row={coachRow}
            openingName={displayed?.opening?.name}
            emptyMessage={
              variation
                ? "You are exploring a trial variation. Discard it (or press Escape) to return to the game and its coach."
                : running
                  ? "The coach fills in as the engine grades moves."
                  : viewPly === 0
                    ? "Step forward to a played move — the coach explains the move that led to the position on the board."
                    : undefined
            }
            onPlayBest={playCoachBest}
            canPlayBest={canPlayCoachBest}
          />

          {/* --------------------------- variations ---------------------------- */}
          <VariationExplorer
            variation={variation}
            basePly={variation?.basePly ?? viewPly}
            baseFen={variationBaseFen}
            currentFen={variationCurrentFen}
            canExplore={canExplore}
            disabledReason={exploreDisabledReason}
            evalState={variationEvalForBoard}
            evalDepthCap={Math.min(depth, VARIATION_DEPTH_CAP)}
            onStep={stepVariation}
            onGoTo={goToVariation}
            onDiscard={clearVariation}
            onPlayBest={playVariationBest}
          />

          {/* ----------------------------- move list --------------------------- */}
          <AnalysisMoveTable
            className="min-h-40 max-h-[24rem] shrink-0 lg:max-h-none"
            sans={gameSans}
            rows={displayed?.rows ?? []}
            selectedPly={variation ? variation.basePly : viewPly}
            onSelect={selectGamePly}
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
