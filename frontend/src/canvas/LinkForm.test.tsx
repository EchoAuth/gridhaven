import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import type { Link } from "../api/types";
import LinkForm from "./LinkForm";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, api: { links: { update: vi.fn(), remove: vi.fn() } } };
});

const link: Link = {
  id: 9,
  canvas_id: 1,
  source_id: 5,
  target_id: 6,
  kind: "ethernet",
  label: "uplink",
  vlan_id: 20,
  speed_mbps: 1000,
  created_at: "",
  updated_at: "",
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const renderForm = (props = {}) =>
  render(<LinkForm link={link} fromLabel="opnsense" toLabel="switch" {...props} />);

describe("LinkForm", () => {
  it("shows both ends and the speed as the canvas prints it", () => {
    renderForm();
    expect(screen.getByText("opnsense")).toBeTruthy();
    expect(screen.getByText("switch")).toBeTruthy();
    expect(screen.getByText("Shown on the canvas as 1G")).toBeTruthy();
  });

  it("sends vlan_id null when VLAN is cleared", async () => {
    vi.mocked(api.links.update).mockResolvedValue({ ...link, vlan_id: null });
    const onSaved = vi.fn();
    renderForm({ onSaved });
    fireEvent.change(screen.getByLabelText("VLAN ID"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.links.update).toHaveBeenCalledWith(9, { vlan_id: null });
  });

  it("blocks an out-of-range VLAN", () => {
    renderForm();
    fireEvent.change(screen.getByLabelText("VLAN ID"), { target: { value: "4095" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText(/1 to 4094/)).toBeTruthy();
    expect(api.links.update).not.toHaveBeenCalled();
  });

  it("deletes after confirm", async () => {
    vi.mocked(api.links.remove).mockResolvedValue(undefined);
    vi.stubGlobal("confirm", vi.fn().mockReturnValue(true));
    const onDeleted = vi.fn();
    renderForm({ onDeleted });
    fireEvent.click(screen.getByRole("button", { name: "Delete link" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(api.links.remove).toHaveBeenCalledWith(9);
  });
});
