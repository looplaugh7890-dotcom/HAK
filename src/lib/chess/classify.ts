/**
 * Move classification and accuracy — ChessVerse's own evidence-based system.
 *
 * These labels are **ChessVerse's heuristics computed from real engine
 * evaluations** — they are not produced by Stockfish and are not a copy of
 * any other site's scheme (Chess.com's classification is proprietary; this
 * is an original, documented system inspired by chess analysis principles).
 * The thresholds and rules are written down in `docs/CLASSIFICATION.md`.
 *
 * Every input comes from an actual search: the evaluation before and after
 * the move, the engine's first choice, its second-best alternative line
 * (when MultiPV was used), and the real material change on the board. When
 * evidence is missing — no alternative line, no material data — the
 * brilliant/great checks simply do not run: a missing label means "the
 * evidence was not there", never a fabricated grade.
 *
 * Evaluation convention: all `eval*Cp` inputs are **White-perspective**
 * centipawns with mate scores mapped monotonically to ±(10000 − 10n), so
 * ordering comparisons stay correct across mates. Loss is always measured
 * from the *mover's* perspective inside this module.
 *
 * Version 3 classifies by **win-probability loss** rather than raw
 * centipawn loss (see `winProbability`). Raw centipawn loss over-punishes
 * positions that are already decided: dropping from +9 to +3 is a large
 * centipawn drop but only a small change in winning chances, while a 150cp
 * slip from +0.2 to −1.3 is a much bigger one. Centipawn loss is still
 * returned for display and the accuracy estimate.
 *
 * Algorithm version is exported as `CLASSIFICATION_VERSION` and stored with
 * every analysis so a record can be re-analysed when the rules change.
 */

/** Labels the classifier can emit. Kept in sync with the `GameAnalysis` schema. */
export const MOVE_CLASSIFICATIONS = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "forced",
  "inaccuracy",
  "mistake",
  "blunder",
] as const;

export type MoveClassification = (typeof MOVE_CLASSIFICATIONS)[number];

/**
 * Version of this classification algorithm. Bump it whenever a threshold or
 * rule changes; stored with each analysis so old records stay interpretable
 * and can be re-analysed deliberately rather than silently re-graded.
 */
export const CLASSIFICATION_VERSION = 3;

/**
 * Logistic slope mapping centipawns to winning probability.
 *
 * `win% = 100 / (1 + exp(-k · cp))`
 *
 * With `k = 0.00368208`, +100cp is ≈ 59.1%, +300cp ≈ 75.1%, +500cp ≈ 86.3%
 * and −100cp ≈ 40.9%. The curve saturates at both ends, so a 200cp drop while
 * already +9 is far less serious than a 200cp drop around equality — which is
 * how a player actually experiences the position.
 */
export const WIN_PROBABILITY_K = 0.00368208;

/**
 * Win probability (0–100) for the side to move at a mover-perspective
 * centipawn evaluation. Mate scores mapped near ±10000 saturate cleanly.
 */
export function winProbability(cp: number): number {
  const x = Math.max(-60, Math.min(60, WIN_PROBABILITY_K * cp));
  return 100 / (1 + Math.exp(-x));
}

/**
 * All configurable thresholds in one object. Classification thresholds are in
 * **win-probability percentage points** from the mover's perspective; the
 * sacrifice / evaluation guards remain in centipawns because they describe
 * concrete material or a bound on the resulting position.
 *
 * `winLoss` — how many percentage points of winning chances a move may give
 *   away and still receive each grade.
 * `brilliant` — the rarest grade: engine's top move, unique, sound, and
 *   backed by a real measurable material sacrifice.
 * `great` — engine's top move with meaningful evidence: a smaller sacrifice
 *   or a genuine turnaround from a worse position, still uniquely best.
 */
