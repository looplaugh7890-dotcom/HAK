import type { MoveColor } from "./gameState";

/**
 * Side selection for private chess rooms (D23).
 *
 * The host chooses White, Black or Random when creating a room. The host's
 * resolved colour fills that seat immediately; the invite link always takes
 * the opposite seat, so a host who picks Black makes the first joiner White.
 * Pure helpers shared by the API, the socket server, the browser and tests.
 */

export const SIDE_PREFERENCES = ["white", "black", "random"] as const;
export type SidePreference = (typeof SIDE_PREFERENCES)[number];

export const SIDE_PREFERENCE_LABELS: Record<SidePreference, string> = {
  white: "White",
  black: "Black",
  random: "Random",
};

/** Colour name for display ("White" / "Black"). */
export function colorLabel(color: MoveColor): "White" | "Black" {
  return color === "w" ? "White" : "Black";
}

/**
 * Resolve the host's seat colour at room creation. `randomBit` is expected to
 * be 0 or 1 (the API draws it from `crypto.randomBytes`); even → White,
 * odd → Black.
 */
export function resolveHostColor(
  preference: SidePreference,
  randomBit = 0,
): MoveColor {
  if (preference === "white") return "w";
  if (preference === "black") return "b";
  return randomBit % 2 === 0 ? "w" : "b";
}

/** The open seat of a waiting room, or null once both seats are filled. */
export function openSeatColor(
  whiteFilled: boolean,
  blackFilled: boolean,
): MoveColor | null {
  if (!whiteFilled) return "w";
  if (!blackFilled) return "b";
  return null;
}

/** The other side of the board. */
export function oppositeColor(color: MoveColor): MoveColor {
  return color === "w" ? "b" : "w";
}
