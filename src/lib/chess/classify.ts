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
export const CLASSIFICATION_VERSION = 2;

/**
 * All configurable thresholds in one object (centipawns, mover perspective
 * where the rule reads from one side's point of view).
 *
 * `loss` — how much worse than the position already was a move may be.
 * `brilliant` — the rarest grade: engine's top move, unique, objectively
 *   sound, and backed by a real sacrifice or a transformative evaluation jump.
 * `great` — engine's top move with meaningful evidence: a save, a smaller
 *   sacrifice, or a clear evaluation gain.
 */
export const CLASSIFICATION_THRESHOLDS = {
  /** Loss (mover's perspective) that still counts as … */
  loss: {
    /** … an excellent move. */
    excellent: 20,
    /** … a good move. */
    good: 50,
    /** … an inaccuracy. */
    inaccuracy: 100,
    /** … a mistake; anything worse is a blunder. */
    mistake: 250,
  },
  brilliant: {
    /** Maximum mover-perspective loss allowed (guards against search drift). */
    maxLoss: 25,
    /** Minimum gap between best and second-best line (uniqueness of the idea). */
    minMargin: 60,
    /** Minimum material given up by the move, centipawns, for the sacrifice path. */
    minSacrifice: 200,
    /** Minimum evaluation gain for the quiet (non-capture) path. */
    minGain: 150,
    /** The position must remain at least this good for the mover after the move. */
    minEvalAfter: -200,
  },
  great: {
    maxLoss: 30,
    minMargin: 40,
    /** Minimum material given up for the sacrifice path. */
    minSacrifice: 100,
    /** Minimum evaluation gain for the quiet path. */
    minGain: 100,
    /** Save path: the position was at most this bad for the mover before… */
    saveBefore: -150,
    /** …and is at least this good for the mover after the move. */
    saveAfter: -50,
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
   * How much worse the move was than the position already was, from the
   * mover's point of view. Clamped at 0: a "loss" below zero is search
   * noise between two different positions, not a gain we can bank.
   */
  centipawnLoss: number;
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

/** Classify one move from real search output. */
export function classifyMove(context: MoveContext): MoveJudgement {
  const loss = centipawnLoss(
    context.color,
    context.evalBeforeCp,
    context.evalAfterCp,
  );
  const swingCp = context.evalAfterCp - context.evalBeforeCp;

  const classification = decide(context, loss);

  return { classification, centipawnLoss: loss, swingCp };
}

/** Evidence that satisfied a brilliant/great rule — surfaced for the UI. */
type Evidence = "sacrifice" | "quiet" | "save";

function decide(context: MoveContext, loss: number): MoveClassification {
  const { loss: losses, brilliant, great } = CLASSIFICATION_THRESHOLDS;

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
    const gain = evalAfter - evalBefore;
    const sacrifice = context.sacrificeCp ?? 0;
    const isCapture = context.playedSan.includes("x");

    // Uniqueness: how much better the best line is than the runner-up,
    // from the mover's point of view. Only measurable with MultiPV data.
    const margin =
      context.secondEvalCp !== undefined
        ? evalBefore - moverEval(context.color, context.secondEvalCp)
        : undefined;

    const evidence = (requirement: {
      maxLoss: number;
      minMargin: number;
      minSacrifice: number;
      minGain: number;
    }): Evidence | null => {
      // Guards first: comparable search quality, an idea nobody else found,
      // and no measurable loss.
      if (loss > requirement.maxLoss) return null;
      if (margin === undefined || margin < requirement.minMargin) return null;
      if (sacrifice >= requirement.minSacrifice) return "sacrifice";
      if (!isCapture && gain >= requirement.minGain) return "quiet";
      return null;
    };

    // --- Brilliant (!!) ---------------------------------------------------
    // Sound sacrifice, or a quiet transformative jump — but only while the
    // resulting position stays objectively playable for the mover.
    if (evalAfter >= brilliant.minEvalAfter) {
      const found = evidence(brilliant);
      if (found) return "brilliant";
    }

    // --- Great (!) --------------------------------------------------------
    // Same engine agreement and uniqueness, lighter evidence: a smaller
    // sacrifice, a clear gain, or rescuing a clearly worse position.
    const save =
      evalBefore <= great.saveBefore && evalAfter >= great.saveAfter;
    const foundGreat = evidence(great);
    if (foundGreat) return "great";
    if (
      save &&
      loss <= great.maxLoss &&
      margin !== undefined &&
      margin >= great.minMargin
    ) {
      return "great";
    }
  }

  // The engine's first choice, played.
  if (isBest) return "best";

  if (loss <= losses.excellent) return "excellent";
  if (loss <= losses.good) return "good";
  if (loss <= losses.inaccuracy) return "inaccuracy";
  if (loss <= losses.mistake) return "mistake";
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
