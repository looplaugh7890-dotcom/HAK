import {
  CHECKERS_BOARD_CELLS,
  CHECKERS_BOARD_SIZE,
  CHECKERS_COLORS,
  CHECKERS_COLOR_LABELS,
  CHECKERS_QUIET_LIMIT,
  CHECKERS_REPETITION_LIMIT,
  type CheckersBoard,
  type CheckersChain,
  type CheckersColor,
  type CheckersDrawReason,
  type CheckersHistoryEntry,
  type CheckersLastMove,
  type CheckersMove,
  type CheckersPiece,
  type CheckersState,
  type CheckersWinReason,
  type CreateCheckersOptions,
} from "./types";

/**
 * Pure, immutable English draughts engine.
 *
 * Rules implemented exactly as the table enforces them:
 *  - Red sits at the bottom (rows 5–7) and moves up; Black sits at the top
 *    (rows 0–2) and moves down. Red moves first. Only dark squares are used.
 *  - Men move one square forward diagonally and capture one square diagonally
 *    in any of the four directions. Kings move and capture one square in any
 *    diagonal direction (English draughts kings are not flying kings).
 *  - Captures are mandatory. If a capture is available, quiet moves are not
 *    legal. After a capture, if the same piece can jump again the chain must
 *    continue; the turn only passes when no further jump is available.
 *  - Reaching the far row crowns a man immediately and ends the turn, even if
 *    the new king could jump again from its landing square.
 *  - A player with no pieces or no legal move loses. The game is drawn when
 *    the same position occurs three times or after 40 moves by each player
 *    (80 half-moves) without a capture or a man moving.
 */

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const FORWARD_ROW: Record<CheckersColor, -1 | 1> = { red: -1, black: 1 };
const KING_ROW: Record<CheckersColor, number> = { red: 0, black: 7 };

/* -------------------------------------------------------------------------
 * Coordinates & board helpers
 * ------------------------------------------------------------------------- */

export function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < CHECKERS_BOARD_SIZE && col >= 0 && col < CHECKERS_BOARD_SIZE;
}

export function squareToRowCol(square: number): { row: number; col: number } {
  return {
    row: Math.floor(square / CHECKERS_BOARD_SIZE),
    col: square % CHECKERS_BOARD_SIZE,
  };
}

export function rowColToSquare(row: number, col: number): number {
  return row * CHECKERS_BOARD_SIZE + col;
}

/** Playable dark squares: (row + col) is odd (bottom-left and top-right dark). */
export function isPlayableSquare(square: number): boolean {
  if (!Number.isInteger(square) || square < 0 || square >= CHECKERS_BOARD_CELLS) {
    return false;
  }
  const { row, col } = squareToRowCol(square);
  return (row + col) % 2 === 1;
}

/** Human coordinate, chess-style: row 0 is rank 8, col 0 is file a. */
export function squareName(square: number): string {
  if (!Number.isInteger(square) || square < 0 || square >= CHECKERS_BOARD_CELLS) {
    return "??";
  }
  const { row, col } = squareToRowCol(square);
  return `${"abcdefgh"[col]}${CHECKERS_BOARD_SIZE - row}`;
}

export function oppositeColor(color: CheckersColor): CheckersColor {
  return color === "red" ? "black" : "red";
}

export function createEmptyBoard(): CheckersBoard {
  return Array<CheckersPiece | null>(CHECKERS_BOARD_CELLS).fill(null);
}

export function createInitialBoard(): CheckersBoard {
  const board = createEmptyBoard();
  for (let row = 0; row < CHECKERS_BOARD_SIZE; row += 1) {
    for (let col = 0; col < CHECKERS_BOARD_SIZE; col += 1) {
      if ((row + col) % 2 !== 1) continue;
      const square = rowColToSquare(row, col);
      if (row <= 2) board[square] = { color: "black", king: false };
      else if (row >= 5) board[square] = { color: "red", king: false };
    }
  }
  return board;
}

