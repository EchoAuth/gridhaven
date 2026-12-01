import { useSyncExternalStore } from "react";
// Type-only: a runtime xyflow import here would pull it into the eager bundle.
import type { BackgroundProps, BackgroundVariant } from "@xyflow/react";
import type { CanvasPattern } from "../api/types";
import { resolveTheme, useThemeChoice } from "../theme";
import type { Theme } from "../themes";

export type ResolvedPattern = "dots" | "grid" | "lines" | "none";

export const PATTERN_CHOICES: CanvasPattern[] = ["theme", "dots", "grid", "lines", "none"];

const KEY = "gridhaven.canvasPattern";
const EVENT = "gridhaven:canvas-pattern";

export function isCanvasPattern(v: unknown): v is CanvasPattern {
  return typeof v === "string" && (PATTERN_CHOICES as string[]).includes(v);
}

/** Stored choice; anything unknown or unreadable falls back to "theme". */
export function getCanvasPattern(): CanvasPattern {
  try {
    const v = localStorage.getItem(KEY);
    if (isCanvasPattern(v)) return v;
  } catch {
    /* storage unavailable */
  }
  return "theme";
}

type PatternSyncer = (p: CanvasPattern) => unknown;
let syncer: PatternSyncer | null = null;

/** The app registers the server writer here so this module stays free of api calls. */
export function registerCanvasPatternSync(fn: PatternSyncer | null): void {
  syncer = fn;
}

/**
 * Stores and applies a choice. Returns the syncer's promise when one is registered, so a
 * caller that wants to report a failed save can; others may ignore it (rejections are caught).
 */
export function setCanvasPattern(
  p: CanvasPattern,
  { sync = true }: { sync?: boolean } = {},
): Promise<unknown> | undefined {
  try {
    localStorage.setItem(KEY, p);
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(EVENT));
  if (sync && syncer) {
    try {
      const r = syncer(p);
      if (r && typeof (r as Promise<unknown>).then === "function") {
        const pr = r as Promise<unknown>;
        pr.catch(() => {});
        return pr;
      }
    } catch (e) {
      return Promise.reject(e);
    }
  }
  return undefined;
}

/** Applies the server's stored choice when it is valid and differs from the local one. */
export async function syncCanvasPatternFromServer(
  fetcher: () => Promise<{ canvas_pattern?: string }>,
): Promise<void> {
  try {
    const { canvas_pattern } = await fetcher();
    if (isCanvasPattern(canvas_pattern) && canvas_pattern !== getCanvasPattern()) {
      setCanvasPattern(canvas_pattern, { sync: false });
    }
  } catch {
    /* keep the local choice */
  }
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

export function useCanvasPattern(): CanvasPattern {
  return useSyncExternalStore(subscribe, getCanvasPattern, () => "theme" as CanvasPattern);
}

export function resolvePattern(choice: CanvasPattern, theme: Pick<Theme, "pattern">): ResolvedPattern {
  return choice === "theme" ? theme.pattern : choice;
}

/** The pattern the canvas draws now: the override, else the active theme's. */
export function useResolvedPattern(): ResolvedPattern {
  const choice = useCanvasPattern();
  const theme = resolveTheme(useThemeChoice());
  return resolvePattern(choice, theme);
}

/** Props for xyflow's `<Background>`; null means draw none (the flat canvas colour shows). */
export function backgroundProps(p: ResolvedPattern): BackgroundProps | null {
  const color = "var(--canvas-pattern-color)";
  switch (p) {
    case "dots":
      return { variant: "dots" as BackgroundVariant, gap: 16, size: 1, color };
    case "grid":
      return { variant: "lines" as BackgroundVariant, gap: 16, lineWidth: 0.5, color };
    case "lines":
      return { variant: "lines" as BackgroundVariant, gap: 64, lineWidth: 1, color };
    default:
      return null;
  }
}
