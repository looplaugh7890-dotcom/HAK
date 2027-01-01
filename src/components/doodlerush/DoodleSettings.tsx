"use client";

import { useState } from "react";
import { Eye, Lock, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DOODLE_CATEGORY_LABELS,
  DOODLE_CATEGORY_OPTIONS,
  DOODLE_DIFFICULTY_LABELS,
  DOODLE_DIFFICULTY_OPTIONS,
  DOODLE_DRAW_SECONDS_OPTIONS,
  DOODLE_HINT_OPTIONS,
  DOODLE_ROUND_OPTIONS,
  DOODLE_WORD_CHOICE_OPTIONS,
  type DoodleCategory,
  type DoodleDifficulty,
  type DoodleDrawSeconds,
  type DoodleHints,
  type DoodleRounds,
  type DoodleSettings,
  type DoodleWordChoices,
  type PublicDoodleSettings,
} from "@/lib/doodlerush/types";
import { cn } from "@/lib/utils";

/**
 * Lobby settings. Hosts edit live (each change is sent as a patch and
 * re-validated by the server); everyone else sees the same controls locked.
 * Custom words are only ever sent up — they are never broadcast back down, so
 * the textarea is a write-only draft and the public state carries only a count.
 */

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={htmlFor}
        className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-dim"
      >
        {label}
      </label>
      {children}
      {hint ? (
        <p className="mt-1 text-[11px] leading-snug text-dim">{hint}</p>
      ) : null}
    </div>
  );
}

export interface DoodleSettingsPanelProps {
  settings: PublicDoodleSettings;
  editable: boolean;
  idPrefix?: string;
  /** Resolve to an error message when the server rejected the patch. */
  onPatch?: (patch: Partial<DoodleSettings>) => Promise<string | null>;
  /** Hide the custom-words textarea in tight spaces (landing create panel). */
  showCustomWords?: boolean;
  className?: string;
}

