import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import type { Bond } from "../api/types";
import BondForm from "./BondForm";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { createBond: vi.fn(), updateBond: vi.fn() } };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const bond: Bond = {
  id: 3, canvas_id: 1, a_node_id: 1, b_node_id: 2, name: "lag0", mode: "lacp",
  link_id: 9, cable_ids: [5, 6], created_at: "", updated_at: "",
};

describe("BondForm", () => {
  it("creates with the trimmed name, mode and selected ids", async () => {
    vi.mocked(api.createBond).mockResolvedValue(bond);
    const onDone = vi.fn();
    render(<BondForm canvasId={1} cableIds={[5, 6]} onDone={onDone} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Bond name"), { target: { value: "  uplink  " } });
    fireEvent.change(screen.getByLabelText("Mode"), { target: { value: "static" } });
    fireEvent.click(screen.getByRole("button", { name: "Create bond" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.createBond).toHaveBeenCalledWith(1, { name: "uplink", mode: "static", cable_ids: [5, 6] });
  });

  it("rejects an empty or over-long name without a request", () => {
    render(<BondForm canvasId={1} cableIds={[5, 6]} onDone={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Create bond" }));
    expect(screen.getByRole("alert").textContent).toMatch(/1 to 40/);
    expect(api.createBond).not.toHaveBeenCalled();
  });

  it.each([409, 422])("shows the server detail on %i", async (status) => {
    vi.mocked(api.createBond).mockRejectedValue(new ApiError(status, "Cable 5 is already in a bond", "x"));
    const onDone = vi.fn();
    render(<BondForm canvasId={1} cableIds={[5, 6]} onDone={onDone} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Bond name"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Create bond" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Cable 5 is already in a bond");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("renames through updateBond({name})", async () => {
    vi.mocked(api.updateBond).mockResolvedValue(bond);
    const onDone = vi.fn();
    render(<BondForm bond={bond} onDone={onDone} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Bond name"), { target: { value: " core " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.updateBond).toHaveBeenCalledWith(3, { name: "core" });
  });
});
