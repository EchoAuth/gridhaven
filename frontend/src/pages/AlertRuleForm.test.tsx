import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AlertRuleForm from "./AlertRuleForm";
import { api } from "../api/client";
import type { AlertRule, AlertTarget, ServiceRow } from "../api/types";

const services = [
  { check_id: 5, node_name: "nas-01", canvas_name: "Home", zone_id: 3, zone_name: "Rack", kind: "tcp", target: "10.0.0.2" },
] as ServiceRow[];
const targets = [{ id: 1, name: "Phone" }, { id: 2, name: "Pager" }] as AlertTarget[];

function setup(rule: AlertRule | null = null, svcs = services) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(<AlertRuleForm rule={rule} services={svcs} targets={targets} onClose={onClose} onSaved={onSaved} />);
  return { onClose, onSaved };
}

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

describe("AlertRuleForm", () => {
  it("requires a name", () => {
    const create = vi.spyOn(api.alerts.rules, "create");
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Create rule" }));
    expect(screen.getByText("Give the rule a name.")).toBeTruthy();
    expect(screen.getByLabelText("Name").getAttribute("aria-describedby")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("lowercases a tag and sends only its own field", async () => {
    const create = vi.spyOn(api.alerts.rules, "create").mockResolvedValue({} as AlertRule);
    const { onSaved } = setup();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Tagged" } });
    fireEvent.click(screen.getByLabelText("Tag"));
    fireEvent.change(screen.getByRole("textbox", { name: "Tag" }), { target: { value: "NAS" } });
    fireEvent.click(screen.getByLabelText("Only these"));
    fireEvent.click(screen.getByLabelText("Pager"));
    fireEvent.click(screen.getByRole("button", { name: "Create rule" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(create).toHaveBeenCalledWith({
      name: "Tagged",
      enabled: true,
      scope: "tag",
      zone_id: null,
      tag: "nas",
      check_id: null,
      target_ids: [2],
    });
  });

  it("disables empty selects and edits with Save rule", async () => {
    setup(null, []);
    fireEvent.click(screen.getByLabelText("Zone"));
    expect((screen.getByRole("combobox", { name: "Zone" }) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText("No zones yet")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Service"));
    expect(screen.getByText("No services yet")).toBeTruthy();
    cleanup();
    const update = vi.spyOn(api.alerts.rules, "update").mockResolvedValue({} as AlertRule);
    setup({ id: 9, name: "Old", enabled: false, scope: "everything", zone_id: null, tag: null, check_id: null, target_ids: null, created_at: "" });
    fireEvent.click(screen.getByRole("button", { name: "Save rule" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(9, expect.objectContaining({ name: "Old", enabled: false })));
  });

  it("closes on Cancel and Escape without saving", () => {
    const create = vi.spyOn(api.alerts.rules, "create");
    const { onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(within(screen.getByRole("dialog")).getByLabelText("Name"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(create).not.toHaveBeenCalled();
  });
});
