import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import Models from "./Models";
import { api } from "../api/client";
import type { DeviceModelSummary } from "../api/types";
import { clearModelCache } from "../models/useModel";
import { poe24 } from "../models/panelLayout.fixtures";

const sw: DeviceModelSummary = {
  slug: "sw-24",
  vendor: "Mikrotik",
  name: "CRS326",
  kind: "switch",
  height_u: 1,
  port_count: 26,
  builtin: true,
};
const gw: DeviceModelSummary = {
  slug: "udm",
  vendor: "Ubiquiti",
  name: "UDM-Pro",
  kind: "firewall",
  height_u: 1,
  port_count: 11,
  builtin: false,
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/models", element: <Models /> },
      { path: "/models/:slug", element: <Models /> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  clearModelCache();
  cleanup();
  vi.restoreAllMocks();
});

describe("Models page", () => {
  it("lists models with kind, port count and the Built-in tag, and prompts for a selection", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw, gw]);
    renderAt("/models");
    expect(screen.getByRole("status", { name: "Loading models" }).children).toHaveLength(6);
    expect(await screen.findByText("CRS326")).toBeTruthy();
    expect(screen.getByText("UDM-Pro")).toBeTruthy();
    expect(screen.getAllByText("Built-in")).toHaveLength(1);
    expect(screen.getByLabelText("26 ports")).toBeTruthy();
    expect(screen.getByText("Select a model to see its front panel")).toBeTruthy();
  });

  it("filters by kind through the API", async () => {
    const list = vi.spyOn(api.models, "list").mockResolvedValue([sw, gw]);
    renderAt("/models");
    await screen.findByText("CRS326");
    list.mockResolvedValue([gw]);
    fireEvent.click(screen.getByRole("button", { name: "Firewalls" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ kind: "firewall" }));
    await waitFor(() => expect(screen.queryByText("CRS326")).toBeNull());
    expect(screen.getByRole("button", { name: "Firewalls" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows the empty search state and Clear filters resets it", async () => {
    const list = vi.spyOn(api.models, "list").mockResolvedValue([]);
    renderAt("/models?q=zzz");
    expect(await screen.findByText('No models match "zzz"')).toBeTruthy();
    list.mockResolvedValue([sw]);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("CRS326")).toBeTruthy();
    expect((screen.getByLabelText("Search models") as HTMLInputElement).value).toBe("");
  });

  it("shows the detail for /models/:slug: panel, groups table and port count", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    vi.spyOn(api.models, "get").mockResolvedValue({ ...poe24, vendor: "Mikrotik", name: "CRS326" });
    renderAt("/models/sw-24");
    expect(await screen.findByRole("heading", { name: "Mikrotik CRS326" })).toBeTruthy();
    expect(document.querySelector("svg.front-panel__svg")).not.toBeNull();
    expect(screen.getByRole("columnheader", { name: "Numbering" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getAllByText("26").length).toBeGreaterThan(0);
  });

  it("shows a list error with Retry", async () => {
    const list = vi.spyOn(api.models, "list").mockRejectedValueOnce(new Error("offline"));
    renderAt("/models");
    expect(await screen.findByText("offline")).toBeTruthy();
    list.mockResolvedValue([sw]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("CRS326")).toBeTruthy();
  });

  it("shows a detail error with Retry", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    const get = vi.spyOn(api.models, "get").mockRejectedValueOnce(new Error("gone"));
    renderAt("/models/sw-24");
    expect(await screen.findByText("gone")).toBeTruthy();
    get.mockResolvedValue({ ...poe24, vendor: "Mikrotik", name: "CRS326" });
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    expect(await screen.findByRole("heading", { name: "Mikrotik CRS326" })).toBeTruthy();
  });
});
