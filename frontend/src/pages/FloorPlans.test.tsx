import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import FloorPlans from "./FloorPlans";
import { api } from "../api/client";
import { pin, plan } from "../floorplans/fixtures";
import type { FloorPlan } from "../api/types";
import { mockApi, type Handler } from "../test/mockApi";
import { expectNoA11yViolations } from "../test/a11y";
import { ReadOnlyContext } from "../auth/readOnly";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const canvases = [{ id: 2, name: "Lab" }];
const nodes = [
  { id: 10, label: "nas-01", type: "nas" },
  { id: 11, label: "web-02", type: "server" },
];

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

function setup(entry: string, handler: Handler, readOnly = false) {
  const calls = mockApi((url, init) => {
    const r = handler(url, init);
    if (r) return r;
    if (url === "/api/canvases") return { body: canvases };
    if (url === "/api/canvases/2/nodes") return { body: nodes };
    if (url.startsWith("/api/racks?")) return { body: [] };
    return undefined;
  });
  const out = render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/floor-plans" element={<FloorPlans />} />
          <Route path="/floor-plans/:id" element={<FloorPlans />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return { ...out, calls };
}

const one = (over: Partial<FloorPlan> = {}) => plan([pin({ id: 3 })], over);
const detail = (p: FloorPlan = one()): Handler => (url) => (url === "/api/floor-plans/1" ? { body: p } : undefined);

describe("Floor plans list", () => {
  it("shows the loading skeleton", () => {
    setup("/floor-plans", (url) => (url.startsWith("/api/floor-plans?") ? { body: [] } : undefined));
    expect(screen.getAllByRole("status")[0].textContent).toBe("Loading floor plans");
  });

  it("shows the empty state and opens the create form", async () => {
    setup("/floor-plans", (url) => (url.startsWith("/api/floor-plans?") ? { body: [] } : undefined));
    expect(await screen.findByText("No floor plans on this canvas")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "New floor plan" })[1]);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/floor-plans", (url) => {
      if (!url.startsWith("/api/floor-plans?")) return undefined;
      return fail ? { status: 500, body: { detail: "boom" } } : { body: [one()] };
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Ground floor")).toBeTruthy();
  });

  it("renders a row with pins, image state and date", async () => {
    setup("/floor-plans", (url) =>
      url.startsWith("/api/floor-plans?") ? { body: [one(), plan([], { id: 2, name: "Attic", has_image: false })] } : undefined,
    );
    const link = await screen.findByRole("link", { name: /Ground floor/ });
    expect(link.getAttribute("href")).toBe("/floor-plans/1");
    expect(link.textContent).toContain("1 pin");
    expect(link.textContent).toContain("Image");
    expect(link.textContent).toContain("2026-01-02");
    expect(screen.getByRole("link", { name: /Attic/ }).textContent).toContain("No image");
  });

  it("creates a plan and opens it", async () => {
    const { calls } = setup("/floor-plans?new=1", (url, init) => {
      if (url.startsWith("/api/floor-plans?")) return { body: [] };
      if (url === "/api/floor-plans" && init.method === "POST") return { body: plan([], { id: 9, name: "Roof" }) };
      if (url === "/api/floor-plans/9") return { body: plan([], { id: 9, name: "Roof" }) };
      return undefined;
    });
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Roof" } });
    fireEvent.click(screen.getByRole("button", { name: "Create floor plan" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/floor-plans/9"));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ canvas_id: 2, name: "Roof", notes: "" });
  });

  it("requires a name", async () => {
    setup("/floor-plans?new=1", () => undefined);
    fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Create floor plan" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Name is required");
  });
});

describe("Floor plan detail", () => {
  it("shows the 404 state", async () => {
    setup("/floor-plans/1", (url) => (url === "/api/floor-plans/1" ? { status: 404, body: { detail: "nope" } } : undefined));
    expect(await screen.findByRole("heading", { name: "Floor plan not found" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to floor plans" }).getAttribute("href")).toBe("/floor-plans");
  });

  it("shows a drop zone when there is no image and uploads a file", async () => {
    const upload = vi.spyOn(api, "uploadFloorPlanImage").mockResolvedValue(one());
    setup("/floor-plans/1", detail(plan([], { has_image: false, image_url: null })));
    const input = await screen.findByLabelText(/Upload a PNG, JPEG or SVG/);
    expect(screen.queryByRole("img")).toBeNull();
    const file = new File(["x"], "plan.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(upload).toHaveBeenCalledWith(1, file));
  });

  it("rejects an upload above 10 MB without calling the api", async () => {
    const upload = vi.spyOn(api, "uploadFloorPlanImage");
    setup("/floor-plans/1", detail());
    const input = await screen.findByLabelText("Upload image");
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect((await screen.findByRole("alert")).textContent).toContain("larger than 10 MB");
    expect(upload).not.toHaveBeenCalled();
  });

  it("lists unpinned devices and Place creates a centred pin", async () => {
    const { calls } = setup("/floor-plans/1", (url, init) => {
      if (url === "/api/floor-plans/1/pins" && init.method === "POST") return { body: pin({ id: 4, node_id: 11 }) };
      return detail()(url, init);
    });
    await screen.findByRole("button", { name: "nas-01, up" });
    expect(screen.queryByRole("button", { name: "Place nas-01" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Place web-02" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/pins"))?.body).toEqual({ node_id: 11, x: 0.5, y: 0.5 }),
    );
  });

  it("saves ArrowRight on a selected pin once on keyup", async () => {
    const { calls } = setup("/floor-plans/1", (url, init) => {
      if (url === "/api/floor-pins/3" && init.method === "PATCH") return { body: pin({ id: 3, x: 0.26 }) };
      return detail()(url, init);
    });
    const btn = await screen.findByRole("button", { name: "nas-01, up" });
    fireEvent.click(btn);
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    fireEvent.keyUp(btn, { key: "ArrowRight" });
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ x: 0.27, y: 0.5 });
  });

  it("saves a single step as x plus 0.01", async () => {
    const { calls } = setup("/floor-plans/1", (url, init) =>
      url === "/api/floor-pins/3" && init.method === "PATCH" ? { body: pin({ id: 3 }) } : detail()(url, init),
    );
    const btn = await screen.findByRole("button", { name: "nas-01, up" });
    fireEvent.keyDown(btn, { key: "ArrowRight" });
    fireEvent.keyUp(btn, { key: "ArrowRight" });
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ x: 0.26, y: 0.5 }));
  });

  it("shows a 409 detail in the banner and refetches", async () => {
    const { calls } = setup("/floor-plans/1", (url, init) => {
      if (url === "/api/floor-plans/1/pins" && init.method === "POST")
        return { status: 409, body: { detail: "That device already has a pin on this plan" } };
      return detail()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Place web-02" }));
    expect((await screen.findByRole("alert")).textContent).toContain("That device already has a pin on this plan");
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url === "/api/floor-plans/1").length).toBeGreaterThan(1));
  });

  it("removes a pin after confirming", async () => {
    const { calls } = setup("/floor-plans/1", (url, init) =>
      url === "/api/floor-pins/3" && init.method === "DELETE" ? { status: 204 } : detail()(url, init),
    );
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, up" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove pin" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(dialog.querySelector(".btn--primary") as HTMLElement);
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/floor-pins/3")).toBe(true));
  });

  it("has no a11y violations with a pin selected", async () => {
    const { container } = setup("/floor-plans/1", detail());
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, up" }));
    await screen.findByRole("group", { name: "Actions for nas-01" });
    await expectNoA11yViolations(container);
  });

  it("hides every mutating control in read-only mode", async () => {
    const { container } = setup("/floor-plans/1", detail(), true);
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, up" }));
    expect(await screen.findByRole("link", { name: "Open on map" })).toBeTruthy();
    for (const name of [/Upload/, /Remove/, /Edit/, /Delete/, /Place/, /New floor plan/]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(container.querySelector("input[type=file]")).toBeNull();
    expect(container.querySelector("[draggable=true]")).toBeNull();
    expect(screen.queryByLabelText("Not on this plan")).toBeNull();
  });
});
