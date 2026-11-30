import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../routes";

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        statusText: "",
        json: () =>
          Promise.resolve(url === "/api/meta" ? { app_name: "Gridhaven", version: "1.2.3" } : []),
      }),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AppShell", () => {
  it("has four nav links with the active one marked", async () => {
    mount("/docs");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const links = nav.querySelectorAll("a");
    expect(links.length).toBe(4);
    const active = nav.querySelector('[aria-current="page"]');
    expect(active?.textContent).toBe("Docs");
    expect(await screen.findByText("v1.2.3")).toBeTruthy();
  });

  it("redirects / to the canvas", async () => {
    mount("/");
    expect(await screen.findByRole("heading", { level: 2, name: "Canvases" })).toBeTruthy();
  });

  it("toggles the theme button label", () => {
    mount("/settings");
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeTruthy();
  });

  it("shows not-found with a way back", () => {
    mount("/nowhere");
    expect(screen.getByRole("link", { name: "Back to Canvas" })).toBeTruthy();
  });
});
