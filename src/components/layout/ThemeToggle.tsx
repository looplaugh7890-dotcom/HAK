"use client";

import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Light/dark toggle shared by the app chrome and the splash screen.
 *
 * The sun/moon icons are CSS-toggled from the `.dark` class on <html> so the
 * first server render and the hydrated client paint agree (no theme flicker).
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { setTheme } = useTheme();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Toggle colour theme"
      title="Toggle colour theme"
      className={cn(className)}
      onClick={() => {
        const isLight = document.documentElement.classList.contains("light");
        setTheme(isLight ? "dark" : "light");
      }}
    >
      <Sun className="dark:hidden" />
      <Moon className="hidden dark:block" />
    </Button>
  );
}
