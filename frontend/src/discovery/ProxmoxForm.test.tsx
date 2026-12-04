import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api } from "../api/client";
import Discovery from "../pages/Discovery";
import ProxmoxForm from "./ProxmoxForm";

const SECRET = "s3cr3t-value-xyz";
const result = { created: 15, updated: 4, specs_updated: 0, nodes: 3, vms: 12, containers: 4 };

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fill(token = "root@pam!gridhaven") {
  fireEvent.change(screen.getByLabelText("API URL"), { target: { value: "https://pve.lan:8006" } });
  fireEvent.change(screen.getByLabelText("Token ID"), { target: { value: token } });
  fireEvent.change(screen.getByLabelText("Secret"), { target: { value: SECRET } });
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Import inventory" }));

describe("ProxmoxForm", () => {
  it("rejects a bad token id without calling the API", () => {
    const spy = vi.spyOn(api.discovery, "proxmox");
    render(<ProxmoxForm onImported={() => {}} />);
    fill("nope");
    submit();
    expect(screen.getByText("Format is user@realm!tokenname")).toBeTruthy();
    expect(screen.getByLabelText("Token ID").getAttribute("aria-invalid")).toBe("true");
    expect(spy).not.toHaveBeenCalled();
  });

  it("submits the body, clears the secret and never stores it", async () => {
    const spy = vi.spyOn(api.discovery, "proxmox").mockResolvedValue(result);
    const onImported = vi.fn();
    render(<ProxmoxForm onImported={onImported} />);
    fill();
    submit();
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(result));
    expect(spy).toHaveBeenCalledWith({
      base_url: "https://pve.lan:8006",
      token_id: "root@pam!gridhaven",
      secret: SECRET,
      verify_tls: true,
    });
    expect((screen.getByLabelText("Secret") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("API URL") as HTMLInputElement).value).toBe("https://pve.lan:8006");
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(SECRET);
  });

  it("sends verify_tls false when unchecked", async () => {
    const spy = vi.spyOn(api.discovery, "proxmox").mockResolvedValue(result);
    render(<ProxmoxForm onImported={() => {}} />);
    fill();
    fireEvent.click(screen.getByLabelText("Verify TLS certificate"));
    submit();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0].verify_tls).toBe(false);
  });

  it("shows a server error in an alert", async () => {
    vi.spyOn(api.discovery, "proxmox").mockRejectedValue(new ApiError(502, "PVE unreachable", null));
    render(<ProxmoxForm onImported={() => {}} />);
    fill();
    submit();
    expect((await screen.findByRole("alert")).textContent).toBe("PVE unreachable");
  });
});

describe("Discovery page", () => {
  it("shows the import summary after a successful import", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, statusText: "", json: () => Promise.resolve([]) }),
    );
    vi.spyOn(api.discovery, "proxmox").mockResolvedValue(result);
    render(
      <MemoryRouter>
        <Discovery />
      </MemoryRouter>,
    );
    fill();
    submit();
    expect((await screen.findByRole("status", { name: "" })).textContent).toBeTruthy();
    expect(await screen.findByText("3 nodes, 12 VMs, 4 containers. 15 new, 4 updated in the review queue.")).toBeTruthy();
  });
});
