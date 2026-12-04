import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { filledSpecs } from "./fixtures";

const { putNodeSpecs } = vi.hoisted(() => ({ putNodeSpecs: vi.fn() }));
vi.mock("../api/client", async (orig) => ({
  ...(await orig<typeof import("../api/client")>()),
  putNodeSpecs,
}));

import SpecsForm, { validateSpecs, type SpecsFormValues } from "./SpecsForm";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const base: SpecsFormValues = {
  cpu_model: "",
  cpu_cores: "",
  cpu_threads: "",
  ram_installed_gb: "",
  ram_slots_total: "",
  ram_slots_free: "",
  storage: [],
  nics: [],
};

describe("validateSpecs", () => {
  it("accepts an empty form", () => {
    expect(validateSpecs(base)).toEqual({});
  });
  it("rejects threads below cores", () => {
    expect(validateSpecs({ ...base, cpu_cores: "8", cpu_threads: "4" }).cpu_threads).toBeTruthy();
  });
  it("rejects free slots above total", () => {
    expect(validateSpecs({ ...base, ram_slots_total: "2", ram_slots_free: "3" }).ram_slots_free).toBeTruthy();
  });
  it("rejects non-integers and negatives", () => {
    const e = validateSpecs({ ...base, cpu_cores: "-1", ram_installed_gb: "1.5" });
    expect(e.cpu_cores).toBeTruthy();
    expect(e.ram_installed_gb).toBeTruthy();
  });
  it("rejects a bad MAC, and a storage row without device or size", () => {
    const e = validateSpecs({
      ...base,
      nics: [{ key: 1, name: "eno1", mac: "aa:bb:cc", speed: "" }],
      storage: [{ key: 2, device: " ", kind: "nvme", size: "0", health: "ok" }],
    });
    expect(e["nics.0.mac"]).toBeTruthy();
    expect(e["storage.0.device"]).toBeTruthy();
    expect(e["storage.0.size"]).toBeTruthy();
  });
});

describe("SpecsForm", () => {
  it("lists non-manual rows read-only and sends only manual rows and changed scalars", async () => {
    putNodeSpecs.mockResolvedValue(filledSpecs);
    const onSaved = vi.fn();
    render(<SpecsForm nodeId={7} specs={filledSpecs} onSaved={onSaved} onCancel={() => {}} />);
    expect(screen.getByText("from Agent, not editable")).toBeTruthy();
    expect(screen.getByText("from SNMP, not editable")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("RAM (GB)"), { target: { value: "64" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(putNodeSpecs).toHaveBeenCalledTimes(1));
    expect(putNodeSpecs).toHaveBeenCalledWith(7, {
      ram_installed_gb: 64,
      storage: [{ device: "sda", kind: "hdd", size_gb: 2000, health: "warn" }],
      nics: [],
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(filledSpecs));
  });

  it("blocks save on client errors and shows them inline", () => {
    render(<SpecsForm nodeId={7} specs={filledSpecs} onSaved={() => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("Threads"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Threads can't be fewer than cores")).toBeTruthy();
    expect(putNodeSpecs).not.toHaveBeenCalled();
  });

  it("shows the server 422 detail and stays open", async () => {
    putNodeSpecs.mockRejectedValue(new ApiError(422, "Unprocessable", "ram_slots_free exceeds ram_slots_total"));
    render(<SpecsForm nodeId={7} specs={filledSpecs} onSaved={() => {}} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("ram_slots_free exceeds ram_slots_total");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("adds and removes manual NIC rows", () => {
    render(<SpecsForm nodeId={7} specs={filledSpecs} onSaved={() => {}} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Add NIC" }));
    expect(screen.getByLabelText("NIC 1 name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove NIC 1" }));
    expect(screen.queryByLabelText("NIC 1 name")).toBeNull();
  });
});
