import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { ReadOnlyContext } from "../auth/readOnly";
import { expectNoA11yViolations } from "../test/a11y";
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const radios = () => screen.getAllByRole("radio");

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
    const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "dusk" });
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

  it("has no a11y violations", async () => {
    const { container } = render(<AppearanceSection />);
    await expectNoA11yViolations(container);
  });
});
