import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import Racks from "./Racks";
import { rack as makeRack, unit } from "../racks/fixtures";
import type { Rack } from "../api/types";
import { mockApi, type Handler } from "../test/mockApi";
import { expectNoA11yViolations } from "../test/a11y";
import { ReadOnlyContext } from "../auth/readOnly";

afterEach(cleanup);

const canvases = [{ id: 2, name: "Lab" }];
const nodes = [
  { id: 10, label: "nas-01" },
  { id: 11, label: "web-02" },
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
    return undefined;
  });
  const out = render(
    <ReadOnlyContext.Provider value={{ readOnly, base: "" }}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/racks" element={<Racks />} />
          <Route path="/racks/:id" element={<Racks />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </ReadOnlyContext.Provider>,
  );
  return { ...out, calls };
}

const full = (over: Partial<Rack> = {}): Rack => ({
  ...makeRack([unit({ id: 5, position_u: 2, height_u: 1, node_id: 10, node_label: "nas-01", power_draw_w: 80 })], 6),
  name: "R1",
  location: "Closet",
  used_u: 1,
  free_u: 5,
  power_budget_w: 500,
  power_draw_w: 80,
  ...over,
});

describe("Racks list", () => {
  it("shows the loading skeleton", () => {
    setup("/racks", (url) => (url.startsWith("/api/racks?") ? { body: [] } : undefined));
    expect(screen.getAllByRole("status")[0].textContent).toBe("Loading racks");
  });

  it("shows the empty state with a New rack button", async () => {
    setup("/racks", (url) => (url.startsWith("/api/racks?") ? { body: [] } : undefined));
    await screen.findByText("No racks on this canvas");
    expect(screen.getAllByRole("button", { name: "New rack" }).length).toBeGreaterThan(0);
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/racks", (url) => {
      if (!url.startsWith("/api/racks?")) return undefined;
      return fail ? { status: 500, body: { detail: "boom" } } : { body: [full()] };
    });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText("R1");
  });

  it("renders used U, draw/budget and Over budget", async () => {
    const over = full({ id: 3, name: "R2", power_draw_w: 600, power_over_budget: true });
    const { container } = setup("/racks", (url) => (url.startsWith("/api/racks?") ? { body: [full(), over] } : undefined));
    await screen.findByText("R1");
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("1/6 U")).toBeTruthy();
    expect(within(rows[0]).getByText("80 / 500 W")).toBeTruthy();
    expect(within(rows[0]).queryByText("Over budget")).toBeNull();
    expect(within(rows[1]).getByText("Over budget")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("creates a rack and opens it", async () => {
    const created = full({ id: 9, name: "New" });
    const { calls } = setup("/racks", (url, init) => {
      if (url === "/api/racks" && init.method === "POST") return { body: created };
      if (url.startsWith("/api/racks?")) return { body: [] };
      if (url === "/api/racks/9") return { body: created };
      return undefined;
    });
    await screen.findByText("No racks on this canvas");
    fireEvent.click(screen.getAllByRole("button", { name: "New rack" })[0]);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Create rack" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/racks/9"));
    const post = calls.find((c) => c.method === "POST" && c.url === "/api/racks");
    expect(post?.body).toMatchObject({ canvas_id: 2, name: "New", height_u: 42 });
  });

  it("opens the form from ?new=1 and hides it when read-only", async () => {
    const get = (url: string) => (url.startsWith("/api/racks?") ? { body: [] } : undefined);
    setup("/racks?new=1", get);
    await screen.findByRole("dialog", { name: "New rack" });
    cleanup();
    setup("/racks?new=1", get, true);
    await screen.findByText("No racks on this canvas");
    expect(screen.queryByRole("button", { name: "New rack" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Rack detail", () => {
  function detail(extra: Handler = () => undefined, r: Rack = full()) {
    return setup("/racks/1", (url, init) => {
      const x = extra(url, init);
      if (x) return x;
      if (url === "/api/racks/1" && (init.method ?? "GET") === "GET") return { body: r };
      if (url.startsWith("/api/racks?")) return { body: [r] };
      return undefined;
    });
  }

  it("shows Rack not found on 404", async () => {
    setup("/racks/7", (url) => (url === "/api/racks/7" ? { status: 404, body: { detail: "Rack not found" } } : undefined));
    await screen.findByRole("heading", { name: "Rack not found" });
    expect(screen.getByRole("link", { name: "Back to racks" }).getAttribute("href")).toBe("/racks");
  });

  it("renders the elevation and power bar", async () => {
    const { container } = detail();
    await screen.findByRole("button", { name: "nas-01, 1U at U2" });
    expect(screen.getByText("80 W of 500 W")).toBeTruthy();
    expect(screen.getByRole("progressbar")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("mounts at an empty U", async () => {
    const { calls } = detail((url, init) =>
      url === "/api/racks/1/units" && init.method === "POST" ? { body: unit({ id: 6, node_id: 11, position_u: 4 }) } : undefined,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mount at U4" }));
    await screen.findByRole("option", { name: "web-02" });
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Mount device" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/racks/1/units")).toBe(true));
    expect(calls.find((c) => c.url === "/api/racks/1/units")?.body).toEqual({ node_id: 11, position_u: 4, face: "front" });
  });

  it("shows a 422 detail inline in the mount form", async () => {
    detail((url, init) =>
      url === "/api/racks/1/units" && init.method === "POST"
        ? { status: 422, body: { detail: "Position overlaps another device" } }
        : undefined,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mount at U4" }));
    await screen.findByRole("option", { name: "web-02" });
    fireEvent.click(screen.getByRole("button", { name: "Mount device" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Position overlaps another device");
  });

  it("moves a selected unit up with ArrowUp", async () => {
    const { calls } = detail((url, init) =>
      url === "/api/racks/1/units/5" && init.method === "PATCH" ? { body: unit({ id: 5, position_u: 3 }) } : undefined,
    );
    const btn = await screen.findByRole("button", { name: "nas-01, 1U at U2" });
    fireEvent.click(btn);
    fireEvent.keyDown(btn, { key: "ArrowUp" });
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ position_u: 3 });
  });

  it("shows the server reason as a banner and refetches when a move fails", async () => {
    const { calls } = detail((url, init) =>
      url === "/api/racks/1/units/5" && init.method === "PATCH" ? { status: 409, body: { detail: "U3 is occupied" } } : undefined,
    );
    const btn = await screen.findByRole("button", { name: "nas-01, 1U at U2" });
    fireEvent.click(btn);
    fireEvent.keyDown(btn, { key: "ArrowUp" });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("U3 is occupied");
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/racks/1" && c.method === "GET").length).toBeGreaterThan(1));
  });

  it("unmounts after confirmation", async () => {
    const { calls } = detail((url, init) =>
      url === "/api/racks/1/units/5" && init.method === "DELETE" ? { status: 204, body: null } : undefined,
    );
    fireEvent.click(await screen.findByRole("button", { name: "nas-01, 1U at U2" }));
    fireEvent.click(screen.getByRole("button", { name: "Unmount" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    const dialog = await screen.findByRole("dialog", { name: "Unmount device" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Unmount device" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/racks/1/units/5")).toBe(true));
  });

  it("switches to the rear face", async () => {
    detail();
    await screen.findByRole("button", { name: "nas-01, 1U at U2" });
    fireEvent.click(screen.getByRole("button", { name: "Rear" }));
    expect(screen.queryByRole("button", { name: "nas-01, 1U at U2" })).toBeNull();
    expect(screen.getByText("Pick a U to mount a device")).toBeTruthy();
  });

  it("hides mutating controls when read-only", async () => {
    setup(
      "/racks/1",
      (url) => (url === "/api/racks/1" ? { body: full() } : undefined),
      true,
    );
    await screen.findByRole("button", { name: "nas-01, 1U at U2" });
    expect(screen.queryByRole("button", { name: /Edit rack|Delete rack/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Mount at/ })).toBeNull();
  });
});
