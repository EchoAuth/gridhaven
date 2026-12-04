import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import { api } from "../api/client";
import * as client from "../api/client";
import type { Canvas, DeviceModel, Node } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";
import AddDeviceDialog from "./AddDeviceDialog";
import { mk, grp } from "./panelLayout.fixtures";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    putNodeSpecs: vi.fn(),
    api: { canvases: { list: vi.fn() }, nodes: { create: vi.fn() } },
  };
});

const canvas = (id: number, name: string): Canvas => ({
  id,
  name,
  description: "",
  is_default: id === 1,
  layout_saved: true,
  viewport: { x: 0, y: 0, zoom: 1 },
  node_count: 0,
  link_count: 0,
  created_at: "",
  updated_at: "",
});

const model: DeviceModel = {
  ...mk("m920q", [grp({ id: "lan", type: "rj45", count: 1 })], { vendor: "Lenovo", name: "M920q", kind: "mini_pc" }),
  specs: {
    cpu_options: [{ name: "Core i5-8500T", cores: 6, threads: 6 }],
    ram: { slots: 2, max_gb: 64 },
  },
};

function mount(m: DeviceModel = model) {
  const router = createMemoryRouter(
    [
      { path: "/models/:slug", element: <AddDeviceDialog model={m} onClose={() => {}} /> },
      { path: "/canvas/:id", element: <p>canvas page</p> },
      { path: "/", element: <p>home</p> },
    ],
    { initialEntries: ["/models/m920q"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const created = { id: 42 } as Node;

beforeEach(() => {
  vi.mocked(api.canvases.list).mockResolvedValue([canvas(1, "Lab")]);
  vi.mocked(api.nodes.create).mockResolvedValue(created);
  vi.mocked(client.putNodeSpecs).mockResolvedValue({} as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AddDeviceDialog", () => {
  it("creates the node, PUTs specs with the only CPU and navigates with ?node=", async () => {
    const router = mount();
    await screen.findByLabelText("Canvas");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Lenovo M920q");
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("server");
    expect((screen.getByLabelText("CPU") as HTMLSelectElement).value).toBe("0");
    fireEvent.change(screen.getByLabelText("RAM installed (GB)"), { target: { value: "32" } });
    fireEvent.click(screen.getByRole("button", { name: "Create device" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/canvas/1"));
    expect(router.state.location.search).toBe("?node=42");
    expect(api.nodes.create).toHaveBeenCalledWith(1, { type: "server", label: "Lenovo M920q", model_slug: "m920q" });
    expect(client.putNodeSpecs).toHaveBeenCalledWith(42, {
      cpu_model: "Core i5-8500T",
      cpu_cores: 6,
      cpu_threads: 6,
      ram_installed_gb: 32,
      ram_slots_total: 2,
    });
  });

  it("still navigates when the specs PUT fails", async () => {
    vi.mocked(client.putNodeSpecs).mockRejectedValue(new Error("nope"));
    const router = mount();
    await screen.findByLabelText("Canvas");
    fireEvent.click(screen.getByRole("button", { name: "Create device" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/canvas/1"));
    expect(router.state.location.search).toBe("?node=42");
    expect(router.state.location.state).toEqual({ notice: "Device created, specs not saved" });
  });

  it("sends only values that exist", async () => {
    mount({ ...model, specs: { cpu_options: [{ name: "A" }, { name: "B" }] } });
    await screen.findByLabelText("Canvas");
    expect((screen.getByLabelText("CPU") as HTMLSelectElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Create device" }));
    await waitFor(() => expect(api.nodes.create).toHaveBeenCalled());
    expect(client.putNodeSpecs).not.toHaveBeenCalled();
  });

  it("shows loading, then an error with Retry", async () => {
    vi.mocked(api.canvases.list).mockRejectedValueOnce(new Error("offline"));
    mount();
    expect(screen.getByRole("status", { name: "Loading canvases" })).toBeTruthy();
    expect(await screen.findByText("offline")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByLabelText("Canvas")).toBeTruthy();
  });

  it("asks for a canvas first when there are none", async () => {
    vi.mocked(api.canvases.list).mockResolvedValue([]);
    mount();
    expect(await screen.findByText("Create a canvas first")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to canvases" }).getAttribute("href")).toBe("/");
    await expectNoA11yViolations();
  });

  it("disables Submit while busy and has no a11y violations", async () => {
    vi.mocked(api.nodes.create).mockReturnValue(new Promise(() => {}));
    mount();
    await screen.findByLabelText("Canvas");
    await expectNoA11yViolations();
    fireEvent.click(screen.getByRole("button", { name: "Create device" }));
    const btn = await screen.findByRole("button", { name: "Creating" });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });
});
