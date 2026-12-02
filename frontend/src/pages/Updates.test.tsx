import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Updates from "./Updates";
import { pendingUpdate, updateSummary } from "../ops/fixtures";
import { setupOps } from "../ops/testSetup";
import type { Handler } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup = (entry: string, handler: Handler, readOnly = false) =>
  setupOps("/updates", Updates, entry, handler, readOnly);

const sums = [
  updateSummary(),
  updateSummary({ node_id: 11, node_label: "pve", total: 1, security_count: 0, state: "pending" }),
];

const data =
  (rows: unknown[] = [pendingUpdate(), pendingUpdate({ id: 2, node_id: 11, node_label: "pve", package: "curl" })], summary = sums): Handler =>
  (url) => {
    if (url.startsWith("/api/updates/summary")) return { body: summary };
    if (url.startsWith("/api/updates?")) return { body: rows };
    return undefined;
  };

describe("Updates", () => {
  it("shows loading, then the empty state", async () => {
    setup("/updates", data([], []));
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading pending updates");
    expect(await screen.findByText("No pending updates on this canvas")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add update" }).length).toBe(1);
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/updates", (url, init) => {
      if (url.startsWith("/api/updates?") && fail) return { status: 500, body: { detail: "boom" } };
      return data()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("openssl")).toBeTruthy();
  });

  it("shows the summary table with text states and the security chip", async () => {
    setup("/updates", data([pendingUpdate({ security: true })]));
    const row = (await screen.findByRole("button", { name: "Filter packages to nas" })).closest("tr")!;
    expect(within(row).getByText("Security")).toBeTruthy();
    expect(row.getAttribute("data-tone")).toBe("critical");
    expect(screen.getByText("3.0.11 → 3.0.13")).toBeTruthy();
    const pkg = screen.getByText("openssl").closest("tr")!;
    expect(within(pkg).getByText("Security")).toBeTruthy();
  });

  it("filters packages by node when a summary row is clicked, and clears", async () => {
    const { calls } = setup("/updates", data());
    await screen.findByText("curl");
    fireEvent.click(screen.getByRole("button", { name: "Filter packages to pve" }));
    await waitFor(() => expect(calls.some((c) => c.url.startsWith("/api/updates?") && c.url.includes("node_id=11"))).toBe(true));
    const clear = await screen.findByRole("button", { name: "Clear device filter: pve" });
    expect(clear.textContent).toContain("Device: pve");
    fireEvent.click(clear);
    await waitFor(() => expect(screen.queryByRole("button", { name: /Clear device filter/ })).toBeNull());
  });

  it("calls listUpdates with security when toggled", async () => {
    const { calls } = setup("/updates", (url, init) => {
      if (url.startsWith("/api/updates?") && url.includes("security=true")) return { body: [] };
      return data()(url, init);
    });
    await screen.findByText("curl");
    fireEvent.click(screen.getByRole("button", { name: "Security only" }));
    expect(await screen.findByText("Nothing to worry about")).toBeTruthy();
    expect(calls.some((c) => c.url.startsWith("/api/updates?") && c.url.includes("security=true"))).toBe(true);
  });

  it("creates an update with node_id", async () => {
    const { calls } = setup("/updates?new=1", (url, init) => {
      if (init.method === "POST") return { status: 201, body: pendingUpdate({ id: 9 }) };
      return data()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Create update" }));
    expect(await screen.findByText("Package is required")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Package"), { target: { value: "zlib" } });
    fireEvent.click(screen.getByLabelText("Security update"));
    fireEvent.click(screen.getByRole("button", { name: "Create update" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/updates")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ node_id: 10, package: "zlib", security: true });
  });

  it("shows a 409 detail inline and deletes after confirming", async () => {
    const { calls } = setup("/updates", (url, init) => {
      if (init.method === "PATCH") return { status: 409, body: { detail: "Update already exists" } };
      if (init.method === "DELETE") return { status: 204 };
      return data()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit openssl on nas" }));
    fireEvent.click(screen.getByRole("button", { name: "Save update" }));
    expect(await screen.findByText("Update already exists")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete openssl on nas" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete update" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/updates/1")).toBe(true));
  });

  it("renders no mutating controls in share mode", async () => {
    setup("/updates?new=1", data(), true);
    await screen.findByText("openssl");
    expect(screen.queryByRole("button", { name: /Add|Edit|Delete/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
