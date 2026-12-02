import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Power from "./Power";
import { ups } from "../ops/fixtures";
import { setupOps } from "../ops/testSetup";
import type { Handler } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup = (entry: string, handler: Handler, readOnly = false) =>
  setupOps("/power", Power, entry, handler, readOnly);

const list =
  (rows: unknown[] = [ups()]): Handler =>
  (url) =>
    url.startsWith("/api/ups?") ? { body: rows } : undefined;

describe("Power", () => {
  it("shows loading, then the empty state", async () => {
    setup("/power", list([]));
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading UPS devices");
    expect(await screen.findByText("No UPS on this canvas")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add UPS" }).length).toBe(1);
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/power", (url, init) => {
      if (url.startsWith("/api/ups?") && fail) return { status: 500, body: { detail: "boom" } };
      return list()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("ups-main")).toBeTruthy();
  });

  it("shows On battery as text and the summary", async () => {
    setup(
      "/power",
      list([
        ups(),
        ups({ id: 2, name: "ups-lab", state: "on_battery", on_battery: true, runtime_s: 3900, load_pct: null }),
        ups({ id: 3, name: "ups-old", state: "warn", observed_at: null }),
      ]),
    );
    const row = (await screen.findByText("ups-lab")).closest("tr")!;
    expect(within(row).getByText("On battery")).toBeTruthy();
    expect(within(row).getByText("1 h 5 min")).toBeTruthy();
    expect(row.getAttribute("data-tone")).toBe("critical");
    expect(screen.getByText("3 UPS, 1 on battery, 1 warning")).toBeTruthy();
    expect(screen.getByText("Never")).toBeTruthy();
    expect(screen.getAllByText("34 %").length).toBeGreaterThan(0);
  });

  it("blocks a load of 101 client-side", async () => {
    const { calls } = setup("/power?new=1", list());
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "ups-new" } });
    fireEvent.change(screen.getByLabelText("Load in %"), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Create UPS" }));
    expect(await screen.findByText("Load must be between 0 and 100")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("creates a UPS with node_id", async () => {
    const { calls } = setup("/power?new=1", (url, init) => {
      if (init.method === "POST") return { status: 201, body: ups({ id: 9 }) };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "ups-new" } });
    fireEvent.click(screen.getByRole("button", { name: "Create UPS" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/ups")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ node_id: 10, name: "ups-new", warn_runtime_s: 600 });
  });

  it("edits through updateUps and shows API detail", async () => {
    let fail = true;
    const { calls } = setup("/power", (url, init) => {
      if (init.method === "PATCH")
        return fail ? { status: 422, body: { detail: "Runtime too large" } } : { body: ups() };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit ups-main" }));
    fireEvent.change(screen.getByLabelText("Battery in %"), { target: { value: "80" } });
    fireEvent.click(screen.getByRole("button", { name: "Save UPS" }));
    expect(await screen.findByText("Runtime too large")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Save UPS" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").length).toBe(2));
    const patch = calls.filter((c) => c.method === "PATCH")[1];
    expect(patch.url).toBe("/api/ups/1");
    expect(patch.body).toMatchObject({ battery_pct: 80, name: "ups-main" });
  });

  it("deletes after confirming", async () => {
    const { calls } = setup("/power", (url, init) => {
      if (init.method === "DELETE") return { status: 204 };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete ups-main" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete UPS" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/ups/1")).toBe(true));
  });

  it("renders no mutating controls in share mode", async () => {
    setup("/power?new=1", list(), true);
    await screen.findByText("ups-main");
    expect(screen.queryByRole("button", { name: /Add|Edit|Delete/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
