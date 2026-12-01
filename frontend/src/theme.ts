import { useSyncExternalStore, type CSSProperties } from "react";
import {
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  THEMES,
  getThemeById,
  type Theme,
  type ThemeId,
} from "./themes";

export type ThemeChoice = ThemeId | "system";

const KEY = "gridhaven.theme";
const CSS_KEY = "gridhaven.theme.css";
const DARK_QUERY = "(prefers-color-scheme: dark)";

let mql: MediaQueryList | null = null;
let mqlHandler: (() => void) | null = null;

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(DARK_QUERY).matches;
}

/** Stored choice; anything unknown or unreadable falls back to "system". */
export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark") return DEFAULT_DARK;
    if (v === "light") return DEFAULT_LIGHT;
    if (v === "system") return "system";
    const t = getThemeById(v);
    if (t) return t.id;
  } catch {
    /* storage unavailable */
  }
  return "system";
}

export function resolveTheme(choice: ThemeChoice = getTheme()): Theme {
  const id = choice === "system" ? (systemPrefersDark() ? DEFAULT_DARK : DEFAULT_LIGHT) : choice;
  return getThemeById(id) ?? THEMES[0];
}

export const THEME_CHOICES: ThemeChoice[] = ["system", ...THEMES.map((t) => t.id)];

const THEME_EVENT = "gridhaven:theme";

type ThemeSyncer = (choice: ThemeChoice) => unknown;
let syncer: ThemeSyncer | null = null;

/** The app registers the server writer here so this module stays free of api imports. */
export function registerThemeSync(fn: ThemeSyncer | null): void {
  syncer = fn;
}

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return typeof v === "string" && (THEME_CHOICES as string[]).includes(v);
}

export function setTheme(choice: ThemeChoice, { sync = true }: { sync?: boolean } = {}): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* storage unavailable */
  }
  applyTheme();
  window.dispatchEvent(new Event(THEME_EVENT));
  if (sync && syncer) {
    try {
      const r = syncer(choice);
      if (r && typeof (r as Promise<unknown>).catch === "function") (r as Promise<unknown>).catch(() => {});
    } catch {
      /* the syncer reports its own failures */
    }
  }
}

/** Applies the server's stored theme when it is valid and differs from the local one. */
export async function syncThemeFromServer(
  fetcher: () => Promise<{ theme: string }>,
): Promise<void> {
  try {
    const { theme } = await fetcher();
    if (isThemeChoice(theme) && theme !== getTheme()) setTheme(theme, { sync: false });
  } catch {
    /* keep the local choice */
  }
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(THEME_EVENT, cb);
  return () => window.removeEventListener(THEME_EVENT, cb);
}

export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, getTheme, () => "system" as ThemeChoice);
}

function themeEntries(t: Theme): [string, string][] {
  return [
    ...Object.entries(t.tokens),
    ["font-ui", t.fonts.ui],
    ["font-mono", t.fonts.mono],
    ["canvas-pattern", t.pattern],
  ];
}

/** The `:root{...}` rule for a theme. The leading comment is read by the boot script in index.html. */
export function themeCss(t: Theme): string {
  const vars = themeEntries(t).map(([k, v]) => `--${k}:${v}`);
  return `/*${t.id}:${t.scheme}*/:root{color-scheme:${t.scheme};${vars.join(";")}}`;
}

/** The same tokens as an inline style object, for scoped previews. */
export function themeVars(t: Theme): CSSProperties {
  const style: Record<string, string> = {};
  for (const [k, v] of themeEntries(t)) style[`--${k}`] = v;
  style.colorScheme = t.scheme;
  return style as CSSProperties;
}

function watchSystem(on: boolean): void {
  if (mql && mqlHandler) {
    mql.removeEventListener("change", mqlHandler);
    mql = null;
    mqlHandler = null;
  }
  if (on && typeof window.matchMedia === "function") {
    mql = window.matchMedia(DARK_QUERY);
    mqlHandler = () => applyTheme();
    mql.addEventListener?.("change", mqlHandler);
  }
}

export function applyTheme(): Theme {
  const choice = getTheme();
  const theme = resolveTheme(choice);
  const css = themeCss(theme);
  let el = document.getElementById("gh-theme");
  if (!el) {
    el = document.createElement("style");
    el.id = "gh-theme";
    document.head.appendChild(el);
  }
  el.textContent = css;
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.dataset.scheme = theme.scheme;
  root.style.colorScheme = theme.scheme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme.tokens["g-main"]);
  try {
    localStorage.setItem(CSS_KEY, css);
  } catch {
    /* storage unavailable */
  }
  watchSystem(choice === "system");
  return theme;
}
