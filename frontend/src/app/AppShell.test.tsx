import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../routes";

const AUTHED = { setup_required: false, authenticated: true, username: "admin", share: false };

async function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<RouterProvider router={router} />);
  await screen.findByRole("navigation", { name: "Primary" });
  return { ...view, router };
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
          Promise.resolve(
            url === "/api/meta"
              ? { app_name: "Gridhaven", version: "1.2.3" }
              : url === "/api/auth/status"
                ? { setup_required: false, authenticated: true, username: "admin", share: false }
                : [],
          ),
      }),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AppShell", () => {
  it("has five nav links with the active one marked", async () => {
    await mount("/docs");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const links = nav.querySelectorAll("a");
    expect(links.length).toBe(5);
    const active = nav.querySelector('[aria-current="page"]');
    expect(active?.textContent).toBe("Docs");
    expect(await screen.findByText("v1.2.3")).toBeTruthy();
  });

  it("keeps the shell rendered while a lazy page chunk loads", async () => {
    const router = createMemoryRouter(routes, { initialEntries: ["/canvas"] });
    render(<RouterProvider router={router} />);
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(nav).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Canvases" }) ?? screen.getByRole("status")).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 2, name: "Canvases" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBe(nav);
  });

  it("redirects / to the canvas", async () => {
    await mount("/");
    expect(await screen.findByRole("heading", { level: 2, name: "Canvases" })).toBeTruthy();
  });

  it("toggles the theme button label", async () => {
    await mount("/settings");
    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("graphite");
    fireEvent.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.dataset.theme).toBe("paper");
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeTruthy();
  });

  it("shows not-found with a way back", async () => {
    await mount("/nowhere");
    expect(screen.getByRole("link", { name: "Back to Canvas" })).toBeTruthy();
  });

  it("opens a canvas from the palette", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve({
          ok: true,
          status: 200,
          statusText: "",
          json: () =>
            Promise.resolve(
              url === "/api/meta"
                ? { app_name: "Gridhaven", version: "1.2.3" }
                : url === "/api/auth/status"
                  ? AUTHED
                  : url.endsWith("/api/canvases")
                  ? [{ id: 7, name: "Lab", created_at: "", updated_at: "" }]
                  : [],
            ),
        }),
      ),
    );
    const { router } = await mount("/settings");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(screen.getByText("Loading canvases")).toBeTruthy();
    const opt = await screen.findByRole("option", { name: /Open canvas: Lab/ });
    fireEvent.click(opt);
    expect(router.state.location.pathname).toBe("/canvas/7");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a muted notice when canvases fail to load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) =>
        url.endsWith("/api/canvases")
          ? Promise.reject(new Error("down"))
          : Promise.resolve({
              ok: true,
              status: 200,
              statusText: "",
              json: () => Promise.resolve(url === "/api/auth/status" ? AUTHED : {}),
            }),
      ),
    );
    await mount("/settings");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(await screen.findByText("Canvases unavailable")).toBeTruthy();
    expect(screen.queryByText("Loading canvases")).toBeNull();
    expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
  });

  it("runs Import from Proxmox from the palette and focuses the URL input", async () => {
    const { router } = await mount("/settings");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Import from Proxmox/ }));
    expect(router.state.location.pathname).toBe("/discovery");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("API URL")));
  });

  it("offers settings commands in the palette", async () => {
    const { router } = await mount("/canvas");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("option", { name: /Manage share link/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /Create API token/ }));
    expect(router.state.location.pathname).toBe("/settings");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Token name")));
  });
});
