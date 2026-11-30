export type ThemeChoice = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

const KEY = "gridhaven.theme";

export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark" || v === "light" || v === "system") return v;
  } catch {
    /* storage unavailable */
  }
  return "system";
}

export function resolveTheme(t: ThemeChoice = getTheme()): ResolvedTheme {
  if (t !== "system") return t;
  const dark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  return dark ? "dark" : "light";
}

export function setTheme(t: ThemeChoice): void {
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* storage unavailable */
  }
  applyTheme();
}

export function applyTheme(): ResolvedTheme {
  const resolved = resolveTheme();
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--g-main").trim();
  if (meta && bg) meta.setAttribute("content", bg);
  return resolved;
}