export function DoodleSettingsPanel({
  settings,
  editable,
  idPrefix = "doodle",
  onPatch,
  showCustomWords = true,
  className,
}: DoodleSettingsPanelProps) {
  const [customDraft, setCustomDraft] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);

  async function patch(next: Partial<DoodleSettings>) {
    if (!onPatch) return;
    setFieldError(null);
    const error = await onPatch(next);
    if (error) setFieldError(error);
  }

  async function applyCustomWords() {
    if (!onPatch || customBusy) return;
    setCustomError(null);
    const words = customDraft
      .split(/[\n,]+/)
      .map((word) => word.trim().replace(/\s+/g, " "))
      .filter(Boolean);
    setCustomBusy(true);
    const error = await onPatch({ customWords: words });
    setCustomBusy(false);
    if (error) {
      setCustomError(error);
    }
  }

  const selectClass =
    "mt-1.5 h-9 w-full rounded-lg border border-border bg-background/60 px-2.5 text-sm text-foreground outline-none transition-colors focus:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60";

  return (
    <section
      className={cn("panel rounded-2xl p-5", className)}
      aria-label="Room settings"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <SlidersHorizontal className="size-4 text-primary" aria-hidden="true" />
          Room settings
        </h2>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
            editable
              ? "border-primary/30 bg-primary/[0.08] text-primary"
              : "border-border bg-secondary/50 text-muted-foreground",
          )}
        >
          {editable ? (
            <>
              <Sparkles className="size-3" aria-hidden="true" />
              You can edit these
            </>
          ) : (
            <>
              <Lock className="size-3" aria-hidden="true" />
              Only the host can edit
            </>
          )}
        </span>
      </div>

      <div className="mt-4 grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        <Field label="Rounds" htmlFor={`${idPrefix}-rounds`}>
          <select
            id={`${idPrefix}-rounds`}
            className={selectClass}
            value={settings.rounds}
            disabled={!editable}
            onChange={(event) =>
              void patch({ rounds: Number(event.target.value) as DoodleRounds })
            }
          >
            {DOODLE_ROUND_OPTIONS.map((rounds) => (
              <option key={rounds} value={rounds}>
                {rounds} {rounds === 1 ? "round" : "rounds"}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Drawing time" htmlFor={`${idPrefix}-seconds`}>
          <select
            id={`${idPrefix}-seconds`}
            className={selectClass}
            value={settings.drawSeconds}
            disabled={!editable}
            onChange={(event) =>
              void patch({
                drawSeconds: Number(event.target.value) as DoodleDrawSeconds,
              })
            }
          >
            {DOODLE_DRAW_SECONDS_OPTIONS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds} seconds
              </option>
            ))}
          </select>
        </Field>

        <Field label="Word choices" htmlFor={`${idPrefix}-choices`}>
          <select
            id={`${idPrefix}-choices`}
            className={selectClass}
            value={settings.wordChoices}
            disabled={!editable}
            onChange={(event) =>
              void patch({
                wordChoices: Number(event.target.value) as DoodleWordChoices,
              })
            }
          >
            {DOODLE_WORD_CHOICE_OPTIONS.map((count) => (
              <option key={count} value={count}>
                {count} words per turn
              </option>
            ))}
          </select>
        </Field>

        <Field label="Hints" htmlFor={`${idPrefix}-hints`}>
          <select
            id={`${idPrefix}-hints`}
            className={selectClass}
            value={settings.hints}
            disabled={!editable}
            onChange={(event) =>
              void patch({ hints: Number(event.target.value) as DoodleHints })
            }
          >
            {DOODLE_HINT_OPTIONS.map((hints) => (
              <option key={hints} value={hints}>
                {hints === 0
                  ? "No hints"
                  : `${hints} letter hint${hints === 1 ? "" : "s"}`}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Difficulty" htmlFor={`${idPrefix}-difficulty`}>
          <select
            id={`${idPrefix}-difficulty`}
            className={selectClass}
            value={settings.difficulty}
            disabled={!editable}
            onChange={(event) =>
              void patch({
                difficulty: event.target.value as DoodleDifficulty,
              })
            }
          >
            {DOODLE_DIFFICULTY_OPTIONS.map((difficulty) => (
              <option key={difficulty} value={difficulty}>
                {DOODLE_DIFFICULTY_LABELS[difficulty]}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Category" htmlFor={`${idPrefix}-category`}>
          <select
            id={`${idPrefix}-category`}
            className={selectClass}
            value={settings.category}
            disabled={!editable}
            onChange={(event) =>
              void patch({ category: event.target.value as DoodleCategory })
            }
          >
            {DOODLE_CATEGORY_OPTIONS.map((category) => (
              <option key={category} value={category}>
                {DOODLE_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {fieldError ? (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {fieldError}
        </p>
      ) : null}

      {showCustomWords ? (
        <div className="mt-4 rounded-xl border border-border/70 bg-surface/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-custom-words`}
              className="text-xs font-semibold tracking-tight text-foreground"
            >
              Custom words{" "}
              <span className="font-normal text-muted-foreground">
                (optional)
              </span>
            </label>
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Eye className="size-3" aria-hidden="true" />
              {settings.customWordCount > 0
                ? `${settings.customWordCount} active — hidden from guessers`
                : "Only you can see these until they are drawn"}
            </span>
          </div>
          {editable ? (
            <>
              <textarea
                id={`${idPrefix}-custom-words`}
                value={customDraft}
                onChange={(event) => {
                  setCustomDraft(event.target.value);
                  if (customError) setCustomError(null);
                }}
                rows={2}
                maxLength={3000}
                placeholder="One word or short phrase per line, e.g. dragon, birthday cake, toothbrush"
                className="mt-2 w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-dim/80 focus:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/40"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={
                    customBusy ||
                    (customDraft.trim().length === 0 &&
                      settings.customWordCount === 0)
                  }
                  onClick={() => void applyCustomWords()}
                >
                  {customBusy ? "Saving…" : "Save custom words"}
                </Button>
                <span className="text-[11px] text-dim">
                  2–32 letters each, up to 100 words. Duplicates are removed
                  automatically.
                </span>
              </div>
              {customError ? (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {customError}
                </p>
              ) : null}
            </>
          ) : (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {settings.customWordCount > 0
                ? `The host added ${settings.customWordCount} custom word${settings.customWordCount === 1 ? "" : "s"} to the pool.`
                : "The host has not added any custom words."}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
