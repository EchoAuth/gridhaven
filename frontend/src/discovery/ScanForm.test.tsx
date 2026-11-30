import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ScanForm from "./ScanForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (status: number, body: unknown) =>
  vi.fn().mockResolvedValue({
    ok: status < 400,
    status,
    statusText: "",
    json: () => Promise.resolve(body),
  });

function fill(cidr: string, ports = "") {
  fireEvent.change(screen.getByLabelText("Subnet (CIDR)"), { target: { value: cidr } });
  fireEvent.change(screen.getByLabelText("Ports (optional)"), { target: { value: ports } });
  fireEvent.click(screen.getByRole("button", { name: "Start scan" }));
}

describe("ScanForm", () => {
  it("POSTs cidr and ports on a valid submit", async () => {
    const f = reply(202, { id: 1 });
    vi.stubGlobal("fetch", f);
    const onCreated = vi.fn();
    render(<ScanForm onCreated={onCreated} />);
    fill("192.168.1.0/24", "22, 80,443");
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/discovery/scans");
    expect(JSON.parse(init.body as string)).toEqual({ cidr: "192.168.1.0/24", ports: [22, 80, 443] });
  });

  it("shows an inline error and sends nothing for a bad port", () => {
    const f = reply(202, {});
    vi.stubGlobal("fetch", f);
    render(<ScanForm onCreated={vi.fn()} />);
    fill("10.0.0.0/24", "22,70000");
    expect(screen.getByRole("alert").textContent).toContain("70000");
    expect(f).not.toHaveBeenCalled();
  });

  it("shows the server 422 detail inline", async () => {
    vi.stubGlobal("fetch", reply(422, { detail: "CIDR is too large (max /20)" }));
    const onCreated = vi.fn();
    render(<ScanForm onCreated={onCreated} />);
    fill("10.0.0.0/8");
    expect((await screen.findByRole("alert")).textContent).toContain("too large");
    expect(onCreated).not.toHaveBeenCalled();
  });
});
