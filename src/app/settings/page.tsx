"use client";

import Link from "next/link";
import {
  ArrowRight,
  Cpu,
  Dices,
  Eye,
  Palette,
  PanelsTopLeft,
  SlidersHorizontal,
} from "lucide-react";
import { DiceSkinPicker } from "@/components/ludo/DiceSkinPicker";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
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
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

function CardHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Palette;
  title: string;
  description?: string;
}) {
  return (
    <CardHeader>
      <CardTitle className="flex items-center gap-2 text-base">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary/60 text-primary">
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        {title}
      </CardTitle>
      {description ? <CardDescription>{description}</CardDescription> : null}
    </CardHeader>
  );
}

export default function SettingsPage() {
  const settings = useSettings();
  const theme = resolveBoardTheme(settings.boardTheme, settings.customBoard);
  const pieceSet = PIECE_SETS.find((s) => s.id === settings.pieceSet);

  return (
    <PageContainer size="default" className="page-enter max-w-3xl">
      <PageHeader
        title="Settings"
        badge={
          <Badge variant="outline" className="gap-1.5 border-primary/25 bg-primary/[0.07] text-primary">
            <SlidersHorizontal className="size-3" aria-hidden="true" />
            Local preferences
          </Badge>
        }
        description="Board preferences are stored on this device. Account-level settings arrive with authentication."
      />

      <div className="mt-6 space-y-4">
        <Card>
          <CardHeading
            icon={Palette}
            title="Board"
            description="Appearance and interaction of the chessboard."
          />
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
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Which side starts at the bottom of the board.
                </p>
              </div>
              <button
                id="orientation"
                type="button"
                onClick={settings.toggleOrientation}
                className="shrink-0 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium shadow-[0_1px_0_0_rgb(255_255_255/0.04)_inset] transition-colors hover:border-primary/40 hover:bg-secondary"
              >
                {settings.boardOrientation === "white" ? "White" : "Black"}
              </button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeading
            icon={Dices}
            title="Ludo dice"
            description="The die skin used on local Ludo tables and live rooms."
          />
          <CardContent>
            <DiceSkinPicker />
          </CardContent>
        </Card>

        <Card>
          <CardHeading icon={Eye} title="Current look" />
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border/80 bg-surface-sunken/70 p-3">
                <dt className="text-[11px] font-medium uppercase tracking-[0.12em] text-dim">
                  Board theme
                </dt>
                <dd className="mt-1.5 flex items-center gap-2 text-sm font-medium">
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
              <div className="rounded-xl border border-border/80 bg-surface-sunken/70 p-3">
                <dt className="text-[11px] font-medium uppercase tracking-[0.12em] text-dim">
                  Piece set
                </dt>
                <dd className="mt-1.5 text-sm font-medium">{pieceSet?.name ?? settings.pieceSet}</dd>
              </div>
            </dl>

            <Link
              href="/board-studio"
              className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Change in Board Studio
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeading
            icon={PanelsTopLeft}
            title="Workspace"
            description="How much of the page the board gets while you play."
          />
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
          <CardHeading
            icon={Cpu}
            title="Engine"
            description="Stockfish analysis preferences (depth, candidate lines, evaluation perspective)."
          />
          <CardContent>
            <div className="rounded-xl border border-dashed border-border bg-surface-sunken/50 p-4 text-sm leading-relaxed text-muted-foreground">
              Stockfish runs locally in a web worker with fixed, documented search
              settings — depth and candidate lines are not user-configurable in
              this build, and nothing here is simulated.
            </div>
          </CardContent>
        </Card>
      </div>

      <Separator className="my-6" />
      <p className="text-xs text-muted-foreground/70">
        Preferences persist in <span className="font-mono">localStorage</span> under{" "}
        <span className="font-mono">chessverse-settings</span>.
      </p>
    </PageContainer>
  );
}
