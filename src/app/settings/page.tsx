"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { useSettings } from "@/stores/settings-store";
import { resolveBoardTheme } from "@/lib/chess/themes";
import { PIECE_SETS } from "@/lib/chess/piece-sets";

function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="cursor-pointer text-sm font-medium">
          {label}
        </Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export default function SettingsPage() {
  const settings = useSettings();
  const theme = resolveBoardTheme(settings.boardTheme, settings.customBoard);
  const pieceSet = PIECE_SETS.find((s) => s.id === settings.pieceSet);

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Board preferences are stored on this device. Account-level settings arrive with
          authentication.
        </p>
      </header>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Board</CardTitle>
          <CardDescription>Appearance and interaction of the chessboard.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border/60">
          <ToggleRow
            id="show-coordinates"
            label="Show coordinates"
            description="Display file letters and rank numbers around the board."
            checked={settings.showCoordinates}
            onCheckedChange={settings.setShowCoordinates}
          />
          <ToggleRow
            id="move-sounds"
            label="Move sounds"
            description="Play an audible cue for moves, captures, checks and promotions."
            checked={settings.moveSounds}
            onCheckedChange={settings.setMoveSounds}
          />
          <ToggleRow
            id="evaluation-bar"
            label="Evaluation bar"
            description="Show the Stockfish evaluation bar beside the board in bot games (analysis and live multiplayer always show their own)."
            checked={settings.evaluationBarEnabled}
            onCheckedChange={settings.setEvaluationBarEnabled}
          />
          <div className="flex items-start justify-between gap-4 py-3">
            <div className="min-w-0">
              <Label htmlFor="orientation" className="text-sm font-medium">
                Default orientation
              </Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Which side starts at the bottom of the board.
              </p>
            </div>
            <button
              id="orientation"
              type="button"
              onClick={settings.toggleOrientation}
              className="shrink-0 rounded-md border border-border bg-surface px-3 py-1.5 text-sm transition-colors hover:bg-accent"
            >
              {settings.boardOrientation === "white" ? "White" : "Black"}
            </button>
          </div>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Current look</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Board theme</dt>
              <dd className="mt-1 flex items-center gap-2 text-sm font-medium">
                <span
                  aria-hidden="true"
                  className="inline-flex size-4 overflow-hidden rounded-sm border border-border"
                >
                  <span className="w-1/2" style={{ backgroundColor: theme.colors.light }} />
                  <span className="w-1/2" style={{ backgroundColor: theme.colors.dark }} />
                </span>
                {theme.name}
              </dd>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <dt className="text-xs text-muted-foreground">Piece set</dt>
              <dd className="mt-1 text-sm font-medium">{pieceSet?.name ?? settings.pieceSet}</dd>
            </div>
          </dl>

          <Link
            href="/board-studio"
            className="mt-3 inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            Change in Board Studio
            <ArrowRight className="size-3.5" />
          </Link>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-base">Workspace</CardTitle>
          <CardDescription>
            How much of the page the board gets while you play.
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border/60">
          <ToggleRow
            id="focus-mode"
            label="Focus mode"
            description="Hide the sidebar and top bar so the board grows to use the whole window. Press Esc or the Exit focus pill to leave."
            checked={settings.focusMode}
            onCheckedChange={settings.setFocusMode}
          />
          <ToggleRow
            id="collapse-sidebar"
            label="Collapse sidebar"
            description="Shrink the desktop navigation to an icon rail (desktop only)."
            checked={settings.sidebarCollapsed}
            onCheckedChange={settings.setSidebarCollapsed}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Engine</CardTitle>
          <CardDescription>
            Stockfish analysis preferences (depth, candidate lines, evaluation perspective).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            Stockfish runs locally in a web worker with fixed, documented search
            settings — depth and candidate lines are not user-configurable in
            this build, and nothing here is simulated.
          </div>
        </CardContent>
      </Card>

      <Separator className="my-6" />
      <p className="text-xs text-muted-foreground/70">
        Preferences persist in <span className="font-mono">localStorage</span> under{" "}
        <span className="font-mono">chessverse-settings</span>.
      </p>
    </div>
  );
}
