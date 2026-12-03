import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ExitError, runAgent, type Deps } from "../src/agent.js";
import { HttpError } from "../src/client.js";
import type { Config } from "../src/config.js";

const metrics = {
  uptime_s: 5, cpu_pct: 1, load1: 0.1, mem_pct: 2, swap_pct: 0, disks: [], net_rx_bps: 0, net_tx_bps: 0,
};

function setup(over: Partial<Config> = {}) {
  const stateDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gha-")), "s");
  const cfg: Config = {
    url: "http://h", tags: [], intervalS: 30, stateDir, once: true, ...over,
  };
  const logs: string[] = [];
  const client = {
    enroll: vi.fn(async () => ({ agent_id: 1, node_id: 7, interval_s: 30, server_time: "" })),
    enrollKey: vi.fn(async () => ({
      agent_id: 1, node_id: 7, interval_s: 30, server_time: "", agent_uid: "server-uid-1234", token: "gha_issued_tok",
    })),
    report: vi.fn(async () => ({ next_in_s: 30 })),
  };
  const deps: Deps = {
    client,
    readFile: (p) => (p === "/etc/machine-id" ? "mid\n" : null),
    log: (l) => logs.push(l),
    sleep: async () => {},
    collect: async () => ({ metrics, sample: { at: 0, cpu: { idle: 0, total: 0 }, net: { rx: 0, tx: 0 } } }),
  };
  return { cfg, client, deps, logs, stateDir };
}

describe("runAgent", () => {
  it("token path enrols then reports once", async () => {
    const { cfg, client, deps, logs } = setup({ token: "gha_secret_tok" });
    expect(await runAgent(cfg, deps)).toBe(0);
    expect(client.enroll).toHaveBeenCalledTimes(1);
    expect(client.report).toHaveBeenCalledTimes(1);
    const calls = client.report.mock.calls as unknown as [string, Record<string, unknown>][];
    expect(calls[0]?.[0]).toBe("gha_secret_tok");
    expect(calls[0]?.[1]["public_ip"]).toBeNull();
    expect(logs.join("\n")).not.toMatch(/gh[ak]_/);
  });

  it("key path saves token and uid, then reports with the token", async () => {
    const { cfg, client, deps, logs, stateDir } = setup({ key: "ghk_secret_key" });
    expect(await runAgent(cfg, deps)).toBe(0);
    expect(client.enrollKey).toHaveBeenCalledTimes(1);
    const st = JSON.parse(fs.readFileSync(path.join(stateDir, "state.json"), "utf8"));
    expect(st.token).toBe("gha_issued_tok");
    expect(st.agent_uid).toBe("server-uid-1234");
    const calls = client.report.mock.calls as unknown as [string, { agent_uid: string }][];
    expect(calls[0]?.[0]).toBe("gha_issued_tok");
    expect(calls[0]?.[1].agent_uid).toBe("server-uid-1234");
    expect(logs.join("\n")).not.toMatch(/gh[ak]_/);
    // second run does not use the key again
    await runAgent(cfg, deps);
    expect(client.enrollKey).toHaveBeenCalledTimes(1);
  });

  it("409 triggers exactly one re-enrol", async () => {
    const { cfg, client, deps } = setup({ token: "gha_t" });
    client.report
      .mockRejectedValueOnce(new HttpError(409, "not enrolled"))
      .mockResolvedValueOnce({ next_in_s: 30 });
    expect(await runAgent(cfg, deps)).toBe(0);
    expect(client.enroll).toHaveBeenCalledTimes(2);
    expect(client.report).toHaveBeenCalledTimes(2);
  });

  it("repeated 409 re-enrols only once", async () => {
    const { cfg, client, deps } = setup({ token: "gha_t" });
    client.report.mockRejectedValue(new HttpError(409, "not enrolled"));
    expect(await runAgent(cfg, deps)).toBe(1);
    expect(client.enroll).toHaveBeenCalledTimes(2);
    expect(client.report).toHaveBeenCalledTimes(2);
  });

  it("401 exits with code 2 and no secret in the message", async () => {
    const { cfg, client, deps } = setup({ token: "gha_topsecret" });
    client.report.mockRejectedValue(new HttpError(401, "bad token"));
    const err = await runAgent(cfg, deps).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExitError);
    expect((err as ExitError).code).toBe(2);
    expect((err as ExitError).message).not.toMatch(/topsecret/);
  });

  it("other errors are logged and the loop continues", async () => {
    const { cfg, client, deps, logs } = setup({ token: "gha_t", once: false });
    let n = 0;
    deps.stopped = () => n >= 2;
    client.report.mockImplementation(async () => {
      n++;
      if (n === 1) throw new Error("network down");
      return { next_in_s: 10 };
    });
    expect(await runAgent(cfg, deps)).toBe(0);
    expect(client.report).toHaveBeenCalledTimes(2);
    expect(logs.some((l) => l.includes("report failed: network down"))).toBe(true);
  });
});
