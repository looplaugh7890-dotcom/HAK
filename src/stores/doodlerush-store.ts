"use client";

import { useSyncExternalStore } from "react";
import {
  readStoredDoodleAvatar,
  readStoredDoodleName,
} from "@/lib/doodlerush/client";
import type { DoodleAvatar } from "@/lib/doodlerush/types";

/**
 * DoodleRush remembered profile. These are read through `useSyncExternalStore`
 * so server HTML and the first client paint agree (the server snapshot is the
 * empty profile, the client swaps in stored values right after mount).
 */

const subscribeNever = () => () => {};

export function useDoodleName(): string {
  return useSyncExternalStore(subscribeNever, readStoredDoodleName, () => "");
}

export function useDoodleAvatar(): DoodleAvatar | null {
  return useSyncExternalStore(
    subscribeNever,
    readStoredDoodleAvatar,
    () => null,
  );
}
