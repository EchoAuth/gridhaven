import { describe, expect, it } from "vitest";
import { composite, contrastRatio } from "./contrast";
import { THEMES, getThemeById } from "./index";
import { REQUIRED_TOKENS, type Theme } from "./types";

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

/** Returns one message per failing pair. */
export function checkTheme(t: Theme): string[] {
  const k = t.tokens;
  const fails: string[] = [];
  const check = (name: string, fg: string, bg: string, min: number) => {
    const r = contrastRatio(fg, bg);
    if (r < min) fails.push(`${t.id}: ${name} is ${r.toFixed(2)}:1, needs ${min}:1`);
  };
  const m = t.minContrast;
  for (const bg of ["g-main", "g-alt", "g-sunk"] as const) {
    check(`ink on ${bg}`, k.ink, k[bg], m);
    check(`muted on ${bg}`, k.muted, k[bg], m);
  }
  check("action-ink on action", k["action-ink"], k.action, m);
  check("danger-ink on danger", k["danger-ink"], k.danger, m);
  check("face-ink on face-bg", k["face-ink"], k["face-bg"], m);
  check("face-muted on face-bg", k["face-muted"], k["face-bg"], m);
  const zone = composite(k["zone-fill"], k["canvas-bg"]);
  const toHex = (c: { r: number; g: number; b: number }) =>
    "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  check("zone-ink on zone-fill", k["zone-ink"], toHex(zone), m);
  for (const s of ["ok", "warn", "degraded", "down", "unknown"] as const) {
    check(`${s} on g-main`, k[s], k["g-main"], m);
    check(`${s} on face-bg`, k[s], k["face-bg"], m);
  }
  for (const l of ["link-ethernet", "link-wifi", "link-vlan", "link-virtual"] as const) {
    check(`${l} on canvas-bg`, k[l], k["canvas-bg"], 3);
  }
  return fails;
}

describe("theme registry", () => {
  it("has the seven themes in order with unique ids", () => {
    const ids = THEMES.map((t) => t.id);
    expect(ids).toEqual(["graphite", "paper", "blueprint", "phosphor", "dusk", "slate-contrast", "ink"]);
    expect(new Set(ids).size).toBe(7);
    expect(getThemeById("dusk")?.name).toBe("Dusk");
    expect(getThemeById("nope")).toBeUndefined();
  });

  it.each(THEMES.map((t) => [t.id, t] as const))("%s defines every token as hex", (_id, t) => {
    for (const name of REQUIRED_TOKENS) {
      expect(t.tokens[name], `${t.id} ${name}`).toMatch(HEX);
    }
  });

  it.each(THEMES.map((t) => [t.id, t] as const))("%s meets its contrast floor", (_id, t) => {
    expect(checkTheme(t)).toEqual([]);
  });

  it("keeps ink greys only and phosphor on mono", () => {
    const ink = getThemeById("ink")!;
    for (const v of Object.values(ink.tokens)) {
      const [r, g, b] = [v.slice(1, 3), v.slice(3, 5), v.slice(5, 7)];
      expect(r === g && g === b, v).toBe(true);
    }
    expect(getThemeById("phosphor")!.fonts.ui).toContain("Mono");
  });
});

describe("contrastRatio", () => {
  it("is 21 for black on white", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 2);
  });

  it("composites alpha over the background", () => {
    expect(contrastRatio("#00000000", "#ffffff")).toBeCloseTo(1, 2);
  });

  it("flags a deliberately bad theme", () => {
    const base = getThemeById("graphite")!;
    const bad: Theme = { ...base, id: "ink", tokens: { ...base.tokens, ink: "#222a2a" } };
    const fails = checkTheme(bad);
    expect(fails.length).toBeGreaterThan(0);
    expect(fails[0]).toMatch(/ink: ink on g-main is \d+\.\d\d:1/);
  });
});
