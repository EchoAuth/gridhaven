import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptySpecs, filledSpecs } from "./fixtures";

const { getNodeSpecs, putNodeSpecs } = vi.hoisted(() => ({ getNodeSpecs: vi.fn(), putNodeSpecs: vi.fn() }));
vi.mock("../api/client", async (orig) => ({
  ...(await orig<typeof import("../api/client")>()),
  getNodeSpecs,
  putNodeSpecs,
}));

import HardwareSection from "./HardwareSection";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("HardwareSection", () => {
  it("shows loading first", () => {
    getNodeSpecs.mockReturnValue(new Promise(() => {}));
    render(<HardwareSection nodeId={7} readOnly={false} />);
    expect(screen.getByRole("status", { name: "Loading hardware" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Hardware" })).toBeTruthy();
  });

  it("shows an error and retries", async () => {
    getNodeSpecs.mockRejectedValueOnce(new Error("offline"));
    render(<HardwareSection nodeId={7} readOnly={false} />);
    expect(await screen.findByText("offline")).toBeTruthy();
    getNodeSpecs.mockResolvedValue(filledSpecs);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Core i5-1240P")).toBeTruthy();
    expect(getNodeSpecs).toHaveBeenCalledTimes(2);
  });

  it("shows the empty state with Add specs", async () => {
    getNodeSpecs.mockResolvedValue(emptySpecs);
    render(<HardwareSection nodeId={7} readOnly={false} />);
    expect(await screen.findByText("No hardware recorded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add specs" }));
    expect(screen.getByRole("form", { name: "Edit hardware" })).toBeTruthy();
  });

  it("shows the filled view with a chip per field and per row", async () => {
    getNodeSpecs.mockResolvedValue(filledSpecs);
    render(<HardwareSection nodeId={7} readOnly={false} />);
    expect(await screen.findByText("6 / 12")).toBeTruthy();
    expect(screen.getByText("32 GB, 1 of 2 slots free")).toBeTruthy();
    expect(screen.getByText("512 GB")).toBeTruthy();
    expect(screen.getByText("2 TB")).toBeTruthy();
    expect(screen.getByText("Warning")).toBeTruthy();
    expect(screen.getByText("2.5 Gbps")).toBeTruthy();
    expect(screen.getByText("aa:bb:cc:dd:ee:01")).toBeTruthy();
    expect(screen.getAllByText("Agent")).toHaveLength(3);
    expect(screen.getAllByText("Manual").length).toBe(2);
    expect(screen.getByText("SNMP")).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("nvme0n1")).toBeTruthy();
  });

  it("Cancel restores the view without a request", async () => {
    getNodeSpecs.mockResolvedValue(filledSpecs);
    render(<HardwareSection nodeId={7} readOnly={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("6 / 12")).toBeTruthy();
    expect(putNodeSpecs).not.toHaveBeenCalled();
  });

  it("hides Add specs and Edit when read-only", async () => {
    getNodeSpecs.mockResolvedValue(emptySpecs);
    const a = render(<HardwareSection nodeId={7} readOnly />);
    await screen.findByText("No hardware recorded");
    expect(screen.queryByRole("button", { name: "Add specs" })).toBeNull();
    a.unmount();
    getNodeSpecs.mockResolvedValue(filledSpecs);
    render(<HardwareSection nodeId={7} readOnly />);
    await screen.findByText("6 / 12");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});
