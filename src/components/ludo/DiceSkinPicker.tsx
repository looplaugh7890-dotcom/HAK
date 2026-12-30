"use client";

import { Dice } from "@/components/ludo/Dice";
import {
  DEFAULT_DICE_SKIN,
  LUDO_DICE_SKINS,
  resolveDiceSkin,
  type LudoDiceSkinId,
} from "@/lib/ludo/diceSkins";
import { useSettings, useSettingsHydrated } from "@/stores/settings-store";
import { cn } from "@/lib/utils";

/**
 * Dice skin picker (D25).
 *
 * One reusable radio group of live die previews. Uncontrolled by default:
 * reads and writes the persisted `diceSkin` setting, which both the local
 * table and live rooms read. Pass `value` + `onChange` to control it.
 * `compact` fits the 20rem side rails; the default grid suits setup and
 * settings cards.
 */

export interface DiceSkinPickerProps {
  value?: string;
  onChange?: (skin: LudoDiceSkinId) => void;
  variant?: "grid" | "compact";
  className?: string;
}

export function DiceSkinPicker({
  value,
  onChange,
  variant = "grid",
  className,
}: DiceSkinPickerProps) {
  const storedSkin = useSettings((state) => state.diceSkin);
  const setDiceSkin = useSettings((state) => state.setDiceSkin);
  const hydrated = useSettingsHydrated();
  const current = resolveDiceSkin(
    value ?? (hydrated ? storedSkin : DEFAULT_DICE_SKIN),
  );
  const compact = variant === "compact";

  return (
    <div
      role="radiogroup"
      aria-label="Dice skin"
      className={cn("ludo-skin-picker", compact && "is-compact", className)}
    >
      {LUDO_DICE_SKINS.map((skin) => {
        const selected = skin.id === current;
        return (
          <button
            key={skin.id}
            type="button"
            role="radio"
            aria-checked={selected}
            title={skin.description}
            onClick={() => {
              if (onChange) onChange(skin.id);
              else setDiceSkin(skin.id);
            }}
            className={cn("ludo-skin-option", selected && "is-selected")}
          >
            <Dice
              value={5}
              skin={skin.id}
              size={compact ? "sm" : "md"}
              label={`${skin.name} die`}
              className="ludo-skin-preview"
            />
            <span className="ludo-skin-name">{skin.name}</span>
          </button>
        );
      })}
    </div>
  );
}
