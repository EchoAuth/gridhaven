import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Backups from "./Backups";
import { backup } from "../ops/fixtures";
import { setupOps } from "../ops/testSetup";
import type { Handler } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const setup = (entry: string, handler: Handler, readOnly = false) =>
  setupOps("/backups", Backups, entry, handler, readOnly);

const list =
  (rows: unknown[] = [backup()]): Handler =>
  (url) =>
    url.startsWith("/api/backups?") ? { body: rows } : undefined;

describe("Backups", () => {
  it("shows the loading skeleton", () => {
    setup("/backups", list());
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading backup jobs");
  });

  it("shows the empty state with the add button and docs link", async () => {
    setup("/backups", list([]));
    expect(await screen.findByText("No backup jobs on this canvas")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add backup job" }).length).toBe(1);
    expect(screen.getByRole("link", { name: /API docs/ }).getAttribute("href")).toContain("docs/api.md");
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/backups", (url, init) => {
      if (url.startsWith("/api/backups?") && fail) return { status: 500, body: { detail: "boom" } };
      return list()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("nightly")).toBeTruthy();
  });

  it("shows Failed as text, links the device and summarises", async () => {
    setup(
      "/backups",
      list([
        backup(),
        backup({ id: 2, name: "weekly", node_id: 11, node_label: "pve-01", state: "failed", last_status: "failed" }),
        backup({ id: 3, name: "offsite", state: "warn", age_hours: 80 }),
      ]),
    );
    const row = (await screen.findByText("weekly")).closest("tr")!;
    expect(within(row).getAllByText("Failed").length).toBe(2);
    expect(row.getAttribute("data-tone")).toBe("down");
    expect(screen.getByText("Overdue")).toBeTruthy();
    expect(screen.getByText("3 jobs on 2 devices, 1 failed, 1 overdue")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "pve-01" }).getAttribute("href")).toBe("/canvas/2?node=11");
    expect(screen.getByText("3 days ago")).toBeTruthy();
    expect(screen.getAllByText("1.5 GiB").length).toBe(3);
  });

  it("calls listBackups with problems when toggled, and shows the quiet line", async () => {
    const { calls } = setup("/backups", (url) => {
      if (url.startsWith("/api/backups?") && url.includes("problems=true")) return { body: [] };
      if (url.startsWith("/api/backups?")) return { body: [backup()] };
      return undefined;
    });
    await screen.findByText("nightly");
    fireEvent.click(screen.getByRole("button", { name: "Problems only" }));
    expect(await screen.findByText("Nothing to worry about")).toBeTruthy();
    expect(calls.some((c) => c.url.includes("/api/backups?") && c.url.includes("problems=true"))).toBe(true);
    expect(screen.getByRole("button", { name: "Problems only" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("reads ?problems=1", async () => {
    const { calls } = setup("/backups?problems=1", list());
    await screen.findByText("nightly");
    expect(calls.some((c) => c.url.includes("problems=true"))).toBe(true);
  });

  it("creates a job with node_id", async () => {
    const { calls } = setup("/backups?new=1", (url, init) => {
      if (init.method === "POST" && url === "/api/backups") return { status: 201, body: backup({ id: 9 }) };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "photos" } });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url === "/api/backups")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({
      node_id: 10,
      name: "photos",
      max_age_hours: 26,
    });
  });

  it("validates before submitting", async () => {
    const { calls } = setup("/backups?new=1", list());
    fireEvent.click(await screen.findByRole("button", { name: "Create job" }));
    expect(await screen.findByText("Choose a device")).toBeTruthy();
    expect(screen.getByText("Name is required")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Max age in hours"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Last size in bytes"), { target: { value: "-4" } });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(await screen.findByText("Max age must be 1 or more")).toBeTruthy();
    expect(screen.getByText("Size must be 0 or more")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("shows a 409 detail inline", async () => {
    setup("/backups?new=1", (url, init) => {
      if (init.method === "POST") return { status: 409, body: { detail: "Backup job already exists" } };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "nightly" } });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    expect(await screen.findByText("Backup job already exists")).toBeTruthy();
  });

  it("deletes after confirming", async () => {
    const { calls } = setup("/backups", (url, init) => {
      if (init.method === "DELETE") return { status: 204 };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete nightly on nas-01" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete job" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/backups/1")).toBe(true));
  });

  it("disables plugin-owned fields and sends only notes and max age", async () => {
    const { calls } = setup("/backups", (url, init) => {
      if (init.method === "PATCH") return { body: backup({ source: "restic-plugin" }) };
      return list([backup({ source: "restic-plugin" })])(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Edit nightly on nas-01" }));
    for (const label of ["Name", "Tool", "Last status", "Target", "Last run", "Last size in bytes"])
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Max age in hours") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getByText(/Reported by restic-plugin/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Max age in hours"), { target: { value: "48" } });
    fireEvent.click(screen.getByRole("button", { name: "Save job" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ max_age_hours: 48, notes: "" });
  });

  it("renders no mutating controls in share mode", async () => {
    setup("/backups?new=1", list(), true);
    await screen.findByText("nightly");
    expect(screen.queryByRole("button", { name: /Add|Edit|Delete/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