function cloneBoard(board: CheckersBoard): CheckersBoard {
  return board.map((piece) => (piece ? { ...piece } : null));
}

/**
 * Board notation helper for tests and puzzles: eight rows from top to bottom,
 * using `r`/`R` (red man/king), `b`/`B` (black man/king) and `.` for empty.
 */
export function parseBoard(rows: readonly string[]): CheckersBoard {
  if (rows.length !== CHECKERS_BOARD_SIZE) {
    throw new Error(`A checkers board needs ${CHECKERS_BOARD_SIZE} rows.`);
  }
  const board = createEmptyBoard();
  for (let row = 0; row < CHECKERS_BOARD_SIZE; row += 1) {
    const line = rows[row].replace(/\s+/g, "");
    if (line.length !== CHECKERS_BOARD_SIZE) {
      throw new Error(`Row ${row + 1} must have ${CHECKERS_BOARD_SIZE} cells.`);
    }
    for (let col = 0; col < CHECKERS_BOARD_SIZE; col += 1) {
      const char = line[col];
      const square = rowColToSquare(row, col);
      const playable = (row + col) % 2 === 1;
      if (char === "." || char === "_" || char === "-") continue;
      if (!playable) {
        throw new Error(`Piece on light square at ${squareName(square)}.`);
      }
      if (char === "r") board[square] = { color: "red", king: false };
      else if (char === "R") board[square] = { color: "red", king: true };
      else if (char === "b") board[square] = { color: "black", king: false };
      else if (char === "B") board[square] = { color: "black", king: true };
      else throw new Error(`Unknown checkers cell "${char}".`);
    }
  }
  return board;
}

export function serializeBoard(board: CheckersBoard): string {
  let out = "";
  for (let square = 0; square < CHECKERS_BOARD_CELLS; square += 1) {
    const piece = board[square];
    if (!piece) out += ".";
    else if (piece.color === "red") out += piece.king ? "R" : "r";
    else out += piece.king ? "B" : "b";
  }
  return out;
}

function positionKey(
  board: CheckersBoard,
  turn: CheckersColor,
  chain: CheckersChain | null,
): string {
  return `${serializeBoard(board)}|${turn}|${chain ? chain.square : "-"}`;
}

/** Repetition key for the current position (handy in tests/debugging). */
export function getPositionKey(state: CheckersState): string {
  return positionKey(state.board, state.turn, state.chain);
}

/* -------------------------------------------------------------------------
 * Game creation
 * ------------------------------------------------------------------------- */

export function createCheckersGame(options: CreateCheckersOptions = {}): CheckersState {
  let board: CheckersBoard;
  if (options.board) {
    if (options.board.length !== CHECKERS_BOARD_CELLS) {
      throw new Error("A checkers board must have 64 cells.");
    }
    board = cloneBoard(options.board);
    for (const piece of board) {
      if (
        piece &&
        (piece.color !== "red" && piece.color !== "black")
      ) {
        throw new Error("Unknown checkers piece colour.");
      }
    }
  } else {
    board = createInitialBoard();
  }
  const turn = options.turn ?? "red";
  const quietPlies = Math.max(0, Math.floor(options.quietPlies ?? 0));
  const key = positionKey(board, turn, null);
  return {
    board,
    turn,
    chain: null,
    winner: null,
    winReason: null,
    drawReason: null,
    lastMove: null,
    history: [],
    quietPlies,
    positionCounts: { [key]: 1 },
    moves: 0,
    captures: { red: 0, black: 0 },
  };
}

/* -------------------------------------------------------------------------
 * Move generation
 * ------------------------------------------------------------------------- */