export const CLASSIFICATION_THRESHOLDS = {
  /** Win-probability loss (mover's perspective, percentage points). */
  winLoss: {
    /** … an excellent move. */
    excellent: 2,
    /** … a good move. */
    good: 5,
    /** … an inaccuracy. */
    inaccuracy: 10,
    /** … a mistake; anything worse is a blunder. */
    mistake: 20,
  },
  brilliant: {
    /** Maximum win-probability loss allowed (guards against search drift). */
    maxWinLoss: 2,
    /** Minimum gap between best and second-best line (uniqueness of the idea). */
    minMargin: 150,
    /** Minimum material given up by the move, centipawns. */
    minSacrifice: 200,
    /** The position must remain at least this good for the mover after the move. */
    minEvalAfter: -200,
  },
  great: {
    maxWinLoss: 2.5,
    minMargin: 100,
    /** Minimum material given up for the sacrifice path. */
    minSacrifice: 100,
    /** Save path: the mover's winning chances before the move are at most this… */
    saveBeforeWin: 40,
    /** …and after the move are at least this. */
    saveAfterWin: 45,
  },
} as const;

/** A swing of at least this many centipawns (White's perspective) is critical. */
export const CRITICAL_SWING_CP = 150;

/** Divisor of the accuracy curve — see `docs/CLASSIFICATION.md`. */
const ACCURACY_SIGMA_CP = 60;

export interface MoveContext {
  /** 0-based ply index within the game. */
  ply: number;
  color: "w" | "b";
  /** The move that was actually played, in SAN. */
  playedSan: string;
  /** The engine's first choice in the position *before* the move, in SAN. */
  bestSan: string | null;
  /** How many legal moves the player had — 1 means the move was forced. */
  legalMoveCount: number;
  /** Evaluation before the move, centipawns from White's perspective. */
  evalBeforeCp: number;
  /** Evaluation after the move, centipawns from White's perspective. */
  evalAfterCp: number;
  /**
   * White-perspective evaluation of the engine's **second-best** line in the
   * position before the move, when MultiPV data was collected. Absent means
   * uniqueness could not be measured, so brilliant/great are skipped.
   */
  secondEvalCp?: number;
  /**
   * Material the mover gave up across the move and the opponent's actual
   * reply, centipawns (0 when none). Computed from the real board positions
   * by `deriveAnalysis` — never estimated.
   */
  sacrificeCp?: number;
  /** Plies covered by the identified opening (0 when no opening matched). */
  bookPlyLimit: number;
}

export interface MoveJudgement {
  classification: MoveClassification;
  /**
   * Raw centipawn loss from the mover's point of view (clamped at 0). Kept
   * for display and the accuracy estimate; classification decisions use
   * `winPercentLoss` instead.
   */
  centipawnLoss: number;
  /**
   * How many percentage points of winning chances the move gave away, from
   * the mover's point of view (clamped at 0). This is what the v3 label
   * thresholds read.
   */
  winPercentLoss: number;
  /** Change in the White-perspective evaluation caused by the move. */
  swingCp: number;
}

/**
 * Convert a White-perspective evaluation to the mover's perspective.
 * White reads `cp` unchanged; Black reads its negation.
 */
export function moverEval(color: "w" | "b", evalWhiteCp: number): number {
  return color === "w" ? evalWhiteCp : -evalWhiteCp;
}

/**
 * Loss of the player who just moved, in centipawns.
 *
 * Evaluations are White-perspective, so White loses `before − after` and
 * Black loses `after − before`.
 */
export function centipawnLoss(
  color: "w" | "b",
  evalBeforeCp: number,
  evalAfterCp: number,
): number {
  const raw =
    color === "w" ? evalBeforeCp - evalAfterCp : evalAfterCp - evalBeforeCp;
  return raw > 0 ? raw : 0;
}

/**
 * Loss of the player who just moved, in win-probability percentage points.
 * Clamped at 0 for the same reason as `centipawnLoss`: two different searches
 * can disagree by a little noise, and noise never counts as a gain.
 */
export function winProbabilityLoss(
  color: "w" | "b",
  evalBeforeCp: number,
  evalAfterCp: number,
): number {
  const before = winProbability(moverEval(color, evalBeforeCp));
  const after = winProbability(moverEval(color, evalAfterCp));
  const diff = before - after;
  return diff > 0 ? diff : 0;
}

/** Classify one move from real search output. */
export function classifyMove(context: MoveContext): MoveJudgement {
  const loss = centipawnLoss(
    context.color,
    context.evalBeforeCp,
    context.evalAfterCp,
  );
  const winLoss = winProbabilityLoss(
    context.color,
    context.evalBeforeCp,
    context.evalAfterCp,
  );
  const swingCp = context.evalAfterCp - context.evalBeforeCp;

  const classification = decide(context, winLoss);

  return {
    classification,
    centipawnLoss: loss,
    winPercentLoss: winLoss,
    swingCp,
  };
}

