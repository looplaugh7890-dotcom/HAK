"use client";

import { useMemo } from "react";
import { toast } from "sonner";
import { Check, Upload, Palette, Pipette } from "lucide-react";
import type { PieceRenderObject } from "react-chessboard";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  BOARD_THEMES,
  CUSTOM_THEME_ID,
  customBoardTheme,
  resolveBoardTheme,
} from "@/lib/chess/themes";
import {
  PIECE_SETS,
  buildPieceSet,
  type PieceSetDefinition,
} from "@/lib/chess/piece-sets";
import { useSettings } from "@/stores/settings-store";

/** Starting points offered next to the colour pickers. */
const CUSTOM_PRESETS: Array<{ name: string; light: string; dark: string }> = [
  { name: "Ice & Slate", light: "#dde7f0", dark: "#5b7b9e" },
  { name: "Cream & Wine", light: "#f0e6d2", dark: "#7a2e3a" },
  { name: "Mint & Forest", light: "#e3efe3", dark: "#3f6b4f" },
  { name: "Sand & Charcoal", light: "#e8dcc4", dark: "#4a4a4a" },
];

/** A tiny static board used to preview a theme without mounting a real board. */
function ThemePreview({ light, dark }: { light: string; dark: string }) {
  const squares = useMemo(() => {
    const out: Array<{ i: number; light: boolean }> = [];
    for (let i = 0; i < 64; i++) {
      const rank = Math.floor(i / 8);
      const file = i % 8;
      out.push({ i, light: (rank + file) % 2 === 0 });
    }
    return out;
  }, []);

  return (
    <div
      aria-hidden="true"
      className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-md border border-border"
    >
      {squares.map(({ i, light: isLight }) => (
        <span key={i} style={{ backgroundColor: isLight ? light : dark }} />
      ))}
    </div>
  );
}

const PREVIEW_KEYS: readonly (keyof PieceRenderObject)[] = [
  "wP",
  "wN",
  "wB",
  "wR",
  "wQ",
  "wK",
  "bP",
  "bN",
  "bB",
  "bR",
  "bQ",
  "bK",
];

/**
 * One piece-set card: shows the actual white and black army rendered with the
 * set itself, and selecting the card applies it immediately (D25 polish) —
 * no separate preview/apply step.
 */
function PieceSetCard({
  set,
  active,
  onSelect,
}: {
  set: PieceSetDefinition;
  active: boolean;
  onSelect: () => void;
}) {
  const pieces = useMemo(() => buildPieceSet(set.id), [set.id]);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      aria-label={`Use ${set.name} pieces`}
      className={cn(
        "panel group flex flex-col rounded-2xl p-2.5 text-left transition-all hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        active &&
          "border-primary/60 ring-1 ring-primary/35 shadow-[var(--panel-shadow-hover)]",
      )}
    >
      <span
        aria-hidden="true"
        className="grid grid-cols-6 gap-0.5 rounded-xl border border-border/60 bg-surface-sunken/50 p-1.5"
      >
        {PREVIEW_KEYS.map((key) => {
          const Piece = pieces[key];
          return (
            <span
              key={key}
              className="flex aspect-square items-center justify-center"
            >
              {Piece ? <Piece svgStyle={{ width: "100%", height: "100%" }} /> : null}
            </span>
          );
        })}
      </span>
      <span className="mt-2 flex items-center justify-between gap-2">
        <span className="truncate text-sm font-medium">{set.name}</span>
        {active ? (
          <Check className="size-4 shrink-0 text-primary" aria-label="Active" />
        ) : null}
      </span>
      <span className="mt-0.5 text-xs leading-snug text-muted-foreground">
        {set.description}
      </span>
    </button>
  );
}

