import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import Alerts, { formatDuration } from "./Alerts";
import { api } from "../api/client";
import type { AlertDetail, AlertRow, AlertTarget } from "../api/types";
import { expectNoA11yViolations } from "../test/a11y";

function row(over: Partial<AlertRow> = {}): AlertRow {
  return {
    id: 1,
    check_id: 5,
    node_id: 10,
    node_label: "nas-01",
    check_label: "SMB share",
    state: "open",
    opened_at: new Date(Date.now() - 3_840_000).toISOString(),
    resolved_at: null,
    duration_s: 3840,
    root_alert_id: null,
    folded_count: 2,
    alert_count: 3,
    message_status: "sent",
    ...over,
  };
}
const openRow = row();
const resolvedRow = row({
  id: 2,
  check_label: "Web UI",
  node_label: "web-02",
  state: "resolved",
  resolved_at: new Date(Date.now() - 60_000).toISOString(),
  folded_count: 0,
  message_status: "failed",
});
const detail: AlertDetail = {
  ...openRow,
  children: [row({ id: 7, check_label: "NFS export", node_label: "nas-01", folded_count: 0 })],
  messages: [
    { id: 1, target_name: "Phone", kind: "down", status: "failed", attempts: 3, last_error: "timeout talking to host", sent_at: null },
  ],
};
const target = (over: Partial<AlertTarget> = {}): AlertTarget => ({
  id: 1,
  name: "Phone",
  kind: "telegram",
  enabled: true,
  config: { chat_id: "42" },
  secret_set: true,
  created_at: "2026-03-10T00:00:00Z",
  ...over,
});

function mockApi(over: { open?: AlertRow[]; all?: AlertRow[]; targets?: AlertTarget[]; master?: boolean; services?: number } = {}) {
  vi.spyOn(api.alerts, "summary").mockResolvedValue({
    services_with_alerts: over.services ?? 2,
    services_total: 5,
    open: 1,
    targets_enabled: 1,
    master_enabled: over.master ?? true,
  });
  vi.spyOn(api.alerts.master, "get").mockResolvedValue({ enabled: over.master ?? true, source: "setting" });
  vi.spyOn(api.alerts, "list").mockImplementation((p) =>
    Promise.resolve(p?.state === "open" ? (over.open ?? [openRow]) : (over.all ?? [openRow, resolvedRow])),
  );
  vi.spyOn(api.alerts, "get").mockResolvedValue(detail);
  vi.spyOn(api.alerts.targets, "list").mockResolvedValue(over.targets ?? [target()]);
}

