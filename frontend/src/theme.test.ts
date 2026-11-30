import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { getTheme, resolveTheme, setTheme } from "./theme";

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
