import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, onUnauthorized } from "../api/client";
import { mockApi, status } from "../test/mockApi";
import { routes } from "../routes";
import { safeNext } from "./paths";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
});

afterEach(() => {
  cleanup();
  onUnauthorized(null);
  vi.unstubAllGlobals();
});

function mount(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe("route guard", () => {
  it("shows a quiet line while the session is checked", () => {
    mockApi(() => ({ status: 200, body: status() }));
    mount("/canvas");
    expect(screen.getByText("Checking session")).toBeTruthy();
  });

  it("sends /canvas to /setup when setup is required", async () => {
    mockApi((url) => (url === "/api/auth/status" ? { body: status({ setup_required: true, authenticated: false }) } : undefined));
    const router = mount("/canvas");
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"));
    expect(await screen.findByLabelText("Confirm password")).toBeTruthy();
  });

  it("sends /docs to /login?next=%2Fdocs when unauthenticated", async () => {
    mockApi((url) => (url === "/api/auth/status" ? { body: status({ authenticated: false, username: null }) } : undefined));
    const router = mount("/docs");
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toBe("?next=%2Fdocs");
  });

  it("shows a retry when the status call fails", async () => {
    mockApi((url) => (url === "/api/auth/status" ? { status: 500, body: { detail: "boom" } } : undefined));
    mount("/canvas");
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("401 handling", () => {
  it("navigates to /login with next after a 401 from a non-auth call", async () => {
    let expired = false;
    mockApi((url) => {
      if (url === "/api/auth/status") return { body: status() };
      if (url === "/api/canvases" && expired) return { status: 401, body: { detail: "Not authenticated" } };
      return undefined;
    });
    const router = mount("/docs");
    await screen.findByRole("navigation", { name: "Primary" });
    expired = true;
    await expect(api.canvases.list()).rejects.toMatchObject({ status: 401 });
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toBe("?next=%2Fdocs");
  });
});

describe("log out", () => {
  it("posts to /auth/logout and ends on /login", async () => {
    const calls = mockApi((url) => (url === "/api/auth/status" ? { body: status() } : undefined));
    const router = mount("/canvas");
    expect(await screen.findByText("admin")).toBeTruthy();
    screen.getByRole("button", { name: "Log out" }).click();
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(router.state.location.search).toBe("");
    expect(calls.some((c) => c.method === "POST" && c.url === "/api/auth/logout")).toBe(true);
  });
});

describe("safeNext", () => {
  it("allows same-origin paths only", () => {
    expect(safeNext("/docs")).toBe("/docs");
    expect(safeNext("/docs/a?q=1")).toBe("/docs/a?q=1");
    expect(safeNext("https://evil.example")).toBe("/canvas");
    expect(safeNext("//evil.example")).toBe("/canvas");
    expect(safeNext("/\\evil.example")).toBe("/canvas");
    expect(safeNext("evil")).toBe("/canvas");
    expect(safeNext(null)).toBe("/canvas");
    expect(safeNext("/login")).toBe("/canvas");
  });
});
