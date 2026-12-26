"use client";

import { useEffect, useRef } from "react";
import { resolveBoardTheme, themeToCssVars } from "@/lib/chess/themes";
import { useSettings } from "@/stores/settings-store";

/**
 * Apply the active board theme's CSS custom properties to a container element.
 *
 * The values are written imperatively (rather than as an inline `style` prop)
 * so server render and the client's first render both fall back to the default
 * theme in globals.css — no hydration mismatch while localStorage rehydrates.
 *
 * The custom skin is just another theme id: when `boardTheme === "custom"`,
 * the colours come from `settings.customBoard` and editing them re-applies
 * the variables live.
 */
export function useBoardTheme<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const boardTheme = useSettings((s) => s.boardTheme);
  const customLight = useSettings((s) => s.customBoard.light);
  const customDark = useSettings((s) => s.customBoard.dark);
  const pieceSet = useSettings((s) => s.pieceSet);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    const vars = themeToCssVars(
      resolveBoardTheme(boardTheme, { light: customLight, dark: customDark }),
    );
    for (const [key, value] of Object.entries(vars)) {
      node.style.setProperty(key, value);
    }
  }, [boardTheme, customLight, customDark]);

  return { ref, boardTheme, pieceSet };
}
