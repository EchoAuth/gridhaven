import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AlertSettingsFields, { alertSettingsBody, alertSettingsFrom, type AlertSettings } from "./AlertSettingsFields";

function stub(targets: unknown, targetsStatus = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const isTargets = url.endsWith("/alert-targets");
      const status = isTargets ? targetsStatus : 200;
      const body = isTargets ? targets : { enabled: true, source: "setting" };
      return Promise.resolve({ ok: status < 300, status, statusText: "", json: () => Promise.resolve(body) });
    }),
  );
}

const seen: { latest?: AlertSettings } = {};
function Harness({ initial = alertSettingsFrom() }: { initial?: AlertSettings }) {
  const [v, setV] = useState(initial);
  return (
    <AlertSettingsFields
      idPrefix="t"
      value={v}
      onChange={(n) => {
        seen.latest = n;
        setV(n);
      }}
    />
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AlertSettingsFields", () => {
  it("disables every field but the switch while it is off", async () => {
    stub([]);
    render(<Harness />);
    expect(screen.getByLabelText("Alert after N failed checks").matches(":disabled")).toBe(true);
    expect((screen.getByRole("switch", { name: "Alert me" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("switch", { name: "Alert me" }));
    expect(screen.getByLabelText("Alert after N failed checks").matches(":disabled")).toBe(false);
    await screen.findByText(/No targets yet/);
  });

  it("links to Alerts when there are no targets", async () => {
    stub([]);
    render(<Harness />);
    const link = await screen.findByRole("link", { name: "Alerts" });
    expect(link.getAttribute("href")).toBe("/alerts");
  });

  it("shows loading then an error with Retry", async () => {
    stub({ detail: "down" }, 500);
    render(<Harness />);
    expect(screen.getByText("Loading targets")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("picks specific targets and clears quiet hours", async () => {
    stub([{ id: 4, name: "Phone", kind: "ntfy", enabled: true }]);
    render(<Harness initial={{ ...alertSettingsFrom(), enabled: true, quiet_start: "22:00", quiet_end: "06:00" }} />);
    fireEvent.click(screen.getByLabelText("Only these"));
    fireEvent.click(await screen.findByLabelText("Phone"));
    fireEvent.click(screen.getByRole("button", { name: "No quiet hours" }));
    await waitFor(() => expect(seen.latest!.quiet_start).toBe(""));
    expect(alertSettingsBody(seen.latest!)).toMatchObject({ alert_target_ids: [4], alert_quiet_start: null, alert_quiet_end: null });
  });

  it("stores cooldown minutes as seconds", () => {
    expect(alertSettingsBody({ ...alertSettingsFrom(), cooldown_min: "15" }).alert_cooldown_s).toBe(900);
    expect(alertSettingsFrom().target_mode).toBe("all");
  });
});
