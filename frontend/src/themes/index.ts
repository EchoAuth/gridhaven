import { blueprint } from "./blueprint";
import { dusk } from "./dusk";
import { graphite } from "./graphite";
import { ink } from "./ink";
import { paper } from "./paper";
import { phosphor } from "./phosphor";
import { slateContrast } from "./slate-contrast";
import type { Theme, ThemeId } from "./types";

export type { Theme, ThemeId, ThemeTokens } from "./types";

export const THEMES: Theme[] = [graphite, paper, blueprint, phosphor, dusk, slateContrast, ink];

export const DEFAULT_DARK: ThemeId = "graphite";
export const DEFAULT_LIGHT: ThemeId = "paper";

export function getThemeById(id: string | null | undefined): Theme | undefined {
  return THEMES.find((t) => t.id === id);
}
