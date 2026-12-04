import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import Models from "./Models";
import { ApiError, api } from "../api/client";
import type { DeviceModelSummary } from "../api/types";
import { clearModelCache } from "../models/useModel";
import { poe24, udm } from "../models/panelLayout.fixtures";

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
      { path: "/models/:slug/edit", element: <p>editor page</p> },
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

  it("keeps spec filters in the URL, survives a reload, and Clear resets them", async () => {
    vi.spyOn(api.models, "facets").mockResolvedValue({
      vendors: ["Lenovo", "Ubiquiti"],
      families: ["ThinkCentre Tiny"],
      form_factors: ["tiny", "micro"],
    });
    const list = vi.spyOn(api.models, "list").mockResolvedValue([{ ...sw, ram_max_gb: 64 }]);
    const router = renderAt("/models");
    expect(await screen.findByLabelText("max RAM 64 GB")).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Form factor"), { target: { value: "tiny" } });
    fireEvent.change(screen.getByLabelText("RAM max at least"), { target: { value: "64" } });
    fireEvent.click(screen.getByRole("button", { name: '2.5" bay' }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith({ form_factor: "tiny", ram_min_gb: 64, bay_25: true }),
    );
    expect(router.state.location.search).toBe("?form=tiny&ram=64&bay25=1");

    cleanup();
    renderAt("/models?form=tiny&ram=64&bay25=1");
    expect((await screen.findByLabelText("Form factor")) as HTMLSelectElement).toHaveProperty("value", "tiny");
    expect(screen.getByRole("button", { name: '2.5" bay' }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({}));
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("says no models match these filters and offers Clear filters", async () => {
    vi.spyOn(api.models, "facets").mockRejectedValue(new Error("down"));
    const list = vi.spyOn(api.models, "list").mockResolvedValue([]);
    const router = renderAt("/models?nic=1");
    expect(await screen.findByText("No models match these filters")).toBeTruthy();
    expect(screen.getByRole("button", { name: "2.5G+ NIC" }).getAttribute("aria-pressed")).toBe("true");
    list.mockResolvedValue([sw]);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("CRS326")).toBeTruthy();
    expect(router.state.location.search).toBe("");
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

  it("shows the Hardware specs card on the detail page when the model has specs", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    vi.spyOn(api.models, "get").mockResolvedValue({
      ...poe24,
      vendor: "Mikrotik",
      name: "CRS326",
      specs: { form_factor: "rack_switch", release_year: 2020, verified: true },
    });
    renderAt("/models/sw-24");
    expect(await screen.findByRole("heading", { name: "Hardware specs" })).toBeTruthy();
    expect(screen.getByText("Rack switch")).toBeTruthy();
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

  it("Clone to edit asks for a slug and opens the editor on the copy", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    vi.spyOn(api.models, "get").mockResolvedValue({ ...poe24, vendor: "Mikrotik", name: "CRS326" });
    const clone = vi.spyOn(api.models, "clone").mockResolvedValue({ ...poe24, slug: "sw-24-custom", builtin: false });
    const router = renderAt("/models/sw-24");
    fireEvent.click(await screen.findByRole("button", { name: "Clone to edit" }));
    const dialog = screen.getByRole("dialog", { name: "Clone to edit" });
    expect((screen.getByLabelText("New slug") as HTMLInputElement).value).toBe("sw-24-custom");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Lab switch" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Clone" }));
    await waitFor(() => expect(clone).toHaveBeenCalledWith("sw-24", { slug: "sw-24-custom", name: "Lab switch" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/models/sw-24-custom/edit"));
  });

  it("a user model offers Edit, Export YAML and Delete; a built-in has no Edit or Delete", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([gw]);
    vi.spyOn(api.models, "get").mockResolvedValue({ ...udm, builtin: false });
    renderAt("/models/udm");
    expect((await screen.findByRole("link", { name: "Edit" })).getAttribute("href")).toBe("/models/udm/edit");
    expect(screen.getByRole("button", { name: "Export YAML" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clone to edit" })).toBeNull();
    cleanup();
    clearModelCache();
    vi.spyOn(api.models, "get").mockResolvedValue({ ...poe24, builtin: true });
    renderAt("/models/sw-24");
    expect(await screen.findByRole("button", { name: "Export YAML" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("Export YAML calls the yaml endpoint and downloads the text", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    vi.spyOn(api.models, "get").mockResolvedValue({ ...poe24, vendor: "Mikrotik", name: "CRS326" });
    const exp = vi.spyOn(api.models, "exportYaml").mockResolvedValue("slug: sw-24\n");
    const create = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderAt("/models/sw-24");
    fireEvent.click(await screen.findByRole("button", { name: "Export YAML" }));
    await waitFor(() => expect(exp).toHaveBeenCalledWith("sw-24"));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(create).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("Delete shows the 409 message when nodes use the model", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([gw]);
    vi.spyOn(api.models, "get").mockResolvedValue({ ...udm, builtin: false });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(api.models, "remove").mockRejectedValue(new ApiError(409, "2 node(s) use this model", null, null));
    renderAt("/models/udm");
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(await screen.findByText("2 node(s) use this model")).toBeTruthy();
  });

  it("Import YAML reveals Overwrite only after a 409, then imports with it", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    const imp = vi
      .spyOn(api.models, "importYaml")
      .mockRejectedValueOnce(new ApiError(409, "Slug 'x-box' is already taken", null, null));
    const router = renderAt("/models");
    await screen.findByText("CRS326");
    fireEvent.click(screen.getByRole("button", { name: "Import YAML" }));
    expect(screen.getByRole("dialog", { name: "Import YAML" })).toBeTruthy();
    expect(screen.queryByLabelText(/Overwrite/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Model YAML"), { target: { value: "slug: x-box" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText("Slug 'x-box' is already taken")).toBeTruthy();
    expect(imp).toHaveBeenLastCalledWith({ yaml: "slug: x-box", overwrite: false });
    const box = screen.getByLabelText(/Overwrite/) as HTMLInputElement;
    fireEvent.click(box);
    imp.mockResolvedValue({ ...poe24, slug: "x-box", builtin: false });
    fireEvent.click(screen.getByRole("button", { name: "Overwrite" }));
    await waitFor(() => expect(imp).toHaveBeenLastCalledWith({ yaml: "slug: x-box", overwrite: true }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/models/x-box"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens Import YAML when the palette navigates with the import token", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue([sw]);
    const router = createMemoryRouter([{ path: "/models", element: <Models /> }], {
      initialEntries: [{ pathname: "/models", state: { importYaml: 1 } }],
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByRole("dialog", { name: "Import YAML" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