export default function BoardStudioPage() {
  const boardTheme = useSettings((s) => s.boardTheme);
  const setBoardTheme = useSettings((s) => s.setBoardTheme);
  const customBoard = useSettings((s) => s.customBoard);
  const setCustomBoard = useSettings((s) => s.setCustomBoard);
  const pieceSet = useSettings((s) => s.pieceSet);
  const setPieceSet = useSettings((s) => s.setPieceSet);

  const activeTheme = resolveBoardTheme(boardTheme, customBoard);
  const customTheme = customBoardTheme(customBoard);
  const customActive = boardTheme === CUSTOM_THEME_ID;

  const updateCustom = (next: { light: string; dark: string }): void => {
    setCustomBoard(next);
    // Editing a colour means you want to see it: switch to the custom skin
    // right away so the change applies to every board on this device.
    if (!customActive) setBoardTheme(CUSTOM_THEME_ID);
  };

  return (
    <PageContainer size="default" className="page-enter">
      <PageHeader
        title="Board Studio"
        badge={
          <Badge variant="outline" className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary">
            <Palette className="size-3" aria-hidden="true" />
            Appearance
          </Badge>
        }
        description="Choose how the board and the pieces look. Changes apply immediately and are remembered on this device."
      />

      <section aria-labelledby="themes-heading" className="mb-8 mt-6">
        <h2
          id="themes-heading"
          className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
        >
          Board themes
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {BOARD_THEMES.map((theme) => {
            const active = theme.id === boardTheme;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => {
                  setBoardTheme(theme.id);
                  toast.success(`Theme applied: ${theme.name}`);
                }}
                aria-pressed={active}
                className={cn(
                  "panel group rounded-2xl p-2.5 text-left transition-all hover:border-primary/40",
                  active &&
                    "border-primary/60 ring-1 ring-primary/35 shadow-[var(--panel-shadow-hover)]",
                )}
              >
                <ThemePreview light={theme.colors.light} dark={theme.colors.dark} />
                <span className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{theme.name}</span>
                  {active ? (
                    <Check className="size-4 shrink-0 text-primary" aria-label="Active" />
                  ) : null}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setBoardTheme(CUSTOM_THEME_ID);
              toast.success("Theme applied: Custom");
            }}
            aria-pressed={customActive}
            className={cn(
              "panel group rounded-2xl p-2.5 text-left transition-all hover:border-primary/40",
              customActive &&
                "border-primary/60 ring-1 ring-primary/35 shadow-[var(--panel-shadow-hover)]",
            )}
          >
            <ThemePreview light={customTheme.colors.light} dark={customTheme.colors.dark} />
            <span className="mt-2 flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">Custom</span>
              {customActive ? (
                <Check className="size-4 shrink-0 text-primary" aria-label="Active" />
              ) : null}
            </span>
          </button>
        </div>
      </section>

      <section aria-labelledby="custom-colours-heading" className="mb-8">
        <h2
          id="custom-colours-heading"
          className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
        >
          Custom board skin
        </h2>
        <Card>
          <CardContent className="flex flex-col gap-5 pt-5 sm:flex-row sm:items-start">
            <div className="flex flex-1 flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Light squares
                  <span className="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5">
                    <input
                      type="color"
                      value={customTheme.colors.light}
                      onChange={(event) =>
                        updateCustom({ ...customBoard, light: event.target.value })
                      }
                      className="size-9 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                      aria-label="Light square colour"
                    />
                    <span className="font-mono text-xs uppercase text-muted-foreground">
                      {customTheme.colors.light}
                    </span>
                  </span>
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Dark squares
                  <span className="flex items-center gap-2 rounded-lg border border-border bg-surface p-1.5">
                    <input
                      type="color"
                      value={customTheme.colors.dark}
                      onChange={(event) =>
                        updateCustom({ ...customBoard, dark: event.target.value })
                      }
                      className="size-9 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                      aria-label="Dark square colour"
                    />
                    <span className="font-mono text-xs uppercase text-muted-foreground">
                      {customTheme.colors.dark}
                    </span>
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Pipette className="size-3.5" aria-hidden="true" />
                  Presets
                </span>
                {CUSTOM_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      updateCustom({ light: preset.light, dark: preset.dark });
                      toast.success(`Custom skin: ${preset.name}`);
                    }}
                    className="flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs transition-colors hover:border-primary/60"
                    aria-label={`Use preset ${preset.name}`}
                  >
                    <span className="flex overflow-hidden rounded-full border border-border/60">
                      <span
                        aria-hidden="true"
                        className="size-3"
                        style={{ backgroundColor: preset.light }}
                      />
                      <span
                        aria-hidden="true"
                        className="size-3"
                        style={{ backgroundColor: preset.dark }}
                      />
                    </span>
                    {preset.name}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Picking a colour switches the active theme to <strong>Custom</strong>.
                The pair is saved on this device and used on every board — Play,
                Analysis, Multiplayer and replay.
              </p>
            </div>
            <div className="w-full max-w-[11rem] shrink-0">
              <ThemePreview light={customTheme.colors.light} dark={customTheme.colors.dark} />
              <p className="mt-2 text-center text-xs text-muted-foreground">Live preview</p>
            </div>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="pieces-heading" className="mb-8">
        <h2
          id="pieces-heading"
          className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
        >
          Piece sets
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PIECE_SETS.map((set) => {
            const active = set.id === pieceSet;
            return (
              <PieceSetCard
                key={set.id}
                set={set}
                active={active}
                onSelect={() => {
                  if (active) return;
                  setPieceSet(set.id);
                  toast.success(`Piece set applied: ${set.name}`);
                }}
              />
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Every card is a live preview of the set&apos;s white and black pieces —
          click one to apply it immediately for this device.
        </p>
      </section>

      <section aria-labelledby="custom-heading">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="size-4 text-primary" />
              Theme packages
            </CardTitle>
            <CardDescription>
              Import a ZIP with piece images and a board manifest.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border bg-surface-sunken/40 p-4">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Upload className="size-4" />
                ZIP theme packages and individual piece images
              </div>
              <p className="text-xs text-muted-foreground/80">
                Colour skins work above and are saved on this device. Uploading
                image-based theme packages (ZIP validation, manifest checking,
                object storage and per-user theme persistence) is scheduled for
                Phase 6 — see <span className="font-mono">docs/ROADMAP.md</span>.
                Nothing on this page pretends to import them yet.
              </p>
              <Button type="button" variant="outline" size="sm" disabled>
                Upload theme package
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>

      <p className="mt-6 text-xs text-muted-foreground/70">
        Active theme: {activeTheme.name}
      </p>
    </PageContainer>
  );
}
