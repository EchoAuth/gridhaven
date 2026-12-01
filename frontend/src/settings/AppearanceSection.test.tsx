import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { ReadOnlyContext } from "../auth/readOnly";
import { expectNoA11yViolations } from "../test/a11y";
import { registerCanvasPatternSync } from "../canvas/canvasPattern";
import { registerLinkStyleSync } from "../canvas/linkStyle";
import { registerThemeSync } from "../theme";
import { THEMES } from "../themes";
import AppearanceSection from "./AppearanceSection";

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.getElementById("gh-theme")?.remove();
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  cleanup();
  registerThemeSync(null);
  registerCanvasPatternSync(null);
  registerLinkStyleSync(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const radios = () => within(screen.getByRole("radiogroup", { name: "Theme" })).getAllByRole("radio");
const bgRadios = () => within(screen.getByRole("radiogroup", { name: "Canvas background" })).getAllByRole("radio");

describe("AppearanceSection", () => {
  it("renders System plus every theme with roving tabindex", () => {
    render(<AppearanceSection />);
    const r = radios();
    expect(r).toHaveLength(8);
    expect(r.map((b) => within(b).getByText(/^[A-Z]/, { selector: ".theme-card__name" }).textContent)).toEqual([
      "System",
      ...THEMES.map((t) => t.name),
    ]);
    expect(r[0].getAttribute("aria-checked")).toBe("true");
    expect(r.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1, -1]);
  });

  it("applies and syncs a clicked theme", () => {
    const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "dusk", canvas_pattern: "theme", link_style: "curved" });
    registerThemeSync((c) => api.settings.putUi({ theme: c }));
    render(<AppearanceSection />);
    fireEvent.click(screen.getByRole("radio", { name: /Dusk/ }));
    expect(localStorage.getItem("gridhaven.theme")).toBe("dusk");
    expect(document.documentElement.dataset.theme).toBe("dusk");
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith({ theme: "dusk" });
  });

  it("moves with the arrow keys, Home and End, wrapping", () => {
    render(<AppearanceSection />);
    fireEvent.keyDown(radios()[0], { key: "ArrowRight" });
    expect(localStorage.getItem("gridhaven.theme")).toBe("graphite");
    expect(document.activeElement).toBe(radios()[1]);
    fireEvent.keyDown(document.activeElement as Element, { key: "End" });
    expect(localStorage.getItem("gridhaven.theme")).toBe("ink");
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowRight" });
    expect(localStorage.getItem("gridhaven.theme")).toBe("system");
    expect(radios()[0].getAttribute("aria-checked")).toBe("true");
  });

  it("scopes each preview to its theme and uses the real components", () => {
    const { container } = render(<AppearanceSection />);
    const previews = [...container.querySelectorAll<HTMLElement>(".theme-grid > button > .theme-preview")];
    expect(previews).toHaveLength(THEMES.length);
    previews.forEach((p, i) => {
      expect(p.style.getPropertyValue("--g-main")).toBe(THEMES[i].tokens["g-main"]);
      expect(p.querySelector(".faceplate")).toBeTruthy();
      expect(p.querySelector(".flow-zone")).toBeTruthy();
    });
  });

  it("is inert in the read-only view", () => {
    render(
      <ReadOnlyContext.Provider value={{ readOnly: true, base: "/share/k" }}>
        <AppearanceSection />
      </ReadOnlyContext.Provider>,
    );
    fireEvent.click(screen.getByRole("radio", { name: /Dusk/ }));
    expect(localStorage.getItem("gridhaven.theme")).toBeNull();
    expect(screen.getByText("Theme changes are disabled in the read-only view.")).toBeTruthy();
  });

  describe("canvas background", () => {
    it("renders five options, the first showing the resolved theme pattern", () => {
      render(<AppearanceSection />);
      const r = bgRadios();
      expect(r).toHaveLength(5);
      expect(r[0].textContent).toBe("Theme default (dots)");
      expect(r.slice(1).map((b) => b.textContent)).toEqual(["Dots", "Grid", "Lines", "None"]);
      expect(r[0].getAttribute("aria-checked")).toBe("true");
      expect(r.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1]);
      expect(r[2].querySelector(".bg-swatch")?.getAttribute("data-pattern")).toBe("grid");
    });

    it("moves with ArrowRight, Home and End and saves the choice", () => {
      const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "system", canvas_pattern: "dots", link_style: "curved" });
      registerCanvasPatternSync((p) => api.settings.putUi({ canvas_pattern: p }));
      render(<AppearanceSection />);
      fireEvent.keyDown(bgRadios()[0], { key: "ArrowRight" });
      expect(put).toHaveBeenCalledWith({ canvas_pattern: "dots" });
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBe("dots");
      expect(document.activeElement).toBe(bgRadios()[1]);
      fireEvent.keyDown(document.activeElement as Element, { key: "End" });
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBe("none");
      fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBe("theme");
    });

    it("reverts and offers a retry when saving fails", async () => {
      const put = vi.spyOn(api.settings, "putUi").mockRejectedValueOnce(new Error("down"));
      registerCanvasPatternSync((p) => api.settings.putUi({ canvas_pattern: p }));
      render(<AppearanceSection />);
      fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
      expect((await screen.findByRole("alert")).textContent).toContain("Could not save background, retry");
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBe("theme");
      expect(bgRadios()[0].getAttribute("aria-checked")).toBe("true");
      put.mockResolvedValue({ theme: "system", canvas_pattern: "grid", link_style: "curved" });
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(put).toHaveBeenLastCalledWith({ canvas_pattern: "grid" });
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBe("grid");
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    });

    it("is inert in the read-only view", () => {
      const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "system", canvas_pattern: "none", link_style: "curved" });
      registerCanvasPatternSync((p) => api.settings.putUi({ canvas_pattern: p }));
      render(
        <ReadOnlyContext.Provider value={{ readOnly: true, base: "/share/k" }}>
          <AppearanceSection />
        </ReadOnlyContext.Provider>,
      );
      expect(screen.getByRole("radiogroup", { name: "Canvas background" }).getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(screen.getByRole("radio", { name: "None" }));
      expect(put).not.toHaveBeenCalled();
      expect(localStorage.getItem("gridhaven.canvasPattern")).toBeNull();
    });
  });

  describe("link style", () => {
    const styleRadios = () => within(screen.getByRole("radiogroup", { name: "Link style" })).getAllByRole("radio");

    it("saves Orthogonal and moves with arrow keys", () => {
      const put = vi
        .spyOn(api.settings, "putUi")
        .mockResolvedValue({ theme: "system", canvas_pattern: "theme", link_style: "orthogonal" });
      registerLinkStyleSync((s) => api.settings.putUi({ link_style: s }));
      render(<AppearanceSection />);
      expect(styleRadios().map((b) => b.textContent)).toEqual(["Curved", "Orthogonal"]);
      fireEvent.click(screen.getByRole("radio", { name: "Orthogonal" }));
      expect(put).toHaveBeenCalledWith({ link_style: "orthogonal" });
      expect(styleRadios()[1].getAttribute("aria-checked")).toBe("true");
      fireEvent.keyDown(styleRadios()[1], { key: "ArrowLeft" });
      expect(localStorage.getItem("gridhaven.linkStyle")).toBe("curved");
      expect(document.activeElement).toBe(styleRadios()[0]);
    });

    it("reverts and shows an error when the save fails", async () => {
      vi.spyOn(api.settings, "putUi").mockRejectedValueOnce(new Error("down"));
      registerLinkStyleSync((s) => api.settings.putUi({ link_style: s }));
      render(<AppearanceSection />);
      fireEvent.click(screen.getByRole("radio", { name: "Orthogonal" }));
      expect((await screen.findByRole("alert")).textContent).toContain("Could not save link style");
      expect(localStorage.getItem("gridhaven.linkStyle")).toBe("curved");
      expect(styleRadios()[0].getAttribute("aria-checked")).toBe("true");
    });
  });

  it("has no a11y violations", async () => {
    const { container } = render(<AppearanceSection />);
    await expectNoA11yViolations(container);
  });
});