function pieceCaptures(
  board: CheckersBoard,
  square: number,
  color: CheckersColor,
): CheckersMove[] {
  const piece = board[square];
  if (!piece || piece.color !== color) return [];
  const { row, col } = squareToRowCol(square);
  const moves: CheckersMove[] = [];
  for (const [dr, dc] of DIRECTIONS) {
    const midRow = row + dr;
    const midCol = col + dc;
    const landRow = row + dr * 2;
    const landCol = col + dc * 2;
    if (!inBounds(midRow, midCol) || !inBounds(landRow, landCol)) continue;
    const midSquare = rowColToSquare(midRow, midCol);
    const landingSquare = rowColToSquare(landRow, landCol);
    const victim = board[midSquare];
    if (!victim || victim.color === color) continue;
    if (board[landingSquare] !== null) continue;
    moves.push({
      from: square,
      to: landingSquare,
      color,
      captures: [midSquare],
      isCapture: true,
      isPromotion: !piece.king && landRow === KING_ROW[color],
    });
  }
  return moves;
}

function pieceQuietMoves(
  board: CheckersBoard,
  square: number,
  color: CheckersColor,
): CheckersMove[] {
  const piece = board[square];
  if (!piece || piece.color !== color) return [];
  const { row, col } = squareToRowCol(square);
  const moves: CheckersMove[] = [];
  for (const [dr, dc] of DIRECTIONS) {
    if (!piece.king && dr !== FORWARD_ROW[color]) continue;
    const nextRow = row + dr;
    const nextCol = col + dc;
    if (!inBounds(nextRow, nextCol)) continue;
    const toSquare = rowColToSquare(nextRow, nextCol);
    if (board[toSquare] !== null) continue;
    moves.push({
      from: square,
      to: toSquare,
      color,
      captures: [],
      isCapture: false,
      isPromotion: !piece.king && nextRow === KING_ROW[color],
    });
  }
  return moves;
}

/** All captures and quiet moves for a colour, without the mandatory filter. */
function allMovesForColor(board: CheckersBoard, color: CheckersColor): CheckersMove[] {
  const captures: CheckersMove[] = [];
  const quiet: CheckersMove[] = [];
  for (let square = 0; square < CHECKERS_BOARD_CELLS; square += 1) {
    const piece = board[square];
    if (!piece || piece.color !== color) continue;
    captures.push(...pieceCaptures(board, square, color));
    quiet.push(...pieceQuietMoves(board, square, color));
  }
  return captures.length > 0 ? captures : quiet;
}

/**
 * Legal moves for the side to move. Empty once the game is over. While a
 * capture chain is open only jumps by the chained piece are returned.
 */
export function getLegalMoves(state: CheckersState): CheckersMove[] {
  if (state.winner !== null || state.drawReason !== null) return [];
  if (state.chain) {
    return pieceCaptures(state.board, state.chain.square, state.chain.color);
  }
  return allMovesForColor(state.board, state.turn);
}

/* -------------------------------------------------------------------------
 * Applying moves
 * ------------------------------------------------------------------------- */

function hasAnyMove(board: CheckersBoard, color: CheckersColor): boolean {
  return allMovesForColor(board, color).length > 0;
}

function isGameOver(state: CheckersState): boolean {
  return state.winner !== null || state.drawReason !== null;
}

/**
 * Apply a legal move. Throws when the turn is over, the square does not hold
 * the side to move's piece, or the move is not among `getLegalMoves`.
 */
