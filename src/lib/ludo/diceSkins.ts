/**
 * Selectable Ludo dice skins (D25).
 *
 * Pure data + resolution so the picker, Dice component and settings store all
 * agree on the valid ids. The actual colours live in globals.css keyed by
 * `data-dice-skin` (see `.ludo-die[data-dice-skin="…"]`); this module only
 * decides which id a stored value maps to.
 */

export const LUDO_DICE_SKIN_IDS = [
  "golden",
  "ivory",
  "ruby",
  "sapphire",
  "emerald",
  "obsidian",
] as const;

export type LudoDiceSkinId = (typeof LUDO_DICE_SKIN_IDS)[number];

export const DEFAULT_DICE_SKIN: LudoDiceSkinId = "golden";

export interface LudoDiceSkin {
  id: LudoDiceSkinId;
  name: string;
  description: string;
}

export const LUDO_DICE_SKINS: readonly LudoDiceSkin[] = [
  {
    id: "golden",
    name: "Golden",
    description: "Dark amber gold with deep ink pips — the classic HAK die.",
  },
  {
    id: "ivory",
    name: "Ivory",
    description: "Warm porcelain ivory with dark espresso pips.",
  },
  {
    id: "ruby",
    name: "Ruby",
    description: "Polished crimson with soft ivory pips.",
  },
  {
    id: "sapphire",
    name: "Sapphire",
    description: "Deep royal blue with icy white pips.",
  },
  {
    id: "emerald",
    name: "Emerald",
    description: "Rich emerald green with pearl pips.",
  },
  {
    id: "obsidian",
    name: "Obsidian",
    description: "Smoky black glass with warm gold pips.",
  },
];

export function isLudoDiceSkin(id: unknown): id is LudoDiceSkinId {
  return (
    typeof id === "string" &&
    (LUDO_DICE_SKIN_IDS as readonly string[]).includes(id)
  );
}

/** Map any stored value to a valid skin id, falling back to golden. */
export function resolveDiceSkin(id: unknown): LudoDiceSkinId {
  return isLudoDiceSkin(id) ? id : DEFAULT_DICE_SKIN;
}

export function diceSkinName(id: unknown): string {
  const resolved = resolveDiceSkin(id);
  return LUDO_DICE_SKINS.find((skin) => skin.id === resolved)?.name ?? "Golden";
}
