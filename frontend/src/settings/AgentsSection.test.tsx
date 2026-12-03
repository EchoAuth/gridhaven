import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AgentsSection from "./AgentsSection";
import { stubFetch, type Handler } from "./testutil";

const agent = (o = {}) => ({
  id: 10, name: "web", hostname: "web.lan", version: "0.3.1", last_seen_at: "2026-11-01T00:00:00Z",
  node_id: null, online: true, machine_id: "m", ...o,
});
const tok = (o = {}) => ({
  id: 1, name: "web", prefix: "gha_ab12cd34", tags: ["edge"], canvas_id: null, enrolment_key_id: null,
  created_at: "2026-11-01T00:00:00Z", last_used_at: null, agent: agent(), ...o,
});
const key = (o = {}) => ({
  id: 5, name: "fleet", prefix: "ghk_zz99", canvas_id: null, tags: [], expires_at: null, max_uses: null,
  uses: 0, created_at: "2026-11-01T00:00:00Z", last_used_at: null, usable: true, ...o,
});

let release: { status?: number; body?: unknown } = {
  body: { latest_version: null, sha256: null, outdated: 0, total: 0, rollout_pct: 100, rollout_source: "env", eligible: 0 },
};

function route(over: Record<string, Handler> = {}, tokens: unknown[] = [tok()], keys: unknown[] = []) {
  return stubFetch((m, url, body) => {
    for (const [k, h] of Object.entries(over)) if (`${m} ${url}` === k) return h(m, url, body);
    if (url === "/api/agent-tokens" && m === "GET") return { body: tokens };
    if (url === "/api/agent-release") return release;
    if (url === "/api/enrolment-keys" && m === "GET") return { body: keys };
    if (url === "/api/canvases") return { body: [{ id: 2, name: "Lab" }] };
    return { status: 204 };
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const posts = (f: ReturnType<typeof stubFetch>, method: string, url: string) =>
  f.mock.calls.filter((c) => c[1]?.method === method && c[0] === url);

describe("AgentsSection release", () => {
  it("shows the latest version and the Outdated chip", async () => {
    release = { body: { latest_version: "0.4.0", sha256: null, outdated: 1, total: 2 } };
    route({}, [
      tok({ agent: agent({ outdated: true }) }),
      tok({ id: 2, name: "db", prefix: "gha_db", agent: agent({ id: 11, name: "db", version: "0.4.0" }) }),
    ]);
    render(<AgentsSection />);
    expect(await screen.findByText("Latest agent version:", { exact: false })).toBeTruthy();
    expect(await screen.findByText("0.4.0", { selector: "p span" })).toBeTruthy();
    const chips = screen.getAllByText("Outdated");
    expect(chips).toHaveLength(1);
    expect(chips[0].getAttribute("title")).toBe("Latest is 0.4.0");
  });

  it("says Unknown when no release is known", async () => {
    release = { body: { latest_version: null, sha256: null, outdated: 0, total: 1 } };
    route();
    render(<AgentsSection />);
    expect(await screen.findByText("Unknown")).toBeTruthy();
    expect(screen.queryByText("Outdated")).toBeNull();
  });

  it("leaves the line out when the lookup fails", async () => {
    release = { status: 500, body: { detail: "boom" } };
    route();
    render(<AgentsSection />);
    expect(await screen.findByText("web.lan")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Latest agent version:", { exact: false })).toBeNull());
  });
});

describe("AgentsSection list", () => {
  it("renders online, offline and never rows with text", async () => {
    route({}, [
      tok(),
      tok({ id: 2, name: "db", prefix: "gha_db", agent: agent({ id: 11, name: "db", online: false }) }),
      tok({ id: 3, name: "pending", prefix: "gha_pe", agent: null }),
    ]);
    render(<AgentsSection />);
    expect(await screen.findByText("Online")).toBeTruthy();
    expect(screen.getByText("Offline")).toBeTruthy();
    expect(screen.getByText("Never connected")).toBeTruthy();
    expect(screen.getByText("gha_ab12cd34…")).toBeTruthy();
    expect(screen.getAllByText("edge").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /^Rename/ }).length).toBe(2);
  });

  it("shows loading skeleton, then the empty state", async () => {
    route({}, []);
    render(<AgentsSection />);
    expect(screen.getByLabelText("Loading agents")).toBeTruthy();
    expect(await screen.findByText(/No agents yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add agent" })).toBeTruthy();
  });

  it("shows an error with Retry", async () => {
    let fail = true;
    stubFetch((_m, url) => {
      if (url === "/api/agent-tokens") return fail ? { status: 500, body: { detail: "boom" } } : { body: [] };
      if (url === "/api/agent-release")
        return { body: { latest_version: null, sha256: null, outdated: 0, total: 0, rollout_pct: 100, rollout_source: "env", eligible: 0 } };
      return { body: [] };
    });
    render(<AgentsSection />);
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.some((a) => a.textContent?.includes("Retry"))).toBe(true);
    fail = false;
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    expect(await screen.findByText(/No agents yet/)).toBeTruthy();
  });
});

describe("Add agent dialog", () => {
  it("creates, shows the secret once and removes it on close", async () => {
    const f = route({
      "POST /api/agent-tokens": () => ({ status: 201, body: { ...tok({ id: 9, name: "vps", tags: ["a", "b"], agent: null }), token: "gha_SECRET123" } }),
    }, []);
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Add agent" }));
    const dlg = screen.getByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText("Agent name"), { target: { value: " vps " } });
    await waitFor(() => expect(within(dlg).getByRole("option", { name: "Lab" })).toBeTruthy());
    fireEvent.change(within(dlg).getByLabelText("Canvas (optional)"), { target: { value: "2" } });
    fireEvent.change(within(dlg).getByLabelText("Tags (comma separated)"), { target: { value: "a, b" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Create agent" }));
    const cmd = (await screen.findByLabelText("Install command")) as HTMLInputElement;
    expect(cmd.value).toContain("--token gha_SECRET123");
    expect(cmd.value).toContain("--tags a,b");
    const env = screen.getByLabelText("Env file") as HTMLTextAreaElement;
    expect(env.tagName).toBe("TEXTAREA");
    expect(env.value.split("\n").filter(Boolean)).toHaveLength(2);
    expect(env.value).toContain("GRIDHAVEN_AGENT_TOKEN=gha_SECRET123");
    expect(screen.getByText(/This secret is shown once/)).toBeTruthy();
    expect(JSON.parse(posts(f, "POST", "/api/agent-tokens")[0][1].body)).toEqual({ name: "vps", canvas_id: 2, tags: ["a", "b"] });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.innerHTML).not.toContain("SECRET123");
  });

  it("rejects a blank name without a request", async () => {
    const f = route({}, []);
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Add agent" }));
    fireEvent.click(screen.getByRole("button", { name: "Create agent" }));
    expect(screen.getByText("Enter an agent name.")).toBeTruthy();
    expect(posts(f, "POST", "/api/agent-tokens").length).toBe(0);
  });

  it("closes on Escape and returns focus to Add agent", async () => {
    route({}, []);
    render(<AgentsSection />);
    const btn = await screen.findByRole("button", { name: "Add agent" });
    btn.focus();
    fireEvent.click(btn);
    const dlg = screen.getByRole("dialog");
    expect(dlg.getAttribute("aria-modal")).toBe("true");
    fireEvent.keyDown(dlg, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add agent" }));
  });
});

describe("rename", () => {
  it("sends PATCH on Enter and updates the row", async () => {
    const f = route({ "PATCH /api/agents/10": (_m, _u, b) => ({ body: agent({ name: (b as { name: string }).name }) }) });
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename web" }));
    const input = screen.getByLabelText("Agent name");
    fireEvent.change(input, { target: { value: "edge-1" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("edge-1")).toBeTruthy();
    expect(JSON.parse(posts(f, "PATCH", "/api/agents/10")[0][1].body)).toEqual({ name: "edge-1" });
  });

  it("shows Name already used on 409", async () => {
    route({ "PATCH /api/agents/10": () => ({ status: 409, body: { detail: "Name already used" } }) });
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename web" }));
    const input = screen.getByLabelText("Agent name");
    fireEvent.change(input, { target: { value: "dup" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText("Name already used")).toBeTruthy();
  });

  it("cancels on Escape without a request", async () => {
    const f = route();
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename web" }));
    const input = screen.getByLabelText("Agent name");
    fireEvent.change(input, { target: { value: "zzz" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByLabelText("Agent name")).toBeNull();
    expect(f.mock.calls.filter((c) => c[1]?.method === "PATCH").length).toBe(0);
  });
});

describe("rotate and revoke", () => {
  it("rotates after confirm and shows the new secret", async () => {
    const f = route({
      "POST /api/agent-tokens/1/rotate": () => ({ status: 200, body: { ...tok({ prefix: "gha_new" }), token: "gha_ROTATED" } }),
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<AgentsSection />);
    const btn = await screen.findByRole("button", { name: "Rotate token for web" });
    fireEvent.click(btn);
    expect(posts(f, "POST", "/api/agent-tokens/1/rotate").length).toBe(0);
    fireEvent.click(btn);
    const cmd = (await screen.findByLabelText("Install command")) as HTMLInputElement;
    expect(cmd.value).toContain("--token gha_ROTATED");
    expect(confirm).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(document.body.innerHTML).not.toContain("ROTATED");
  });

  it("revokes only after confirm", async () => {
    const f = route();
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<AgentsSection />);
    const btn = await screen.findByRole("button", { name: "Revoke web" });
    fireEvent.click(btn);
    expect(f.mock.calls.filter((c) => c[1]?.method === "DELETE").length).toBe(0);
    expect(confirm.mock.calls[0][0]).toContain("web");
    fireEvent.click(btn);
    await waitFor(() => expect(posts(f, "DELETE", "/api/agent-tokens/1").length).toBe(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke web" })).toBeNull());
  });
});

describe("enrolment keys", () => {
  it("lists uses and unusable labels", async () => {
    route({}, [], [
      key(),
      key({ id: 6, name: "old", uses: 3, max_uses: 3, usable: false }),
      key({ id: 7, name: "lapsed", expires_at: "2020-01-01T00:00:00Z", usable: false }),
    ]);
    render(<AgentsSection />);
    expect((await screen.findAllByText("0 / unlimited")).length).toBe(2);
    expect(screen.getByText("3 / 3")).toBeTruthy();
    expect(screen.getByText("Used up")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
  });

  it("sends optional fields only when filled and shows a --key command", async () => {
    const f = route({
      "POST /api/enrolment-keys": () => ({ status: 201, body: { ...key({ id: 8 }), key: "ghk_SECRETKEY" } }),
    });
    render(<AgentsSection />);
    await screen.findByText("No enrolment keys.");
    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "fleet" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    const cmd = (await screen.findByLabelText("Fleet install command")) as HTMLInputElement;
    expect(cmd.value).toContain("--key ghk_SECRETKEY");
    expect(cmd.value).toContain("--name vps-1");
    expect(JSON.parse(posts(f, "POST", "/api/enrolment-keys")[0][1].body)).toEqual({ name: "fleet", canvas_id: null, tags: [] });

    fireEvent.change(screen.getByLabelText("Key name"), { target: { value: "second" } });
    fireEvent.change(screen.getByLabelText("Max uses (optional)"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Expires on (optional)"), { target: { value: "2999-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(posts(f, "POST", "/api/enrolment-keys").length).toBe(2));
    const body = JSON.parse(posts(f, "POST", "/api/enrolment-keys")[1][1].body);
    expect(body.max_uses).toBe(5);
    expect(typeof body.expires_at).toBe("string");
  });

  it("revokes a key after confirm", async () => {
    const f = route({}, [], [key()]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<AgentsSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke key fleet" }));
    await waitFor(() => expect(posts(f, "DELETE", "/api/enrolment-keys/5").length).toBe(1));
  });
});