/** Evidence that satisfied a brilliant/great rule. */
type Evidence = "sacrifice" | "save";

function decide(context: MoveContext, winLoss: number): MoveClassification {
  const { winLoss: losses, brilliant, great } = CLASSIFICATION_THRESHOLDS;

  // A player with only one legal move cannot be blamed for it — and can
  // never be praised for brilliance either: there was no choice to find.
  if (context.legalMoveCount <= 1) return "forced";

  // Inside the identified opening, moves follow the curated book.
  if (context.ply < context.bookPlyLimit) return "book";

  const isBest =
    context.bestSan !== null && context.playedSan === context.bestSan;

  // Brilliant and Great both require engine agreement: the move played must
  // be the engine's first choice in the position before it.
  if (isBest) {
    const evalBefore = moverEval(context.color, context.evalBeforeCp);
    const evalAfter = moverEval(context.color, context.evalAfterCp);
    const winBefore = winProbability(evalBefore);
    const winAfter = winProbability(evalAfter);
    const sacrifice = context.sacrificeCp ?? 0;

    // Uniqueness: how much better the best line is than the runner-up,
    // from the mover's point of view. Only measurable with MultiPV data.
    const margin =
      context.secondEvalCp !== undefined
        ? Math.max(
            0,
            evalBefore - moverEval(context.color, context.secondEvalCp),
          )
        : undefined;

    const uniqueAtLeast = (minimum: number) =>
      margin !== undefined && margin >= minimum;

    // --- Brilliant (!!) ---------------------------------------------------
    // Only a real, measurable sacrifice that the engine uniquely endorses
    // and that leaves the mover objectively sound. Quiet-position evaluation
    // "gains" are search noise between two different positions, so they are
    // deliberately not a path to brilliant (v2's quiet-gain rule produced
    // false brilliants on ordinary moves).
    if (
      winLoss <= brilliant.maxWinLoss &&
      uniqueAtLeast(brilliant.minMargin) &&
      sacrifice >= brilliant.minSacrifice &&
      evalAfter >= brilliant.minEvalAfter
    ) {
      return "brilliant";
    }

    // --- Great (!) --------------------------------------------------------
    // Same engine agreement and stronger uniqueness than v2, lighter
    // evidence: a smaller sacrifice, or rescuing a clearly worse position
    // into at least an equal fight. No evaluation-gain heuristic is used.
    const save =
      winBefore <= great.saveBeforeWin && winAfter >= great.saveAfterWin;
    const evidence: Evidence | null =
      sacrifice >= great.minSacrifice ? "sacrifice" : save ? "save" : null;

    if (
      winLoss <= great.maxWinLoss &&
      uniqueAtLeast(great.minMargin) &&
      evidence !== null
    ) {
      return "great";
    }
  }

  // The engine's first choice, played.
  if (isBest) return "best";

  if (winLoss <= losses.excellent) return "excellent";
  if (winLoss <= losses.good) return "good";
  if (winLoss <= losses.inaccuracy) return "inaccuracy";
  if (winLoss <= losses.mistake) return "mistake";
  return "blunder";
}

/**
 * Accuracy estimate for one side: 100 × exp(−½(loss/σ)²), averaged over the
 * side's moves. Documented in `docs/CLASSIFICATION.md` as an estimate, not a
 * published metric — a single 0cp move scores 100, a 60cp move ≈ 61, a
 * 150cp move ≈ 3.
 */
export function accuracyFromLosses(losses: number[]): number {
  if (losses.length === 0) return 0;
  const total = losses.reduce((sum, loss) => {
    const z = loss / ACCURACY_SIGMA_CP;
    return sum + 100 * Math.exp(-0.5 * z * z);
  }, 0);
  return Math.round((total / losses.length) * 10) / 10;
}

/** True when the move changed the evaluation enough to be worth flagging. */
export function isCriticalSwing(swingCp: number): boolean {
  return Math.abs(swingCp) >= CRITICAL_SWING_CP;
}
