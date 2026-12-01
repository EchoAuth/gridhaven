import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import FloorPlanViewer, { PIN_MIME } from "./FloorPlanViewer";
import { pin, plan } from "./fixtures";

afterEach(cleanup);

function setup(over: Partial<Parameters<typeof FloorPlanViewer>[0]> = {}) {
  const props = {
    plan: plan([
      pin({ id: 1, x: 0.25, y: 0.5, status: "up" }),
      pin({ id: 2, node_id: null, rack_id: 7, target_type: "rack", node_type: null, target_label: "R1", status: null, x: 0.8, y: 0.1 }),
    ]),
    base: "",
    readOnly: false,
    selectedId: null,
    onSelect: vi.fn(),
    onMove: vi.fn().mockResolvedValue(undefined),
    onDropTarget: vi.fn(),
    onRename: vi.fn().mockResolvedValue(undefined),
    onRemove: vi.fn(),
    ...over,
  };
  render(
    <MemoryRouter>
      <FloorPlanViewer {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe("FloorPlanViewer", () => {
  it("places pins at their percentages with a status label", () => {
    setup();
    const nas = screen.getByRole("button", { name: "nas-01, up" });
    expect(nas.style.left).toBe("25%");
    expect(nas.style.top).toBe("50%");
    const rack = screen.getByRole("button", { name: "R1, no checks" });
    expect(rack.style.left).toBe("80%");
    expect(rack.style.top).toBe("10%");
  });

  it("lets live state override the plan status", () => {
    setup({ live: new Map([[10, "down" as const]]) });
    expect(screen.getByRole("button", { name: "nas-01, down" })).toBeTruthy();
  });

  it("links a selected node pin to the map and a rack pin to the rack", () => {
    setup({ selectedId: 1 });
    expect(screen.getByRole("link", { name: "Open on map" }).getAttribute("href")).toBe("/canvas/2?node=10");
    cleanup();
    setup({ selectedId: 2 });
    expect(screen.getByRole("link", { name: "Open rack" }).getAttribute("href")).toBe("/racks/7");
  });

  it("hides mutating actions when read-only", () => {
    setup({ selectedId: 1, readOnly: true });
    expect(screen.getByRole("link", { name: "Open on map" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove pin" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit label" })).toBeNull();
  });

  it("selects on click and deselects on Escape", () => {
    const p = setup({ selectedId: 1 });
    fireEvent.click(screen.getByRole("button", { name: "R1, no checks" }));
    expect(p.onSelect).toHaveBeenCalledWith(2);
    fireEvent.keyDown(screen.getByRole("button", { name: "nas-01, up" }), { key: "Escape" });
    expect(p.onSelect).toHaveBeenLastCalledWith(null);
  });

  it("calls onDropTarget with the drop fraction", () => {
    const p = setup();
    const stage = document.querySelector(".fp-stage") as HTMLElement;
    stage.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect;
    const ev = createEvent.drop(stage);
    Object.defineProperties(ev, {
      clientX: { value: 50 },
      clientY: { value: 50 },
      dataTransfer: { value: { getData: (t: string) => (t === PIN_MIME ? JSON.stringify({ node_id: 11 }) : "") } },
    });
    fireEvent(stage, ev);
    expect(p.onDropTarget).toHaveBeenCalledWith({ node_id: 11 }, { x: 0.25, y: 0.5 });
  });

  it("shows an inline notice when the image fails", () => {
    setup();
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByRole("status").textContent).toMatch(/could not be loaded/);
    expect(screen.queryByRole("button", { name: /nas-01/ })).toBeNull();
  });
});