export function applyMove(state: CheckersState, from: number, to: number): CheckersState {
  if (isGameOver(state)) {
    throw new Error("The game is already over.");
  }
  const legal = getLegalMoves(state);
  const move = legal.find((candidate) => candidate.from === from && candidate.to === to);
  if (!move) {
    throw new Error("That move is not legal.");
  }

  const board = cloneBoard(state.board);
  const piece = board[from];
  if (!piece) {
    throw new Error("There is no piece on that square.");
  }

  for (const captured of move.captures) {
    board[captured] = null;
  }
  board[from] = null;
  const movedPiece: CheckersPiece = move.isPromotion
    ? { color: piece.color, king: true }
    : piece;
  board[to] = movedPiece;

  const color = move.color;
  const previousChain = state.chain;
  const baseFrom = previousChain ? previousChain.from : from;
  const path = previousChain ? [...previousChain.path, to] : [to];
  const capturedSquares = previousChain
    ? [...previousChain.captures, ...move.captures]
    : [...move.captures];
  const kinged = (previousChain ? previousChain.kinged : false) || move.isPromotion;
  const manMoved = previousChain ? previousChain.manMoved : !piece.king;

  const captures: Record<CheckersColor, number> = {
    ...state.captures,
    [color]: state.captures[color] + move.captures.length,
  };

  const lastMove: CheckersLastMove = {
    color,
    from: baseFrom,
    to,
    path,
    captures: capturedSquares,
    kinged,
    chained: path.length > 1,
  };

  // A promotion always ends the turn, even if the new king could jump again.
  const continues =
    move.isCapture && !move.isPromotion && pieceCaptures(board, to, color).length > 0;

  if (continues) {
    const chain: CheckersChain = {
      color,
      square: to,
      from: baseFrom,
      path,
      captures: capturedSquares,
      kinged,
      manMoved,
    };
    return {
      ...state,
      board,
      turn: color,
      chain,
      lastMove,
      captures,
    };
  }

  const nextTurn = oppositeColor(color);
  const moves = state.moves + 1;
  const quietPlies = capturedSquares.length > 0 || manMoved ? 0 : state.quietPlies + 1;
  const entry: CheckersHistoryEntry = { ...lastMove, moveNumber: moves };
  const history = [...state.history, entry];

  const opponentHasPieces = board.some(
    (candidate) => candidate !== null && candidate.color === nextTurn,
  );

  let winner: CheckersColor | null = null;
  let winReason: CheckersWinReason | null = null;
  if (!opponentHasPieces) {
    winner = color;
    winReason = "no-pieces";
  } else if (!hasAnyMove(board, nextTurn)) {
    winner = color;
    winReason = "no-moves";
  }

  if (winner !== null) {
    return {
      ...state,
      board,
      turn: nextTurn,
      chain: null,
      winner,
      winReason,
      drawReason: null,
      lastMove,
      history,
      quietPlies,
      moves,
      captures,
    };
  }

  const key = positionKey(board, nextTurn, null);
  const positionCounts = {
    ...state.positionCounts,
    [key]: (state.positionCounts[key] ?? 0) + 1,
  };
  let drawReason: CheckersDrawReason | null = null;
  if (positionCounts[key] >= CHECKERS_REPETITION_LIMIT) {
    drawReason = "repetition";
  } else if (quietPlies >= CHECKERS_QUIET_LIMIT) {
    drawReason = "forty-move";
  }

  return {
    ...state,
    board,
    turn: nextTurn,
    chain: null,
    winner: null,
    winReason: null,
    drawReason,
    lastMove,
    history,
    quietPlies,
    positionCounts,
    moves,
    captures,
  };
}

/** Non-throwing variant for UI layers. */
export function tryApplyMove(
  state: CheckersState,
  from: number,
  to: number,
): CheckersState | null {
  try {
    return applyMove(state, from, to);
  } catch {
    return null;
  }
}

/** Resign a live game; the opponent wins. No-op if the game is already over. */
export function resignGame(state: CheckersState, color: CheckersColor): CheckersState {
  if (isGameOver(state)) return state;
  const winner = oppositeColor(color);
  return {
    ...state,
    turn: winner,
    chain: null,
    winner,
    winReason: "resign",
    drawReason: null,
  };
}

/* -------------------------------------------------------------------------
 * Counters & descriptions
 * ------------------------------------------------------------------------- */

export function isGameOverState(state: CheckersState): boolean {
  return isGameOver(state);
}

export function pieceCount(board: CheckersBoard, color: CheckersColor): number {
  let count = 0;
  for (const piece of board) {
    if (piece && piece.color === color) count += 1;
  }
  return count;
}

