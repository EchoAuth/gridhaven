import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { ReadOnlyContext } from "../auth/readOnly";
import ThemeSwitcher from "./ThemeSwitcher";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Theme" }));

describe("ThemeSwitcher", () => {
  it("opens a menu of eight radio items with the current one checked", () => {
    render(<ThemeSwitcher />);
    const btn = screen.getByRole("button", { name: "Theme" });
    expect(btn.getAttribute("aria-haspopup")).toBe("menu");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    openMenu();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    const items = screen.getAllByRole("menuitemradio");
    expect(items).toHaveLength(8);
    expect(items[0].textContent).toContain("System");
    expect(items.filter((i) => i.getAttribute("aria-checked") === "true")).toHaveLength(1);
    expect(items[0].getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(items[0]);
  });

  it("moves focus with arrows, Home and End", () => {
    render(<ThemeSwitcher />);
    openMenu();
    const items = screen.getAllByRole("menuitemradio");
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items[7]);
    fireEvent.keyDown(menu, { key: "Home" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "End" });
    expect(document.activeElement).toBe(items[7]);
  });

  it("closes on Escape and returns focus to the button", () => {
    render(<ThemeSwitcher />);
    openMenu();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Theme" }));
  });

  it("closes on a click outside", () => {
    render(<ThemeSwitcher />);
    openMenu();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("applies a choice at once and saves it", async () => {
    const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "dusk", canvas_pattern: "theme", link_style: "curved" });
    render(<ThemeSwitcher />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Dusk/ }));
    expect(document.documentElement.dataset.theme).toBe("dusk");
    expect(put).toHaveBeenCalledWith({ theme: "dusk" });
    expect(screen.getByRole("menuitemradio", { name: /Dusk/ }).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(screen.queryByText("Not saved to server")).toBeNull());
  });

  it("keeps the local choice and shows a note for 4 s when saving fails", async () => {
    vi.spyOn(api.settings, "putUi").mockRejectedValue(new Error("down"));
    render(<ThemeSwitcher />);
    openMenu();
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitemradio", { name: /Ink/ }));
      await Promise.resolve();
    });
    expect(document.documentElement.dataset.theme).toBe("ink");
    expect(screen.getByText("Not saved to server")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.queryByText("Not saved to server")).toBeNull();
  });

  it("does not save in a read-only view", () => {
    const put = vi.spyOn(api.settings, "putUi").mockResolvedValue({ theme: "ink", canvas_pattern: "theme", link_style: "curved" });
    render(
      <ReadOnlyContext.Provider value={{ readOnly: true, base: "/share/k" }}>
        <ThemeSwitcher />
      </ReadOnlyContext.Provider>,
    );
    openMenu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Ink/ }));
    expect(document.documentElement.dataset.theme).toBe("ink");
    expect(put).not.toHaveBeenCalled();
  });
});
