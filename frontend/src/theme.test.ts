import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import {
  THEME_CHOICES,
  getTheme,
  registerThemeSync,
  resolveTheme,
  setTheme,
  syncThemeFromServer,
  themeCss,
  themeVars,
} from "./theme";
import { THEMES } from "./themes";

function mockMatchMedia(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.scheme;
  document.getElementById("gh-theme")?.remove();
});
afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("sets and persists a theme, and reads it back", () => {
    setTheme("dusk");
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("dusk");
    expect(root.dataset.scheme).toBe("dark");
    expect(document.getElementById("gh-theme")?.textContent).toContain("--g-main:");
    expect(localStorage.getItem("gridhaven.theme")).toBe("dusk");
    expect(localStorage.getItem("gridhaven.theme.css")).toContain("--g-main:");
    expect(getTheme()).toBe("dusk");
  });

  it("reuses a single style element", () => {
    setTheme("paper");
    setTheme("blueprint");
    expect(document.querySelectorAll("#gh-theme")).toHaveLength(1);
    expect(document.documentElement.dataset.scheme).toBe("dark");
  });

  it("follows matchMedia for system", () => {
    mockMatchMedia(true);
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBe("graphite");
    mockMatchMedia(false);
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBe("paper");
  });

  it("defaults to system", () => {
    expect(getTheme()).toBe("system");
  });

  it("maps legacy values", () => {
    localStorage.setItem("gridhaven.theme", "light");
    expect(resolveTheme().id).toBe("paper");
    localStorage.setItem("gridhaven.theme", "dark");
    expect(resolveTheme().id).toBe("graphite");
  });

  it("falls back to system for an unknown id", () => {
    localStorage.setItem("gridhaven.theme", "neon");
    expect(getTheme()).toBe("system");
  });

  it("index.html carries the inline boot script", () => {
    expect(html).toContain("gridhaven.theme.css");
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("/src/main.tsx"));
  });
});

describe("theme sync", () => {
  afterEach(() => registerThemeSync(null));

  it("lists System first, then every theme", () => {
    expect(THEME_CHOICES).toHaveLength(8);
    expect(THEME_CHOICES[0]).toBe("system");
    expect(THEME_CHOICES[1]).toBe("graphite");
  });

  it("calls the registered syncer, unless sync is off", () => {
    const fn = vi.fn().mockResolvedValue({});
    registerThemeSync(fn);
    setTheme("ink");
    expect(fn).toHaveBeenCalledWith("ink");
    setTheme("paper", { sync: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("swallows syncer failures", async () => {
    registerThemeSync(() => Promise.reject(new Error("down")));
    setTheme("ink");
    await Promise.resolve();
    expect(getTheme()).toBe("ink");
  });

  it("emits a theme event", () => {
    const h = vi.fn();
    window.addEventListener("gridhaven:theme", h);
    setTheme("dusk");
    window.removeEventListener("gridhaven:theme", h);
    expect(h).toHaveBeenCalledTimes(1);
  });

  it("applies a differing server value without syncing back", async () => {
    const fn = vi.fn();
    registerThemeSync(fn);
    setTheme("paper", { sync: false });
    await syncThemeFromServer(() => Promise.resolve({ theme: "dusk" }));
    expect(getTheme()).toBe("dusk");
    expect(document.documentElement.dataset.theme).toBe("dusk");
    expect(fn).not.toHaveBeenCalled();
  });

  it("keeps the local choice on a server error or an invalid value", async () => {
    setTheme("paper", { sync: false });
    await syncThemeFromServer(() => Promise.reject(new Error("500")));
    expect(getTheme()).toBe("paper");
    await syncThemeFromServer(() => Promise.resolve({ theme: "neon" }));
    expect(getTheme()).toBe("paper");
  });
});

describe("themeCss and themeVars", () => {
  it("keeps the themeCss output stable", () => {
    expect(THEMES.map(themeCss)).toMatchSnapshot();
  });

  it("themeVars mirrors the same tokens", () => {
    for (const t of THEMES) {
      const v = themeVars(t) as Record<string, string>;
      expect(v["--g-main"]).toBe(t.tokens["g-main"]);
      expect(v["--font-ui"]).toBe(t.fonts.ui);
      expect(v["--font-mono"]).toBe(t.fonts.mono);
      expect(v.colorScheme).toBe(t.scheme);
    }
  });
});