export function kingCount(board: CheckersBoard, color: CheckersColor): number {
  let count = 0;
  for (const piece of board) {
    if (piece && piece.color === color && piece.king) count += 1;
  }
  return count;
}

export type CheckersNames = Partial<Record<CheckersColor, string>>;

function nameFor(
  color: CheckersColor,
  names?: CheckersNames,
): string {
  const custom = names?.[color]?.trim();
  return custom || CHECKERS_COLOR_LABELS[color];
}

function drawText(reason: CheckersDrawReason): string {
  return reason === "repetition"
    ? "Draw by threefold repetition"
    : "Draw by the forty-move rule";
}

function winText(reason: CheckersWinReason): string {
  switch (reason) {
    case "no-pieces":
      return "no pieces left";
    case "no-moves":
      return "no legal moves left";
    case "resign":
      return "resignation";
  }
}

/** One-line result summary for result cards and logs. */
export function describeCheckersResult(
  state: CheckersState,
  names?: CheckersNames,
): string {
  if (state.drawReason) {
    return state.drawReason === "repetition"
      ? "The same position appeared three times — the game is drawn."
      : "40 moves each without a capture or a man moving — the game is drawn.";
  }
  if (state.winner) {
    const winner = nameFor(state.winner, names);
    const loser = nameFor(oppositeColor(state.winner), names);
    switch (state.winReason) {
      case "resign":
        return `${loser} resigned — ${winner} takes the game.`;
      case "no-pieces":
        return `${winner} captured every opposing piece.`;
      case "no-moves":
        return `${winner} left ${loser} with no legal moves.`;
      default:
        return `${winner} wins the game.`;
    }
  }
  return "The game is over.";
}

/** Human-readable summary of the latest move/chain/result. */
export function describeCheckersMove(
  state: CheckersState,
  names?: CheckersNames,
): string | null {
  if (state.drawReason) return `${drawText(state.drawReason)}.`;
  if (state.winner && state.winReason === "resign") {
    const winner = nameFor(state.winner, names);
    const loser = nameFor(oppositeColor(state.winner), names);
    return `${loser} resigned — ${winner} wins.`;
  }
  const last = state.lastMove;
  if (!last) return null;
  const who = nameFor(last.color, names);
  const captured = last.captures.length;

  if (state.chain) {
    const target = squareName(state.chain.square);
    const plural = captured === 1 ? "piece" : "pieces";
    return `${who} captured ${captured} ${plural} — must keep jumping from ${target}.`;
  }

  let text: string;
  if (last.chained) {
    text = `${who} completed a ${captured}-piece jump`;
  } else if (captured > 0) {
    text = `${who} captured ${captured} ${captured === 1 ? "piece" : "pieces"}`;
  } else {
    text = `${who} moved ${squareName(last.from)} → ${squareName(last.to)}`;
  }
  if (last.kinged) {
    text += captured > 0 || last.chained ? " and crowned a king" : " and was crowned a king";
  }

  if (state.winner) {
    const winnerName = nameFor(state.winner, names);
    return `${text}. ${winnerName} wins — ${winText(state.winReason ?? "no-pieces")}.`;
  }
  if (state.drawReason) {
    return `${text}. ${drawText(state.drawReason)}.`;
  }
  return `${text}.`;
}

/** All legal moves for a colour ignoring the mandatory filter (bot/tests). */
export function allPseudoLegalMoves(
  board: CheckersBoard,
  color: CheckersColor,
): CheckersMove[] {
  const moves: CheckersMove[] = [];
  for (let square = 0; square < CHECKERS_BOARD_CELLS; square += 1) {
    const piece = board[square];
    if (!piece || piece.color !== color) continue;
    moves.push(...pieceCaptures(board, square, color));
    moves.push(...pieceQuietMoves(board, square, color));
  }
  return moves;
}

/** Convenience re-export for UI colour ordering. */
export { CHECKERS_COLORS };
