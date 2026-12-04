import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import ModelCompare from "./ModelCompare";
import Models from "./Models";
import { ApiError, api } from "../api/client";
import type { DeviceModel, DeviceModelSummary } from "../api/types";
import { mk } from "../models/compare.test";

const models: Record<string, DeviceModel> = {
  a: mk("a", { name: "M700", specs: { ram: { max_gb: 32 } } }),
  b: mk("b", { name: "M900", specs: { ram: { max_gb: 64 } } }),
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/models/compare", element: <ModelCompare /> },
      { path: "/models", element: <Models /> },
      { path: "/models/:slug", element: <Models /> },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  window.sessionStorage.clear();
  vi.spyOn(api.models, "get").mockImplementation((slug: string) =>
    models[slug] ? Promise.resolve(models[slug]) : Promise.reject(new ApiError(404, "Not found", null)),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ModelCompare", () => {
  it("renders a column per model and hides equal rows on demand", async () => {
    renderAt("/models/compare?slugs=a,b");
    await screen.findByRole("link", { name: /M700/ });
    expect(screen.getByRole("link", { name: /M900/ })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: /Vendor/ })).toBeTruthy();
    expect(screen.getByText("Differs")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Only differences" }));
    expect(screen.queryByRole("rowheader", { name: /Vendor/ })).toBeNull();
    expect(screen.getByRole("rowheader", { name: /Max RAM/ })).toBeTruthy();
  });

  it("remove updates the URL and one model left shows the empty state", async () => {
    const router = renderAt("/models/compare?slugs=a,b");
    fireEvent.click(await screen.findByRole("button", { name: "Remove M900 from comparison" }));
    await waitFor(() => expect(router.state.location.search).toBe("?slugs=a"));
    expect(screen.getByText("Pick two to four models to compare")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open catalog" })).toBeTruthy();
  });

  it("shows a missing slug while other columns render", async () => {
    renderAt("/models/compare?slugs=a,x");
    expect(await screen.findByText("Model x not found")).toBeTruthy();
    expect(screen.getByRole("link", { name: /M700/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove x from comparison" })).toBeTruthy();
  });

  it("alerts with a retry on other failures", async () => {
    (api.models.get as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("boom"));
    renderAt("/models/compare?slugs=a,b");
    expect((await screen.findByRole("alert")).textContent).toContain("a");
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("notes when more than four slugs are given", async () => {
    renderAt("/models/compare?slugs=a,b,c,d,e");
    expect(await screen.findByText("Showing the first 4 models")).toBeTruthy();
  });
});

describe("Models compare selection", () => {
  const summary = (slug: string): DeviceModelSummary => ({
    slug,
    vendor: "V",
    name: slug.toUpperCase(),
    kind: "switch",
    height_u: 1,
    port_count: 8,
    builtin: true,
  });

  it("enables the tray link at two and blocks a fifth", async () => {
    vi.spyOn(api.models, "list").mockResolvedValue(["a", "b", "c", "d", "e"].map(summary));
    renderAt("/models");
    const btn = async (n: string) => screen.findByRole("button", { name: `Compare V ${n}` });
    fireEvent.click(await btn("A"));
    expect(screen.queryByRole("link", { name: "Compare" })).toBeNull();
    fireEvent.click(await btn("B"));
    const link = screen.getByRole("link", { name: "Compare" });
    expect(link.getAttribute("href")).toBe("/models/compare?slugs=a,b");
    fireEvent.click(await btn("C"));
    fireEvent.click(await btn("D"));
    const e = (await btn("E")) as HTMLButtonElement;
    expect(e.disabled).toBe(true);
    expect(e.title).toBe("Up to 4 models");
  });
});
