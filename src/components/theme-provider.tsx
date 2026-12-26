"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Dark-first theme switching (ChessVerse 2.0). The dark palette lives in
 * `:root` so the pre-hydration frame is always dark; next-themes only ever
 * adds `class="light"` when the user opts into the light theme.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
