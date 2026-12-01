import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import RackElevation, { PowerBar, powerLabel, type ElevationProps } from "./RackElevation";
import { rack, unit } from "./fixtures";

afterEach(cleanup);

function setup(over: Partial<ElevationProps> = {}) {
  const props: ElevationProps = {
    rack: rack([unit({ id: 5, position_u: 2, height_u: 2, power_draw_w: 120 })], 6),
    face: "front",
    selectedId: null,
    movingId: null,
    readOnly: false,
    onSelect: vi.fn(),
    onMountAt: vi.fn(),
    onMove: vi.fn(),
    onStartMove: vi.fn(),
    onChangeFace: vi.fn(),
    onSetDraw: vi.fn(),
    onUnmount: vi.fn(),
    ...over,
  };
  render(
    <MemoryRouter>
      <RackElevation {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe("RackElevation", () => {
  it("shows empty slots as buttons and the mounted unit once", () => {
    const p = setup();
    expect(screen.getAllByRole("button", { name: /^Mount at U/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Mount at U2" })).toBeNull();
    expect(screen.getByRole("button", { name: "nas-01, 2U at U2" })).toBeTruthy();
    expect(screen.getByText("2U · 120 W")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mount at U5" }));
    expect(p.onMountAt).toHaveBeenCalledWith(5);
  });

  it("numbers Us with the top first", () => {
    setup();
    const group = screen.getByRole("group", { name: "R1, front elevation" });
    const nums = [...group.querySelectorAll(".rk-u")].map((n) => n.textContent);
    expect(nums).toEqual(["6", "5", "4", "3", "2", "1"]);
  });

  it("hints on an empty face and keeps rear independent", () => {
    setup({ face: "rear" });
    expect(screen.getByText("Pick a U to mount a device")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Mount at U/ })).toHaveLength(6);
  });

  it("moves with the arrow keys and selects on click", () => {
    const p = setup({ selectedId: 5 });
    const btn = screen.getByRole("button", { name: "nas-01, 2U at U2" });
    fireEvent.keyDown(btn, { key: "ArrowUp" });
    expect(p.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }), 3);
    fireEvent.keyDown(btn, { key: "ArrowDown" });
    expect(p.onMove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 5 }), 1);
    fireEvent.click(btn);
    expect(p.onSelect).toHaveBeenCalledWith(null);
  });

  it("offers the unit actions in a popover", () => {
    const p = setup({ selectedId: 5 });
    const group = screen.getByRole("group", { name: "Actions for nas-01" });
    expect(group.querySelector("a")?.getAttribute("href")).toBe("/canvas/2?node=10");
    fireEvent.click(screen.getByRole("button", { name: "Unmount" }));
    expect(p.onUnmount).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Change face" }));
    expect(p.onChangeFace).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Set draw" }));
    fireEvent.change(screen.getByLabelText("Power draw (W)"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Save draw" }));
    expect(p.onSetDraw).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }), 90);
  });

  it("hides mutating controls when read-only", () => {
    setup({ readOnly: true, selectedId: 5 });
    expect(screen.queryByRole("button", { name: /^Mount at/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unmount" })).toBeNull();
    expect(screen.queryByText("Pick a U to mount a device")).toBeNull();
    expect(screen.getByRole("link", { name: "Open on map" })).toBeTruthy();
  });

  it("turns empty slots into move targets while moving", () => {
    const p = setup({ movingId: 5 });
    fireEvent.click(screen.getByRole("button", { name: "Move to U5" }));
    expect(p.onMove).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }), 5);
  });
});

describe("PowerBar", () => {
  it("labels with and without a budget", () => {
    expect(powerLabel(300, 500)).toBe("300 W of 500 W");
    expect(powerLabel(300, null)).toBe("300 W, no budget set");
  });

  it("caps the fill at 100 percent and flags over budget in text", () => {
    const r = { ...rack(), power_budget_w: 100, power_draw_w: 150, power_over_budget: true };
    const { container } = render(<PowerBar rack={r} />);
    expect(screen.getByText("Over budget")).toBeTruthy();
    expect((container.querySelector(".rk-power__fill") as HTMLElement).style.width).toBe("100%");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("150 W of 100 W");
  });

  it("has no bar without a budget", () => {
    render(<PowerBar rack={rack()} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("0 W, no budget set")).toBeTruthy();
  });
});