const setup = (entry = "/alerts") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Alerts />
    </MemoryRouter>,
  );

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe("Alerts", () => {
  it("formats durations", () => {
    expect(formatDuration(3840)).toBe("1h 4m");
    expect(formatDuration(45)).toBe("45s");
  });

  it("shows the summary, open and history tables", async () => {
    mockApi();
    const { container } = setup();
    expect(await screen.findByText("2 of 5")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Enable more" }).getAttribute("href")).toBe("/services");
    const open = within(await screen.findByRole("table", { name: "Open alerts" }));
    expect(open.getByText("SMB share")).toBeTruthy();
    expect(open.getByText("1h 4m")).toBeTruthy();
    expect(open.getByText("+2 folded")).toBeTruthy();
    const hist = within(await screen.findByRole("table", { name: "Alert history" }));
    expect(hist.getByText("Resolved", { selector: ".al-state" })).toBeTruthy();
    expect(hist.getByText("Message failed")).toBeTruthy();
    expect(screen.getByText("Services with alerts:").textContent).toContain("Services with alerts:");
    await expectNoA11yViolations(container);
  });

  it("toggles the master switch and reverts on failure", async () => {
    mockApi();
    const set = vi.spyOn(api.alerts.master, "set").mockRejectedValue(new Error("boom"));
    setup();
    const sw = await screen.findByRole("switch", { name: "Send alerts" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(set).toHaveBeenCalledWith(false);
    await screen.findByText(/Could not change the switch: boom/);
    expect(screen.getByRole("switch", { name: "Send alerts" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows the paused banner when sending is off", async () => {
    mockApi({ master: false });
    setup();
    await screen.findByText("Sending is paused.");
    expect(screen.getByRole("switch", { name: "Send alerts" }).getAttribute("aria-checked")).toBe("false");
  });

  it("opens the detail with children and messages", async () => {
    mockApi();
    setup();
    const open = within(await screen.findByRole("table", { name: "Open alerts" }));
    fireEvent.click(open.getByText("SMB share"));
    const dlg = within(await screen.findByRole("dialog", { name: "Alert detail" }));
    expect(await dlg.findByText("timeout talking to host")).toBeTruthy();
    expect(dlg.getByText(/NFS export/)).toBeTruthy();
    expect(api.alerts.get).toHaveBeenCalledWith(1);
  });

  it("creates a telegram target", async () => {
    mockApi({ targets: [] });
    const create = vi.spyOn(api.alerts.targets, "create").mockResolvedValue(target());
    setup("/alerts?new-target=1");
    const dlg = within(await screen.findByRole("dialog", { name: "Add alert target" }));
    fireEvent.click(dlg.getByRole("button", { name: "Save target" }));
    expect(await dlg.findByText("Give the target a name.")).toBeTruthy();
    fireEvent.change(dlg.getByLabelText("Name"), { target: { value: "Phone" } });
    fireEvent.change(dlg.getByLabelText("Chat ID"), { target: { value: "42" } });
    fireEvent.change(dlg.getByLabelText("Bot token"), { target: { value: "tok" } });
    fireEvent.click(dlg.getByRole("button", { name: "Save target" }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ name: "Phone", kind: "telegram", config: { chat_id: "42" }, secret: { token: "tok" } }),
    );
  });

  it("edits without sending a secret unless typed", async () => {
    mockApi();
    const update = vi.spyOn(api.alerts.targets, "update").mockResolvedValue(target());
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Phone" }));
    const dlg = within(await screen.findByRole("dialog", { name: "Edit alert target" }));
    expect((dlg.getByLabelText("Bot token") as HTMLInputElement).placeholder).toBe("Unchanged");
    fireEvent.click(dlg.getByRole("button", { name: "Save target" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    const body = update.mock.calls[0][1];
    expect("secret" in body).toBe(false);
    expect(body.config).toEqual({ chat_id: "42" });
  });

  it("shows Send test results inline", async () => {
    mockApi();
    const test = vi
      .spyOn(api.alerts.targets, "test")
      .mockResolvedValueOnce({ status: "sent", detail: "" })
      .mockResolvedValueOnce({ status: "failed", detail: "401 unauthorized" });
    setup();
    const btn = await screen.findByRole("button", { name: "Send test to Phone" });
    fireEvent.click(btn);
    expect(await screen.findByText("sent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send test to Phone" }));
    expect(await screen.findByText("failed: 401 unauthorized")).toBeTruthy();
    expect(test).toHaveBeenCalledTimes(2);
  });

  it("toggles a target and deletes after confirming", async () => {
    mockApi();
    const update = vi.spyOn(api.alerts.targets, "update").mockResolvedValue(target({ enabled: false }));
    const remove = vi.spyOn(api.alerts.targets, "remove").mockResolvedValue(undefined);
    setup();
    fireEvent.click(await screen.findByRole("switch", { name: "Enable Phone" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(1, { enabled: false }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Phone" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete target" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1));
  });

  it("shows empty states", async () => {
    mockApi({ open: [], all: [], targets: [], services: 0 });
    const { container } = setup();
    expect(await screen.findByText("No services have alerts on")).toBeTruthy();
    expect(await screen.findByText("No open alerts")).toBeTruthy();
    expect(await screen.findByText("No alerts yet")).toBeTruthy();
    expect(await screen.findByText("Add a target so alerts can be delivered.")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("shows loading skeletons", () => {
    vi.spyOn(api.alerts, "summary").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api.alerts.master, "get").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api.alerts, "list").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api.alerts.targets, "list").mockReturnValue(new Promise(() => {}));
    setup();
    expect(screen.getByText("Loading open alerts")).toBeTruthy();
    expect(screen.getByText("Loading targets")).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    mockApi();
    const list = vi.spyOn(api.alerts, "list").mockRejectedValue(new Error("server down"));
    setup();
    const notices = await screen.findAllByText("server down");
    expect(notices.length).toBe(2);
    list.mockImplementation((p) => Promise.resolve(p?.state === "open" ? [openRow] : [openRow]));
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    expect(await screen.findByRole("table", { name: "Open alerts" })).toBeTruthy();
  });
});
