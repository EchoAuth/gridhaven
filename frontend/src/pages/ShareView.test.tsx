import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getShareKey } from "../api/client";
import { routes } from "../routes";
import { mockApi, status } from "../test/mockApi";

class FakeEventSource {
  static urls: string[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    FakeEventSource.urls.push(url);
  }
  addEventListener() {}
  close() {}
}

beforeEach(() => {
  localStorage.clear();
  FakeEventSource.urls = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const anon = status({ authenticated: false, username: null });

function mount(path: string, share: boolean, extra?: (url: string) => unknown) {
  const calls = mockApi((url, init) => {
    if (url.startsWith("/api/auth/status")) {
      const key = (init.headers as Record<string, string>)["X-Share-Key"];
      return { body: { ...anon, share: share && key === "good" } };
    }
    if (url === "/api/canvases")
      return {
        body: [
          { id: 1, name: "Home lab", description: "", is_default: true, node_count: 3, link_count: 2 },
        ],
      };
    if (url === "/api/pages") return { body: [{ id: 1, slug: "runbook", title: "Runbook", node_id: null, updated_at: "2024-01-01T00:00:00Z" }] };
    const e = extra?.(url);
    return e === undefined ? undefined : { body: e };
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return { router, calls };
}

const FORBIDDEN = /^(Save layout|Add device|New node|New canvas|Delete|Edit|New page|Run now)$/;


describe("ShareView", () => {
  it("sends X-Share-Key on every request and lists canvases read-only", async () => {
    const { calls, router } = mount("/share/good/canvas", true);
    expect(await screen.findByText("Home lab")).toBeTruthy();
    expect(screen.getByText("Read-only")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/share/good/canvas");
    for (const c of calls) expect(c.headers["X-Share-Key"]).toBe("good");
    expect(screen.queryByRole("button", { name: FORBIDDEN })).toBeNull();
    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const hrefs = [...nav.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/share/good/canvas", "/share/good/docs"]);
    expect(screen.getByRole("link", { name: "Home lab" }).getAttribute("href")).toBe("/share/good/canvas/1");
  });

  it("renders docs with share-prefixed links and no create controls", async () => {
    mount("/share/good/docs", true);
    const link = await screen.findByRole("link", { name: /Runbook/ });
    expect(link.getAttribute("href")).toBe("/share/good/docs/runbook");
    expect(screen.queryByRole("button", { name: FORBIDDEN })).toBeNull();
  });

  it("opens a docs page in preview with no editing controls", async () => {
    mount("/share/good/docs/runbook", true, (url) =>
      url === "/api/pages/by-slug/runbook"
        ? { id: 1, slug: "runbook", title: "Runbook", body_md: "Hello [[Other]]", rev: 2, node_id: null, updated_at: "2024-01-01T00:00:00Z", links: [], backlinks: [] }
        : undefined,
    );
    expect(await screen.findByText(/Hello/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Page title" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Markdown body" })).toBeNull();
    expect(screen.queryByRole("button", { name: FORBIDDEN })).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
  });

  it("opens the event stream with the share key", async () => {
    mount("/share/good/canvas/1", true, (url) =>
      url === "/api/canvases/1"
        ? { id: 1, name: "Home lab", description: "", is_default: true, node_count: 0, link_count: 0, zones: [], nodes: [], links: [], viewport: { x: 0, y: 0, zoom: 1 } }
        : undefined,
    );
    await waitFor(() => expect(FakeEventSource.urls).toContain("/api/events?share=good"));
    expect(screen.queryByRole("button", { name: FORBIDDEN })).toBeNull();
  });

  it("shows the invalid-link state for a bad key", async () => {
    mount("/share/bad/canvas", false);
    expect(await screen.findByText("This share link is invalid or was disabled")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
  });

  it("shows a network error with Retry", async () => {
    let fail = true;
    mockApi((url) => {
      if (url.startsWith("/api/auth/status")) return fail ? { status: 500, body: { detail: "Server down" } } : { body: { ...anon, share: true } };
      return undefined;
    });
    const router = createMemoryRouter(routes, { initialEntries: ["/share/good/canvas"] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText("Server down")).toBeTruthy();
    fail = false;
    screen.getByRole("button", { name: "Retry" }).click();
    expect(await screen.findByText("Read-only")).toBeTruthy();
  });

  it("clears the share key when the view unmounts", async () => {
    mount("/share/good/canvas", true);
    await screen.findByText("Home lab");
    expect(getShareKey()).toBe("good");
    cleanup();
    expect(getShareKey()).toBeNull();
  });
});
