import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SnmpConfig } from "../api/types";
import { mockApi, type Call, type Handler } from "../test/mockApi";
import SnmpSection from "./SnmpSection";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => vi.unstubAllGlobals());

const cfg = (over: Partial<SnmpConfig> = {}): SnmpConfig => ({
  node_id: 4,
  enabled: true,
  version: "2c",
  host: "10.0.0.2",
  port: 161,
  interval_s: 300,
  timeout_s: 2,
  v3_user: "",
  v3_auth_proto: "sha",
  v3_priv_proto: "aes",
  has_secret: true,
  last_poll_at: new Date(Date.now() - 180_000).toISOString(),
  last_ok_at: new Date(Date.now() - 180_000).toISOString(),
  last_error: "",
  ...over,
});

const NOT_FOUND = { status: 404, body: { detail: "SNMP is not configured for this node" } };

function setup(handler: Handler, props: Partial<React.ComponentProps<typeof SnmpSection>> = {}) {
  const calls: Call[] = mockApi(handler);
  const p = { nodeId: 4, nodeIp: "10.0.0.2", readOnly: false, onPolled: vi.fn(), onPickModel: vi.fn(), ...props };
  render(<SnmpSection {...p} />);
  return { calls, props: p };
}

describe("SnmpSection", () => {
  it("renders nothing when read-only and does not fetch", () => {
    const { calls } = setup(() => undefined, { readOnly: true });
    expect(screen.queryByText("SNMP")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("shows a skeleton while loading", () => {
    setup(() => undefined);
    expect(screen.getByRole("status", { name: "Loading SNMP settings" })).toBeTruthy();
  });

  it("shows the empty state on 404 and opens the setup form", async () => {
    setup(() => NOT_FOUND);
    expect(await screen.findByText(/Poll this device read-only over SNMP/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Set up SNMP" }));
    expect(screen.getByLabelText("Community")).toBeTruthy();
    expect(screen.getByLabelText("Host").getAttribute("placeholder")).toBe("10.0.0.2");
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("shows an error with Retry", async () => {
    let n = 0;
    setup(() => (n++ === 0 ? { status: 500, body: { detail: "boom" } } : { body: cfg() }));
    expect(await screen.findByText(/boom/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Last poll")).toBeTruthy();
  });

  it("summarises the config and the danger line", async () => {
    setup(() => ({ body: cfg({ last_error: "timeout" }) }));
    expect((await screen.findAllByText("3m ago", { selector: "dd" })).length).toBe(2);
    expect(screen.getByText("10.0.0.2:161")).toBeTruthy();
    expect(screen.getByText("300s")).toBeTruthy();
    expect(screen.getByText("timeout")).toBeTruthy();
  });

  it("saves without empty secret fields, never prefilling secrets", async () => {
    const { calls } = setup(() => ({ body: cfg() }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const community = screen.getByLabelText("Community") as HTMLInputElement;
    expect(community.value).toBe("");
    expect(community.placeholder).toBe("Stored, leave blank to keep");
    expect(community.type).toBe("password");
    fireEvent.change(screen.getByLabelText("Interval (s)"), { target: { value: "120" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/api/nodes/4/snmp");
    expect(put.body).toEqual({ enabled: true, version: "2c", host: "10.0.0.2", port: 161, interval_s: 120, timeout_s: 2 });
    expect(put.body).not.toHaveProperty("community");
  });

  it("sends a typed community and the v3 fields", async () => {
    const { calls } = setup(() => NOT_FOUND);
    fireEvent.click(await screen.findByRole("button", { name: "Set up SNMP" }));
    expect((screen.getByLabelText("Community") as HTMLInputElement).placeholder).toBe("");
    fireEvent.change(screen.getByLabelText("Community"), { target: { value: "public" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ version: "2c", community: "public" });
    cleanup();

    const v3 = setup(() => NOT_FOUND);
    fireEvent.click(await screen.findByRole("button", { name: "Set up SNMP" }));
    fireEvent.click(screen.getByLabelText("v3"));
    fireEvent.change(screen.getByLabelText("User"), { target: { value: "ops" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(v3.calls.some((c) => c.method === "PUT")).toBe(true));
    const body = v3.calls.find((c) => c.method === "PUT")!.body as Record<string, unknown>;
    expect(body).toMatchObject({ version: "3", v3_user: "ops", v3_auth_proto: "sha", v3_priv_proto: "aes" });
    expect(body).not.toHaveProperty("v3_auth_key");
    expect(body).not.toHaveProperty("community");
  });

  it("shows a 422 inline at its field", async () => {
    setup((_url, init) =>
      init.method === "PUT"
        ? { status: 422, body: { detail: [{ loc: ["body", "interval_s"], msg: "must be at least 60" }] } }
        : NOT_FOUND,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Set up SNMP" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/must be at least 60/)).toBeTruthy();
    expect(screen.getByLabelText("Interval (s)").getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a plain 422 message at the top of the form", async () => {
    setup((_url, init) =>
      init.method === "PUT" ? { status: 422, body: { detail: "v3_priv_proto needs an auth protocol" } } : NOT_FOUND,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Set up SNMP" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("needs an auth protocol");
  });

  it("removes only after a confirm step", async () => {
    const { calls } = setup(() => ({ body: cfg() }));
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirm remove" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("Test shows sys_name and interface count", async () => {
    setup((url, init) =>
      url.endsWith("/snmp/test") && init.method === "POST"
        ? { body: { ok: true, sys_name: "core-sw", sys_descr: "", interfaces: 28, error: "" } }
        : { body: cfg() },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Test" }));
    expect(await screen.findByText(/core-sw/)).toBeTruthy();
    expect(screen.getByText("28")).toBeTruthy();
  });

  it("Test shows the error inline", async () => {
    setup((url, init) =>
      url.endsWith("/snmp/test") && init.method === "POST"
        ? { body: { ok: false, sys_name: "", sys_descr: "", interfaces: 0, error: "no response" } }
        : { body: cfg() },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Test" }));
    expect(await screen.findByText(/no response/)).toBeTruthy();
  });

  it("Poll now shows results and refetches", async () => {
    const { calls, props } = setup((url, init) =>
      url.endsWith("/snmp/poll") && init.method === "POST"
        ? {
            body: {
              ok: true,
              error: "",
              ports_matched: 24,
              ports_unmatched: ["Vlan1", "Null0"],
              snmp: null,
              lldp: { accepted: 5, resolved: 3, unresolved: 2, removed: 0, rejected: [] },
              mac: { accepted: 9, resolved: 7, unresolved: 2, removed: 0, rejected: [] },
            },
          }
        : { body: cfg() },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Poll now" }));
    expect(await screen.findByText("LLDP: 3 resolved, 2 unresolved")).toBeTruthy();
    expect(screen.getByText("MAC: 7 resolved, 2 unresolved")).toBeTruthy();
    expect(screen.getByText("24")).toBeTruthy();
    expect(props.onPolled).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === "GET" && c.url === "/api/nodes/4/snmp").length).toBeGreaterThan(1);
  });

  it("disables the buttons while a poll is in flight", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const reply = (body: unknown) => ({ ok: true, status: 200, statusText: "", json: () => Promise.resolve(body) });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit = {}) =>
        url.endsWith("/snmp/poll") && init.method === "POST"
          ? gate.then(() => reply({ ok: true, error: "", ports_matched: 1, ports_unmatched: [], snmp: null, lldp: null, mac: null }))
          : Promise.resolve(reply(cfg())),
      ),
    );
    render(<SnmpSection nodeId={4} nodeIp="" readOnly={false} />);
    const poll = await screen.findByRole("button", { name: "Poll now" });
    fireEvent.click(poll);
    await waitFor(() => expect((screen.getByRole("button", { name: "Test" }) as HTMLButtonElement).disabled).toBe(true));
    expect((poll as HTMLButtonElement).disabled).toBe(true);
    expect(poll.getAttribute("aria-busy")).toBe("true");
    release();
    await waitFor(() => expect((poll as HTMLButtonElement).disabled).toBe(false));
  });

  it("a 409 on poll shows the model hint with a link to the device form", async () => {
    const { props } = setup((url, init) =>
      url.endsWith("/snmp/poll") && init.method === "POST"
        ? { status: 409, body: { detail: "Node has no device model" } }
        : { body: cfg() },
    );
    fireEvent.click(await screen.findByRole("button", { name: "Poll now" }));
    expect(await screen.findByText(/Pick a device model first/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open the device form" }));
    expect(props.onPickModel).toHaveBeenCalled();
    expect(props.onPolled).not.toHaveBeenCalled();
  });
});
