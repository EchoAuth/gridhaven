import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AddAgentDialog from "./AddAgentDialog";
import { stubFetch } from "./testutil";

const made = {
  id: 9, name: "fleet", prefix: "ghk_ab", canvas_id: null, tags: [], expires_at: null, max_uses: 3,
  uses: 0, created_at: "2026-11-01T00:00:00Z", last_used_at: null, usable: true, key: "ghk_secretvalue",
};

function route(createStatus = 201) {
  return stubFetch((m, url) => {
    if (url === "/api/canvases") return { body: [] };
    if (url === "/api/enrolment-keys" && m === "POST") {
      return createStatus >= 400 ? { status: createStatus, body: { detail: "boom" } } : { status: createStatus, body: made };
    }
    return { status: 204 };
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openSsh() {
  fireEvent.click(screen.getByRole("tab", { name: "Many hosts (SSH)" }));
  fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "fleet" } });
}

describe("AddAgentDialog bulk", () => {
  it("posts max_uses 3 and shows a script with 3 run lines", async () => {
    const f = route();
    const onKeyCreated = vi.fn();
    render(<AddAgentDialog onClose={() => {}} onCreated={() => {}} onKeyCreated={onKeyCreated} />);
    openSsh();
    fireEvent.change(screen.getByLabelText("Hostnames"), { target: { value: "a.lan\nroot@b.lan nas\n# x\nc.lan" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    const area = (await screen.findByLabelText("Bulk SSH script")) as HTMLTextAreaElement;
    const call = f.mock.calls.find((c) => c[0] === "/api/enrolment-keys" && c[1]?.method === "POST")!;
    const body = JSON.parse(call[1].body as string);
    expect(body.max_uses).toBe(3);
    expect(typeof body.expires_at).toBe("string");
    expect(area.value.split("\n").filter((l) => l.startsWith("run "))).toHaveLength(3);
    expect(screen.getByText("This secret is shown once.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
    expect(onKeyCreated).toHaveBeenCalled();
  });

  it("disables submit with no hosts or with errors", () => {
    route();
    render(<AddAgentDialog onClose={() => {}} onCreated={() => {}} />);
    openSsh();
    const btn = screen.getByRole("button", { name: "Create key" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Hostnames"), { target: { value: "bad host!" } });
    expect(screen.getByRole("alert").textContent).toMatch(/line 1/);
    expect(btn.disabled).toBe(true);
  });

  it("shows an API error and keeps the textarea", async () => {
    route(500);
    render(<AddAgentDialog onClose={() => {}} onCreated={() => {}} />);
    openSsh();
    fireEvent.change(screen.getByLabelText("Hostnames"), { target: { value: "a.lan" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(screen.getAllByRole("alert").some((a) => /boom/.test(a.textContent ?? ""))).toBe(true));
    expect((screen.getByLabelText("Hostnames") as HTMLTextAreaElement).value).toBe("a.lan");
  });

  it("creates an Ansible playbook without max_uses", async () => {
    const f = route();
    render(<AddAgentDialog onClose={() => {}} onCreated={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "Ansible" }));
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "fleet" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    const area = (await screen.findByLabelText("Ansible playbook")) as HTMLTextAreaElement;
    const call = f.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(call[1].body as string).max_uses).toBeUndefined();
    expect(area.value).toContain("no_log: true");
  });

  it("switches tabs with the arrow keys", () => {
    route();
    render(<AddAgentDialog onClose={() => {}} onCreated={() => {}} />);
    const one = screen.getByRole("tab", { name: "One host" });
    expect(one.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(one, { key: "ArrowRight" });
    const ssh = screen.getByRole("tab", { name: "Many hosts (SSH)" });
    expect(ssh.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(ssh);
    fireEvent.keyDown(ssh, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "One host" }).getAttribute("aria-selected")).toBe("true");
  });
});
