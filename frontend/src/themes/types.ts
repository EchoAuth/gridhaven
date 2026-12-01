export const REQUIRED_TOKENS = [
  "g-main", "g-alt", "g-sunk", "ink", "muted", "line",
  "action", "action-hover", "action-ink",
  "ok", "warn", "down", "unknown", "danger", "danger-ink",
  "canvas-bg", "canvas-pattern-color",
  "face-bg", "face-edge", "face-ink", "face-muted",
  "link-ethernet", "link-wifi", "link-vlan", "link-virtual",
  "zone-fill", "zone-edge", "zone-ink",
  "selection", "shadow", "degraded",
  "type-router", "type-switch", "type-server", "type-vm", "type-container",
  "type-service", "type-nas", "type-iot", "type-ap",
] as const;

export type TokenName = (typeof REQUIRED_TOKENS)[number];

/** Token name (without the leading `--`) to a `#rrggbb` or `#rrggbbaa` colour. */
export type ThemeTokens = Record<TokenName, string>;

export type ThemeId =
  | "graphite"
  | "paper"
  | "blueprint"
  | "phosphor"
  | "dusk"
  | "slate-contrast"
  | "ink";

export interface Theme {
  id: ThemeId;
  name: string;
  scheme: "dark" | "light";
  pattern: "dots" | "grid" | "lines" | "none";
  fonts: { ui: string; mono: string };
  tokens: ThemeTokens;
  minContrast: 4.5 | 7;
}

export const FONT_UI = '"Geist Variable", system-ui, sans-serif';
export const FONT_MONO = '"Geist Mono Variable", ui-monospace, monospace';
