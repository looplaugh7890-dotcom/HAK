/**
 * Stockfish bot opponent.
 *
 * A bot game uses two engine sessions (Web Workers) from the same installed
 * Stockfish build:
 *
 * - the **bot** session plays the opponent's moves at the selected level's
 *   `Skill Level` and search depth, so Beginner through Grandmaster are real
 *   engine levels rather than UI labels;
 * - the **coach** session is always full strength (Skill Level 20) and serves
 *   both the evaluation bar and hints, so a weak bot still gives accurate
 *   advice for learning.
 *
 * Keeping the two searches in separate workers avoids changing `Skill Level`
 * while the other search is running. All legality and score conversion goes
 * through chess.js and `scoreToWhite`; an engine answer that is not a legal
 * move is rejected instead of guessed at.
 */
import { Chess, type Square } from "chess.js";
import { resolveEngineScript, startEngine, type EngineSession } from "./stockfish";
import { scoreToWhite } from "./uci";
import type { BotLevel } from "./bot-levels";

export type BotPromotion = "q" | "r" | "b" | "n";

/** Evaluation from White's perspective, with the depth that produced it. */
export interface BotEvaluation {
  cp?: number;
  mate?: number;
  depth?: number;
}

/** A validated legal move returned by the engine. */
export interface BotMove {
  uci: string;
  from: Square;
  to: Square;
  promotion?: BotPromotion;
}

/** A hint adds the SAN of the suggested move for display. */
export interface BotHintResult extends BotMove {
  san: string;
}

/** Engine depth for the evaluation bar — quick enough to track live play. */
export const BOT_EVAL_DEPTH = 10;
/** Engine depth for hints — strong but still responsive on WASM. */
export const BOT_HINT_DEPTH = 12;
/** Full-strength skill level for the coach session. */
const COACH_SKILL = 20;
/** Search depth for low levels is clamped to at least one ply. */
const MIN_DEPTH = 1;

const UCI_MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const PROMOTIONS: readonly BotPromotion[] = ["q", "r", "b", "n"];

function sideToMove(fen: string): "w" | "b" | null {
  try {
    return new Chess(fen).turn();
  } catch {
    return null;
  }
}

function asPromotion(value: string | undefined): BotPromotion | undefined {
  return value && (PROMOTIONS as readonly string[]).includes(value)
    ? (value as BotPromotion)
    : undefined;
}

/**
 * Validate a UCI move against the position and return its concrete squares.
 * Returns `null` for malformed or illegal moves.
 */
export function parseUciMove(fen: string, uci: string): BotMove | null {
  if (!UCI_MOVE.test(uci)) return null;
  try {
    const chess = new Chess(fen);
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const promotionChar = uci.length === 5 ? uci[4] : undefined;
    const promotion = asPromotion(promotionChar);
    const move = chess.move({ from, to, promotion });
    if (!move) return null;
    // Reject a promotion suffix attached to a quiet move (chess.js ignores it).
    if (promotionChar && move.promotion !== promotionChar) return null;
    return {
      uci: `${move.from}${move.to}${move.promotion ?? ""}`,
      from: move.from,
      to: move.to,
      promotion: asPromotion(move.promotion ?? undefined),
    };
  } catch {
    return null;
  }
}

/** Convert a legal UCI move to SAN in the same position, or `null` if illegal. */
export function uciMoveToSan(fen: string, uci: string): string | null {
  if (!UCI_MOVE.test(uci)) return null;
  try {
    const chess = new Chess(fen);
    const promotionChar = uci.length === 5 ? uci[4] : undefined;
    const move = chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion: asPromotion(promotionChar),
    });
    if (!move) return null;
    if (promotionChar && move.promotion !== promotionChar) return null;
    return move.san;
  } catch {
    return null;
  }
}

/** True when `fen` is a valid position that still has the side to move. */
export function isValidPosition(fen: string): boolean {
  return sideToMove(fen) !== null;
}

/**
 * Two-session bot engine. Create with {@link BotEngine.create}; dispose when
 * the game ends or the page unmounts.
 */
export class BotEngine {
  private readonly bot: EngineSession;
  private readonly coach: EngineSession;
  private disposed = false;

  readonly level: BotLevel;

