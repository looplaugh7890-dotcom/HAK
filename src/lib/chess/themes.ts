/**
 * Board themes.
 *
 * Themes are expressed as CSS custom properties consumed by the board wrapper,
 * which lets a theme change take effect without re-rendering every square.
 */
export interface BoardThemeDefinition {
  id: string;
  name: string;
  colors: {
    light: string;
    dark: string;
    border?: string;
    highlight?: string;
    lastMove?: string;
    check?: string;
    selected?: string;
  };
}

export const BOARD_THEMES: BoardThemeDefinition[] = [
  {
    id: "classic-green",
    name: "Classic Green",
    colors: {
      light: "#e9edf0",
      dark: "#769656",
      border: "#1a1e22",
      highlight: "rgba(247, 247, 105, 0.5)",
      lastMove: "rgba(247, 247, 105, 0.42)",
      check: "rgba(214, 82, 62, 0.72)",
      selected: "rgba(103, 160, 90, 0.55)",
    },
  },
  {
    id: "walnut",
    name: "Walnut",
    colors: {
      light: "#e8d5b7",
      dark: "#a97b4f",
      border: "#2a1d12",
      highlight: "rgba(255, 235, 130, 0.55)",
      lastMove: "rgba(255, 226, 120, 0.45)",
      check: "rgba(214, 70, 55, 0.7)",
      selected: "rgba(255, 205, 120, 0.5)",
    },
  },
  {
    id: "tournament-blue",
    name: "Tournament Blue",
    colors: {
      light: "#dee3ea",
      dark: "#7696bd",
      border: "#141a22",
      highlight: "rgba(250, 245, 120, 0.5)",
      lastMove: "rgba(250, 240, 130, 0.42)",
      check: "rgba(226, 78, 68, 0.72)",
      selected: "rgba(96, 148, 200, 0.55)",
    },
  },
  {
    id: "brown",
    name: "Brown",
    colors: {
      light: "#f0d9b5",
      dark: "#b58863",
      border: "#241a12",
      highlight: "rgba(255, 240, 120, 0.52)",
      lastMove: "rgba(255, 232, 120, 0.44)",
      check: "rgba(214, 74, 58, 0.72)",
      selected: "rgba(210, 160, 110, 0.55)",
    },
  },
  {
    id: "marble",
    name: "Marble",
    colors: {
      light: "#f4f4f2",
      dark: "#9ea4a8",
      border: "#1c1e20",
      highlight: "rgba(120, 200, 255, 0.5)",
      lastMove: "rgba(130, 205, 255, 0.42)",
      check: "rgba(220, 70, 70, 0.72)",
      selected: "rgba(140, 160, 175, 0.55)",
    },
  },
  {
    id: "dark",
    name: "Dark",
    colors: {
      light: "#4a4f55",
      dark: "#2b2f34",
      border: "#0e1012",
      highlight: "rgba(140, 220, 255, 0.45)",
      lastMove: "rgba(140, 220, 255, 0.38)",
      check: "rgba(255, 90, 70, 0.75)",
      selected: "rgba(120, 170, 140, 0.5)",
    },
  },
  {
    id: "ice",
    name: "Ice",
    colors: {
      light: "#eaf4fb",
      dark: "#a3c9e8",
      border: "#16202a",
      highlight: "rgba(255, 245, 130, 0.55)",
      lastMove: "rgba(255, 240, 140, 0.45)",
      check: "rgba(226, 84, 74, 0.72)",
      selected: "rgba(120, 180, 230, 0.55)",
    },
  },
  {
    id: "green-tour",
    name: "Tournament Green",
    colors: {
      light: "#e3e7e0",
      dark: "#5c7a50",
      border: "#161a15",
      highlight: "rgba(250, 245, 120, 0.5)",
      lastMove: "rgba(248, 240, 130, 0.42)",
      check: "rgba(220, 74, 60, 0.72)",
      selected: "rgba(120, 175, 110, 0.55)",
    },
  },
];

export const DEFAULT_THEME_ID = "classic-green";

/** Theme id used when the user builds their own light/dark colour pair. */
export const CUSTOM_THEME_ID = "custom";

/** Safe default pair when stored custom colours are missing or malformed. */
export const DEFAULT_CUSTOM_BOARD = { light: "#e9edf0", dark: "#769656" } as const;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Only accept six-digit hex colours (what `<input type="color">` produces). */
export function normalizeBoardColors(colors: {
  light?: unknown;
  dark?: unknown;
}): { light: string; dark: string } {
  const light =
    typeof colors.light === "string" && HEX_COLOR.test(colors.light)
      ? colors.light.toLowerCase()
      : DEFAULT_CUSTOM_BOARD.light;
  const dark =
    typeof colors.dark === "string" && HEX_COLOR.test(colors.dark)
      ? colors.dark.toLowerCase()
      : DEFAULT_CUSTOM_BOARD.dark;
  return { light, dark };
}

export function getBoardTheme(id: string): BoardThemeDefinition {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

/** The user's own colour pair, expressed as a full board theme. */
export function customBoardTheme(colors: { light: string; dark: string }): BoardThemeDefinition {
  const safe = normalizeBoardColors(colors);
  return {
    id: CUSTOM_THEME_ID,
    name: "Custom",
    colors: {
      ...safe,
      border: "#1a1e22",
      highlight: "rgba(247, 247, 105, 0.5)",
      lastMove: "rgba(247, 247, 105, 0.42)",
      check: "rgba(214, 82, 62, 0.72)",
      selected: "rgba(103, 160, 90, 0.55)",
    },
  };
}

/**
 * Resolve a theme id to its definition. `"custom"` reads the user's saved
 * light/dark colours; anything unknown falls back to the default theme.
 */
export function resolveBoardTheme(
  id: string,
  custom?: { light: string; dark: string },
): BoardThemeDefinition {
  if (id === CUSTOM_THEME_ID) {
    return customBoardTheme(normalizeBoardColors(custom ?? DEFAULT_CUSTOM_BOARD));
  }
  return getBoardTheme(id);
}

/** Convert a theme into the inline CSS variables the board reads. */
export function themeToCssVars(theme: BoardThemeDefinition): Record<string, string> {
  const c = theme.colors;
  return {
    "--board-light": c.light,
    "--board-dark": c.dark,
    "--board-border": c.border ?? "#1a1e22",
    "--board-highlight": c.highlight ?? "rgba(247,247,105,0.5)",
    "--board-last-move": c.lastMove ?? "rgba(247,247,105,0.42)",
    "--board-check": c.check ?? "rgba(214,82,62,0.72)",
    "--board-selected": c.selected ?? "rgba(103,160,90,0.55)",
  } as Record<string, string>;
}
