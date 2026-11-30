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

export function setTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* storage unavailable */
  }
  applyTheme();
}

/** The `:root{...}` rule for a theme. The leading comment is read by the boot script in index.html. */
export function themeCss(t: Theme): string {
  const vars = Object.entries(t.tokens).map(([k, v]) => `--${k}:${v}`);
  vars.push(`--font-ui:${t.fonts.ui}`, `--font-mono:${t.fonts.mono}`, `--canvas-pattern:${t.pattern}`);
  return `/*${t.id}:${t.scheme}*/:root{color-scheme:${t.scheme};${vars.join(";")}}`;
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
