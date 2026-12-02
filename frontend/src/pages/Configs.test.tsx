import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Configs from "./Configs";
import { configSnap } from "../ops/fixtures";
import { setupOps } from "../ops/testSetup";
import type { Handler } from "../test/mockApi";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const setup = (entry: string, handler: Handler, readOnly = false) =>
  setupOps("/configs", Configs, entry, handler, readOnly);

const older = configSnap({ id: 1, created_at: "2026-01-01T03:00:00Z" });
const newer = configSnap({ id: 2, created_at: "2026-01-02T03:00:00Z", sha256: "ffff00001111222233334444" });
const list =
  (rows: unknown[] = [older, newer]): Handler =>
  (url) =>
    url.startsWith("/api/configs?") ? { body: rows } : undefined;

const DIFF = {
  a: older,
  b: newer,
  diff: "--- a\n+++ b\n@@ -1,2 +1,2 @@\n hostname r1\n-ntp 10.0.0.1\n+ntp 10.0.0.2\n",
  added: 1,
  removed: 1,
  identical: false,
};

async function compare() {
  fireEvent.click(await screen.findByLabelText("Select running-config #2 to compare"));
  fireEvent.click(screen.getByLabelText("Select running-config #1 to compare"));
  fireEvent.click(screen.getByRole("button", { name: "Compare" }));
}

describe("Configs", () => {
  it("shows the loading skeleton", () => {
    setup("/configs", list());
    expect(screen.getAllByRole("status")[0].textContent).toContain("Loading");
  });

  it("shows the empty state with Add snapshot and the docs link", async () => {
    setup("/configs", list([]));
    expect(await screen.findByText("No config snapshots on this canvas")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add snapshot" }).length).toBe(1);
    expect(screen.getByRole("link", { name: /Configs and Logs/ }).getAttribute("href")).toContain("configs-and-logs");
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    setup("/configs", (url, init) => {
      if (url.startsWith("/api/configs?") && fail) return { status: 500, body: { detail: "boom" } };
      return list()(url, init);
    });
    expect((await screen.findByRole("alert")).textContent).toContain("boom");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByText("running-config")).length).toBe(2);
  });

  it("groups by device and shows the short hash", async () => {
    setup("/configs?node=11", list([older, configSnap({ id: 3, node_id: 11, node_label: "pve-01", sha256: "0123456789abcdef0123" })]));
    expect(await screen.findByText("0123456789ab")).toBeTruthy();
    expect(screen.queryByText("a1b2c3d4e5f6")).toBeNull();
    expect(screen.getByRole("button", { name: /nas-01/ })).toBeTruthy();
  });

  it("creates a pasted snapshot with node_id", async () => {
    const { calls } = setup("/configs?new=1", (url, init) => {
      if (init.method === "POST") return { status: 201, body: { snapshot: newer, created: true } };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Config text"), { target: { value: "hostname r1\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Save snapshot" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/nodes/10/configs");
    expect(post.body).toMatchObject({ name: "running-config", content: "hostname r1\n" });
  });

  it("explains created:false", async () => {
    setup("/configs?new=1", (url, init) => {
      if (init.method === "POST") return { status: 200, body: { snapshot: newer, created: false } };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Config text"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save snapshot" }));
    expect(await screen.findByText("Same as an existing snapshot, nothing new saved")).toBeTruthy();
  });

  it("blocks a file over 1 MiB", async () => {
    const { calls } = setup("/configs?new=1", list());
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));
    const big = new File([new Uint8Array(1024 * 1024 + 1)], "big.txt");
    fireEvent.change(screen.getByLabelText("Config file"), { target: { files: [big] } });
    fireEvent.click(screen.getByRole("button", { name: "Save snapshot" }));
    expect(await screen.findByText("File is larger than 1 MiB")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("shows an API detail inline", async () => {
    setup("/configs?new=1", (url, init) => {
      if (init.method === "POST") return { status: 422, body: { detail: "Config is not valid UTF-8" } };
      return list()(url, init);
    });
    await waitFor(() => expect(screen.getByRole("option", { name: "nas-01" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Device"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Config text"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save snapshot" }));
    expect(await screen.findByText("Config is not valid UTF-8")).toBeTruthy();
  });

  it("compares two snapshots with the older as a, and toggles side by side", async () => {
    const { calls } = setup("/configs", (url, init) => {
      if (url.startsWith("/api/configs/diff")) return { body: DIFF };
      return list()(url, init);
    });
    await compare();
    expect(await screen.findByText("+1 -1")).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/configs/diff?a=1&b=2")).toBe(true);
    expect(screen.getByText("ntp 10.0.0.2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Side by side" }));
    expect(localStorage.getItem("gridhaven.configs.diffMode")).toBe("side");
    expect(document.querySelector(".cfg-side")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Line" }));
    expect(document.querySelector(".cfg-side")).toBeNull();
  });

  it("says when snapshots are identical", async () => {
    setup("/configs", (url, init) => {
      if (url.startsWith("/api/configs/diff")) return { body: { ...DIFF, diff: "", added: 0, removed: 0, identical: true } };
      return list()(url, init);
    });
    await compare();
    expect(await screen.findByText("These snapshots are identical")).toBeTruthy();
  });

  it("views content", async () => {
    setup("/configs", (url, init) => {
      if (url === "/api/configs/2") return { body: { ...newer, content: "hostname r1" } };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "View running-config #2" }));
    expect(await screen.findByText("hostname r1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("deletes after confirming", async () => {
    const { calls } = setup("/configs", (url, init) => {
      if (init.method === "DELETE") return { status: 204 };
      return list()(url, init);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete running-config #2" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete snapshot" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/configs/2")).toBe(true));
  });

  it("renders no mutating controls in share mode", async () => {
    setup("/configs?new=1", list(), true);
    const row = (await screen.findByLabelText("Select running-config #1 to compare")).closest("tr")!;
    expect(within(row).getByRole("button", { name: /View/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add|Edit|Delete/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
