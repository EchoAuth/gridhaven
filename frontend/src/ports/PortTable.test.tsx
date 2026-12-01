import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PortTable, { vlanText } from "./PortTable";
import { obs, portRow } from "./fixtures";

afterEach(cleanup);

const rows = [
  portRow({
    key: "lan:1",
    number: 1,
    label: "1",
    state: "up",
    speed_mbps: 1000,
    vlan_id: 10,
    tagged_vlans: [20, 30],
    connected: { node_id: 2, label: "nas-01", port_key: "lan:2" },
    panel_state: "known",
    sources: [obs({ source: "manual" }), obs({ source: "lldp" })],
  }),
  portRow({ key: "lan:2", number: 2, label: "2", state: "down", panel_state: "unidentified", sources: [obs({ source: "mac" })] }),
  portRow({ key: "lan:3", number: 3, label: "3", state: "down", panel_state: "nolink", sources: [obs({ source: "snmp" })] }),
];

const setup = (over: Partial<Parameters<typeof PortTable>[0]> = {}) => {
  const props = { rows, onSelect: vi.fn(), onEdit: vi.fn(), readOnly: false, ...over };
  render(<PortTable {...props} />);
  return props;
};

describe("PortTable", () => {
  it("formats VLANs as untagged, then tagged", () => {
    expect(vlanText({ vlan_id: 10, tagged_vlans: [20, 30] })).toBe("10, 20+30");
    expect(vlanText({ vlan_id: null, tagged_vlans: [20] })).toBe("20");
    expect(vlanText({ vlan_id: null, tagged_vlans: [] })).toBe("");
  });

  it("renders a chip per observation and the peer with its port", () => {
    setup();
    const row = screen.getAllByRole("row")[1];
    expect(within(row).getByText("Manual")).toBeTruthy();
    expect(within(row).getByText("LLDP")).toBeTruthy();
    expect(within(row).getByText("nas-01")).toBeTruthy();
    expect(within(row).getByText("lan:2")).toBeTruthy();
    expect(within(row).getByText("10, 20+30")).toBeTruthy();
    expect(within(row).getByText("1G")).toBeTruthy();
    expect(within(row).getByText("Manual").getAttribute("title")).toBe("Manual, observed 2m ago");
    expect(within(row).getByText("LLDP").className).toContain("ports__src--lldp");
  });

  it("renders the sources column as labelled chips", () => {
    setup();
    const cell = screen.getAllByRole("row")[1].querySelectorAll("td")[6];
    expect(cell.innerHTML).toMatchSnapshot();
  });

  it("filters Down to rows whose state is down", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Down" }));
    const body = screen.getAllByRole("row").slice(1);
    expect(body).toHaveLength(2);
    expect(screen.queryByText("nas-01")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unidentified" }));
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getAllByRole("row").slice(1)).toHaveLength(3);
  });

  it("marks the selected row and focuses it", () => {
    setup({ selectedKey: "lan:3" });
    const row = screen.getAllByRole("row")[3];
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(row);
  });

  it("selects on row click and edits without selecting twice", () => {
    const p = setup();
    fireEvent.click(screen.getAllByRole("row")[2]);
    expect(p.onSelect).toHaveBeenCalledWith("lan:2");
    fireEvent.click(screen.getByRole("button", { name: "Edit port 1 (lan)" }));
    expect(p.onEdit).toHaveBeenCalledWith(rows[0]);
    expect(p.onSelect).toHaveBeenCalledTimes(1);
  });

  it("hints when nothing was observed, except read-only", () => {
    const bare = [portRow(), portRow({ key: "lan:2", number: 2, label: "2" })];
    setup({ rows: bare });
    expect(screen.getByText("No port data yet. Edit a port to record cabling manually.")).toBeTruthy();
    cleanup();
    setup({ rows: bare, readOnly: true });
    expect(screen.queryByText(/No port data yet/)).toBeNull();
  });

  it("hides Edit buttons when read-only", () => {
    setup({ readOnly: true });
    expect(screen.queryByRole("button", { name: /Edit port/ })).toBeNull();
  });
});