  private constructor(bot: EngineSession, coach: EngineSession, level: BotLevel) {
    this.bot = bot;
    this.coach = coach;
    this.level = level;
  }

  static async create(
    level: BotLevel,
    options: { script?: string } = {},
  ): Promise<BotEngine> {
    const script = options.script ?? (await resolveEngineScript());
    const [botResult, coachResult] = await Promise.allSettled([
      startEngine(script),
      startEngine(script),
    ]);

    if (botResult.status === "rejected" || coachResult.status === "rejected") {
      if (botResult.status === "fulfilled") botResult.value.dispose();
      if (coachResult.status === "fulfilled") coachResult.value.dispose();
      const reason =
        botResult.status === "rejected"
          ? botResult.reason
          : coachResult.status === "rejected"
            ? coachResult.reason
            : undefined;
      throw reason instanceof Error ? reason : new Error(String(reason));
    }

    const bot = botResult.value;
    const coach = coachResult.value;
    bot.option("Skill Level", level.skill);
    coach.option("Skill Level", COACH_SKILL);
    return new BotEngine(bot, coach, level);
  }

  /** Ask the bot for its move at `fen` using its configured skill and depth. */
  async bestMove(
    fen: string,
    onEval?: (evaluation: BotEvaluation) => void,
  ): Promise<BotMove | null> {
    if (this.disposed) return null;
    const turn = sideToMove(fen);
    if (!turn) return null;

    const result = await this.bot.analyze(fen, {
      depth: Math.max(MIN_DEPTH, this.level.depth),
      multiPv: 1,
      onInfo: (info) => {
        if (!onEval || !info.score) return;
        const white = scoreToWhite(info.score, turn);
        onEval({ cp: white.cp, mate: white.mate, depth: info.depth });
      },
    });

    if (this.disposed || !result.bestmove) return null;
    return parseUciMove(fen, result.bestmove);
  }

  /** Ask the full-strength coach session for the best move (hint). */
  async hint(fen: string): Promise<BotHintResult | null> {
    if (this.disposed) return null;
    const result = await this.coach.analyze(fen, {
      depth: BOT_HINT_DEPTH,
      multiPv: 1,
    });
    if (this.disposed || !result.bestmove) return null;
    const move = parseUciMove(fen, result.bestmove);
    if (!move) return null;
    return {
      ...move,
      san: uciMoveToSan(fen, move.uci) ?? result.bestmove,
    };
  }

  /**
   * Evaluate `fen` for the eval bar with the full-strength coach session.
   * Live updates arrive from engine `info` lines; the final value comes from
   * the search result. Both are White-perspective, matching `EvalBar`.
   */
  async evaluate(
    fen: string,
    onUpdate: (update: BotEvaluation & { searching: boolean }) => void,
  ): Promise<void> {
    if (this.disposed) return;
    const turn = sideToMove(fen);
    if (!turn) return;

    let latest: BotEvaluation = {};
    try {
      const result = await this.coach.analyze(fen, {
        depth: BOT_EVAL_DEPTH,
        multiPv: 1,
        onInfo: (info) => {
          if (this.disposed || !info.score) return;
          const white = scoreToWhite(info.score, turn);
          latest = { cp: white.cp, mate: white.mate, depth: info.depth };
          onUpdate({ ...latest, searching: true });
        },
      });
      if (this.disposed) return;
      if (result.info?.score) {
        const white = scoreToWhite(result.info.score, turn);
        onUpdate({
          cp: white.cp,
          mate: white.mate,
          depth: result.info.depth,
          searching: false,
        });
      } else {
        onUpdate({ ...latest, searching: false });
      }
    } catch {
      if (!this.disposed) onUpdate({ ...latest, searching: false });
    }
  }

  /** Stop the bot's own search (used when a position changes or is undone). */
  stopBot(): void {
    if (!this.disposed) this.bot.stop();
  }

  /** Stop the coach's current search (eval bar or hint). */
  stopCoach(): void {
    if (!this.disposed) this.coach.stop();
  }

  /** Stop both searches without shutting the workers down. */
  stop(): void {
    this.stopBot();
    this.stopCoach();
  }

  /** Terminate both workers; safe to call more than once. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bot.dispose();
    this.coach.dispose();
  }
}
