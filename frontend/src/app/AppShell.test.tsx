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
  it("has twenty nav links with the active one marked", async () => {
    await mount("/docs");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const links = nav.querySelectorAll("a");
    expect(links.length).toBe(20);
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

  it("replaces the toggle with a theme menu", async () => {
    await mount("/settings");
    expect(screen.queryByRole("button", { name: /Switch to (dark|light) theme/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Theme" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Dusk/ }));
    expect(document.documentElement.dataset.theme).toBe("dusk");
  });

  it("lists eight theme commands in the palette and applies one", async () => {
    await mount("/settings");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "theme:" } });
    expect(screen.getAllByRole("option").filter((o) => /theme: /.test(o.textContent ?? ""))).toHaveLength(8);
    fireEvent.click(screen.getByRole("option", { name: /theme: Ink/ }));
    expect(document.documentElement.dataset.theme).toBe("ink");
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

  it("offers Settings: Appearance in the palette", async () => {
    const { router } = await mount("/canvas");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Settings: Appearance/ }));
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("offers Services commands in the palette", async () => {
    const { router } = await mount("/docs");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to Services/ }));
    expect(router.state.location.pathname).toBe("/services");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Services: only down/ }));
    expect(router.state.location.pathname).toBe("/services");
    expect(router.state.location.search).toBe("?down=1");
  });

  it("shows Health in the sidebar and offers Health commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "Health" }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to Health/ }));
    expect(router.state.location.pathname).toBe("/health");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Health: problems only/ }));
    expect(router.state.location.search).toBe("?problems=1");
  });

  it("shows Racks in the sidebar and offers Racks commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "Racks" }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to Racks/ }));
    expect(router.state.location.pathname).toBe("/racks");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /New rack/ }));
    expect(router.state.location.search).toBe("?new=1");
  });

  it("shows Floor plans in the sidebar and offers Floor plans commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "Floor plans" }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to Floor plans/ }));
    expect(router.state.location.pathname).toBe("/floor-plans");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /New floor plan/ }));
    expect(router.state.location.search).toBe("?new=1");
  });

  it("shows IP addresses in the sidebar and offers its commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "IP addresses" }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to IP addresses/ }));
    expect(router.state.location.pathname).toBe("/ip");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /New subnet/ }));
    expect(router.state.location.search).toBe("?new=subnet");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Import DHCP leases/ }));
    expect(router.state.location.search).toBe("?import=1");
  });

  it("shows Domains and Exposure in the sidebar and offers their commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "Domains" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Exposure" }).length).toBeGreaterThan(0);
    const run = async (name: RegExp) => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
    };
    await run(/Go to Domains/);
    expect(router.state.location.pathname).toBe("/domains");
    await run(/New domain/);
    expect(router.state.location.pathname + router.state.location.search).toBe("/domains?new=1");
    await run(/Go to Exposure/);
    expect(router.state.location.pathname).toBe("/exposure");
    await run(/New exposure/);
    expect(router.state.location.search).toBe("?new=1");
    await run(/Import tunnel ingress/);
    expect(router.state.location.pathname + router.state.location.search).toBe("/exposure?import=1");
  });

  it("shows Backups, Power and Updates in the sidebar and offers their commands", async () => {
    const { router } = await mount("/docs");
    for (const name of ["Backups", "Power", "Updates"])
      expect(screen.getAllByRole("link", { name }).length).toBeGreaterThan(0);
    const run = async (name: RegExp) => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
      return router.state.location.pathname + router.state.location.search;
    };
    expect(await run(/Go to Backups/)).toBe("/backups");
    expect(await run(/New backup job/)).toBe("/backups?new=1");
    expect(await run(/Backups: problems only/)).toBe("/backups?problems=1");
    expect(await run(/Go to Power/)).toBe("/power");
    expect(await run(/New UPS/)).toBe("/power?new=1");
    expect(await run(/Go to Updates/)).toBe("/updates");
    expect(await run(/Updates: security only/)).toBe("/updates?security=1");
  });

  it("shows Configs and Logs in the sidebar and offers their commands", async () => {
    const { router } = await mount("/docs");
    for (const name of ["Configs", "Logs"])
      expect(screen.getAllByRole("link", { name }).length).toBeGreaterThan(0);
    const run = async (name: RegExp) => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
      return router.state.location.pathname + router.state.location.search;
    };
    expect(await run(/Go to Configs/)).toBe("/configs");
    expect(await run(/New config snapshot/)).toBe("/configs?new=1");
    expect(await run(/Go to Logs/)).toBe("/logs");
    expect(await run(/Logs: errors only/)).toBe("/logs?severity=3");
  });

  it("shows Media in the sidebar after Logs and offers its commands", async () => {
    const { router } = await mount("/docs");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const labels = [...nav.querySelectorAll("a")].map((a) => a.textContent);
    expect(labels.indexOf("Media")).toBe(labels.indexOf("Logs") + 1);
    const run = async (name: RegExp) => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
      return router.state.location.pathname + router.state.location.search;
    };
    expect(await run(/Go to Media/)).toBe("/media");
    expect(await run(/Upload media/)).toBe("/media?upload=1");
  });

  it("shows Alerts in the sidebar and offers Alerts commands", async () => {
    const { router } = await mount("/docs");
    expect(screen.getAllByRole("link", { name: "Alerts" }).length).toBeGreaterThan(0);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Go to Alerts/ }));
    expect(router.state.location.pathname).toBe("/alerts");
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.click(await screen.findByRole("option", { name: /Alerts: add target/ }));
    expect(router.state.location.search).toBe("?new-target=1");
  });
});
