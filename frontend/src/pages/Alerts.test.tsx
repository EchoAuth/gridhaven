import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import Alerts, { formatDuration } from "./Alerts";
import { ApiError, api } from "../api/client";
import type { AlertDetail, AlertRow, AlertRule, AlertTarget, ServiceRow } from "../api/types";
import * as download from "../models/download";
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

const rule = (over: Partial<AlertRule> = {}): AlertRule => ({
  id: 1,
  name: "Rule",
  enabled: true,
  scope: "everything",
  zone_id: null,
  tag: null,
  check_id: null,
  target_ids: null,
  created_at: "2026-03-10T00:00:00Z",
  ...over,
});
const svc = (over: Partial<ServiceRow> = {}): ServiceRow =>
  ({
    check_id: 5,
    node_id: 10,
    node_name: "nas-01",
    canvas_id: 1,
    canvas_name: "Home",
    zone_id: 3,
    zone_name: "Rack",
    kind: "tcp",
    target: "10.0.0.2",
    port: 445,
    ...over,
  }) as ServiceRow;

function mockApi(over: { rules?: AlertRule[]; open?: AlertRow[]; all?: AlertRow[]; targets?: AlertTarget[]; master?: boolean; services?: number } = {}) {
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
  vi.spyOn(api.alerts.rules, "list").mockResolvedValue(over.rules ?? []);
  vi.spyOn(api.services, "list").mockResolvedValue([svc()]);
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
    vi.spyOn(api.alerts.rules, "list").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api.services, "list").mockReturnValue(new Promise(() => {}));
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

  describe("rules", () => {
    it("shows the empty state and Retry on error", async () => {
      mockApi();
      const list = vi.spyOn(api.alerts.rules, "list").mockRejectedValueOnce(new Error("rules down"));
      setup();
      await screen.findByText("rules down");
      list.mockResolvedValue([]);
      fireEvent.click(screen.getByText("rules down").parentElement!.querySelector("button")!);
      expect(await screen.findByText("No rules")).toBeTruthy();
      expect(list).toHaveBeenCalledTimes(2);
      expect(screen.getAllByRole("button", { name: "Add rule" }).length).toBe(2);
    });

    it("shows applies-to text and targets for each scope", async () => {
      mockApi({
        targets: [target(), target({ id: 2, name: "Pager" })],
        rules: [
          rule({ id: 1, name: "All", scope: "everything" }),
          rule({ id: 2, name: "Z", scope: "zone", zone_id: 3, target_ids: [1, 2] }),
          rule({ id: 3, name: "T", scope: "tag", tag: "nas" }),
          rule({ id: 4, name: "S", scope: "service", check_id: 5, target_ids: [2] }),
          rule({ id: 5, name: "Gone", scope: "zone", zone_id: 99 }),
        ],
      });
      setup();
      const t = within(await screen.findByRole("table", { name: "Alert rules" }));
      expect(t.getByText("All services")).toBeTruthy();
      expect(t.getByText("Zone Rack")).toBeTruthy();
      expect(t.getByText("Tag nas")).toBeTruthy();
      expect(t.getByText("nas-01 - tcp 10.0.0.2:445")).toBeTruthy();
      expect(t.getByText("unknown zone #99")).toBeTruthy();
      expect(t.getByText("Phone, Pager")).toBeTruthy();
      expect(t.getAllByText("All enabled targets").length).toBe(3);
    });

    it("creates a zone rule", async () => {
      mockApi();
      const create = vi.spyOn(api.alerts.rules, "create").mockResolvedValue(rule());
      setup();
      fireEvent.click((await screen.findAllByRole("button", { name: "Add rule" }))[0]);
      const dlg = within(await screen.findByRole("dialog", { name: "Add alert rule" }));
      fireEvent.change(dlg.getByLabelText("Name"), { target: { value: " Rack " } });
      fireEvent.click(dlg.getByLabelText("Zone"));
      fireEvent.change(dlg.getByRole("combobox", { name: "Zone" }), { target: { value: "3" } });
      fireEvent.click(dlg.getByRole("button", { name: "Create rule" }));
      await waitFor(() =>
        expect(create).toHaveBeenCalledWith({
          name: "Rack",
          enabled: true,
          scope: "zone",
          zone_id: 3,
          tag: null,
          check_id: null,
          target_ids: null,
        }),
      );
    });

    it("blocks Only these with nothing ticked", async () => {
      mockApi();
      const create = vi.spyOn(api.alerts.rules, "create").mockResolvedValue(rule());
      setup();
      fireEvent.click((await screen.findAllByRole("button", { name: "Add rule" }))[0]);
      const dlg = within(await screen.findByRole("dialog", { name: "Add alert rule" }));
      fireEvent.change(dlg.getByLabelText("Name"), { target: { value: "R" } });
      fireEvent.click(dlg.getByLabelText("Only these"));
      fireEvent.click(dlg.getByRole("button", { name: "Create rule" }));
      expect(await dlg.findByText("Tick at least one target.")).toBeTruthy();
      expect(create).not.toHaveBeenCalled();
    });

    it("shows the server detail on 409", async () => {
      mockApi();
      vi.spyOn(api.alerts.rules, "create").mockRejectedValue(new ApiError(409, "Name already taken", "Name already taken"));
      setup();
      fireEvent.click((await screen.findAllByRole("button", { name: "Add rule" }))[0]);
      const dlg = within(await screen.findByRole("dialog", { name: "Add alert rule" }));
      fireEvent.change(dlg.getByLabelText("Name"), { target: { value: "R" } });
      fireEvent.click(dlg.getByRole("button", { name: "Create rule" }));
      expect((await dlg.findByRole("alert")).textContent).toBe("Name already taken");
    });

    it("toggles enabled and reverts on failure", async () => {
      mockApi({ rules: [rule({ name: "Rack" })] });
      const update = vi.spyOn(api.alerts.rules, "update").mockRejectedValue(new Error("nope"));
      setup();
      fireEvent.click(await screen.findByRole("switch", { name: "Enable rule Rack" }));
      expect(update).toHaveBeenCalledWith(1, { enabled: false });
      await screen.findByText(/Could not update Rack: nope/);
      expect(screen.getByRole("switch", { name: "Enable rule Rack" }).getAttribute("aria-checked")).toBe("true");
    });

    it("deletes only after confirming", async () => {
      mockApi({ rules: [rule({ name: "Rack" })] });
      const remove = vi.spyOn(api.alerts.rules, "remove").mockResolvedValue(undefined);
      setup();
      fireEvent.click(await screen.findByRole("button", { name: "Delete rule Rack" }));
      await screen.findByRole("dialog", { name: "Delete rule Rack?" });
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(remove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Delete rule Rack" }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete rule" }));
      await waitFor(() => expect(remove).toHaveBeenCalledWith(1));
    });
  });

  describe("export", () => {
    it("downloads the YAML", async () => {
      mockApi();
      vi.spyOn(api.alerts, "exportYaml").mockResolvedValue("rules: []");
      const dl = vi.spyOn(download, "downloadText").mockImplementation(() => {});
      setup();
      fireEvent.click(await screen.findByRole("button", { name: "Export YAML" }));
      await waitFor(() => expect(dl).toHaveBeenCalledWith("gridhaven-alerts.yaml", "rules: []"));
    });

    it("shows an error on failure", async () => {
      mockApi();
      vi.spyOn(api.alerts, "exportYaml").mockRejectedValue(new Error("boom"));
      const dl = vi.spyOn(download, "downloadText").mockImplementation(() => {});
      setup();
      fireEvent.click(await screen.findByRole("button", { name: "Export YAML" }));
      await screen.findByText("Could not export: boom");
      expect(dl).not.toHaveBeenCalled();
    });
  });
});
