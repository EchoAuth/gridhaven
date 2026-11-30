import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTheme, setTheme } from "./theme";

function mockMatchMedia(dark: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});
afterEach(() => vi.unstubAllGlobals());

describe("theme", () => {
  it("sets and persists a light theme, and reads it back", () => {
    setTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("gridhaven.theme")).toBe("light");
    expect(getTheme()).toBe("light");
  });

  it("follows matchMedia for system", () => {
    mockMatchMedia(true);
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    mockMatchMedia(false);
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("defaults to system", () => {
    expect(getTheme()).toBe("system");
  });
});
