import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ImportReport } from "../api/types";
import PreviewTable from "./PreviewTable";

afterEach(cleanup);

const report: ImportReport = {
  dry_run: true,
  committed: false,
  summary: { create: 1, update: 1, skip: 0, error: 1, links: 1, zones: 0 },
  rows: [
    {
      row: 2,
      label: "pve-02",
      action: "create",
      node_id: null,
      errors: [],
      changes: {},
    },
    {
      row: 3,
      label: "vm-media",
      action: "update",
      node_id: 4,
      errors: [],
      changes: { ip: ["10.0.0.1", "10.0.0.2"] },
    },
    {
      row: 4,
      label: "bad",
      action: "error",
      node_id: null,
      errors: ["Invalid IP address"],
      changes: {},
    },
  ],
  links: [
    { source: "a", target: "b", action: "error", errors: ["Unknown node b"] },
  ],
  warnings: ["Zone VLAN 9 will be skipped"],
};

describe("PreviewTable", () => {
  it("renders summary, text badges, changes, errors and warnings", () => {
    render(<PreviewTable report={report} />);
    expect(screen.getByText("Invalid IP address")).toBeTruthy();
    expect(screen.getByText("ip: 10.0.0.1 -> 10.0.0.2")).toBeTruthy();
    expect(screen.getByText("Zone VLAN 9 will be skipped")).toBeTruthy();
    expect(screen.getAllByText("Error").length).toBeGreaterThan(1);
  });

  it("filters rows by action", () => {
    render(<PreviewTable report={report} />);
    fireEvent.click(screen.getByRole("button", { name: /^Error/ }));
    expect(screen.queryByText("pve-02")).toBeNull();
    expect(screen.getByText("bad")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(screen.getByText("No rows with this action.")).toBeTruthy();
  });

  it("keeps links collapsed until opened", () => {
    render(<PreviewTable report={report} />);
    expect(screen.queryByText("Unknown node b")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Show links/ }));
    expect(screen.getByText("Unknown node b")).toBeTruthy();
  });
});
