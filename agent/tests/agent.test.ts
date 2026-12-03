import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { OfflineBuffer } from "../src/buffer.js";
import { ExitError, runAgent, type Deps } from "../src/agent.js";
import { HttpError, type ReportResult } from "../src/client.js";
import type { Config } from "../src/config.js";
import type { UpdateDeps } from "../src/selfupdate.js";

const metrics = {
  uptime_s: 5, cpu_pct: 1, load1: 0.1, mem_pct: 2, swap_pct: 0, disks: [], net_rx_bps: 0, net_tx_bps: 0,
};

function setup(over: Partial<Config> = {}) {
  const stateDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gha-")), "s");
  const cfg: Config = {
    url: "http://h", tags: [], intervalS: 30, stateDir, hostRoot: "", once: true,
    docker: null, units: [], updates: null, tlsHosts: [], checks: [], selfUpdate: false, ...over,
  };
  const logs: string[] = [];
  const client = {
    enroll: vi.fn(async () => ({ agent_id: 1, node_id: 7, interval_s: 30, server_time: "" })),
    enrollKey: vi.fn(async () => ({
      agent_id: 1, node_id: 7, interval_s: 30, server_time: "", agent_uid: "server-uid-1234", token: "gha_issued_tok",
    })),
    report: vi.fn<(token: string, body: unknown) => Promise<ReportResult>>(async () => ({ next_in_s: 30 })),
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

  it("buffers failed reports and replays them as backlog after a success", async () => {
    const { cfg, client, deps, stateDir } = setup({ token: "gha_t", once: false });
    let n = 0;
    deps.stopped = () => n >= 4;
    client.report.mockImplementation(async () => {
      n++;
      if (n <= 3) throw new Error("down");
      return { next_in_s: 10 };
    });
    expect(await runAgent(cfg, deps)).toBe(0);
    const calls = client.report.mock.calls as unknown as [string, { backlog?: unknown[] }][];
    expect(calls[3]?.[1].backlog).toHaveLength(3);
    expect(new OfflineBuffer(stateDir).size()).toBe(0);
  });

  it("keeps the buffer when a replay fails", async () => {
    const { cfg, client, deps, stateDir } = setup({ token: "gha_t", once: false });
    let n = 0;
    deps.stopped = () => n >= 3;
    client.report.mockImplementation(async (_t: string, b: unknown) => {
      n++;
      if ((b as { backlog?: unknown[] }).backlog) throw new HttpError(503, "busy");
      throw new Error("down");
    });
    await runAgent(cfg, deps);
    expect(new OfflineBuffer(stateDir).size()).toBe(3);
  });

  it("429 with Retry-After sleeps that long", async () => {
    const { cfg, client, deps } = setup({ token: "gha_t", once: false });
    const sleeps: number[] = [];
    deps.stopped = () => sleeps.length >= 1;
    deps.sleep = async (ms) => {
      sleeps.push(ms);
    };
    client.report.mockImplementation(async () => {
      throw new HttpError(429, "slow down", "20");
    });
    await runAgent(cfg, deps);
    expect(sleeps).toEqual([20000]);
  });

  it("413 halves the backlog batch", async () => {
    const { cfg, client, deps, stateDir } = setup({ token: "gha_t", once: false });
    const seed = new OfflineBuffer(stateDir);
    for (let i = 0; i < 8; i++) seed.push({ sent_at: `2030-01-01T00:00:0${i}Z`, ...metrics });
    let n = 0;
    deps.stopped = () => n >= 3;
    const sizes: number[] = [];
    client.report.mockImplementation(async (_t: string, b: unknown) => {
      n++;
      const len = (b as { backlog?: unknown[] }).backlog?.length ?? 0;
      sizes.push(len);
      if (len > 2) throw new HttpError(413, "too large");
      return { next_in_s: 10 };
    });
    await runAgent(cfg, deps);
    expect(sizes.slice(0, 3)).toEqual([8, 4, 2]);
  });

  it("corrects sent_at by the server clock offset", async () => {
    const { cfg, client, deps, logs } = setup({ token: "gha_t" });
    const serverNow = Date.now() + 120_000;
    client.enroll.mockResolvedValue({
      agent_id: 1, node_id: 7, interval_s: 30, server_time: new Date(serverNow).toISOString(),
    });
    await runAgent(cfg, deps);
    const calls = client.report.mock.calls as unknown as [string, { sent_at: string }][];
    const sent = Date.parse(calls[0]?.[1].sent_at as string);
    expect(Math.abs(sent - serverNow)).toBeLessThan(1000);
    expect(logs.some((l) => /behind the server/.test(l))).toBe(true);
  });

  it("aborting during sleep returns 0 and persists the buffer", async () => {
    const { cfg, client, deps, stateDir } = setup({ token: "gha_t", once: false });
    const ac = new AbortController();
    deps.signal = ac.signal;
    client.report.mockRejectedValue(new Error("down"));
    deps.sleep = async () => {
      ac.abort();
    };
    expect(await runAgent(cfg, deps)).toBe(0);
    expect(client.report).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(stateDir, "buffer.jsonl"))).toBe(true);
    expect(new OfflineBuffer(stateDir).size()).toBe(1);
  });

  it("sends collector errors once, then clears them after success", async () => {
    const { cfg, client, deps } = setup({ token: "gha_t", once: false });
    let calls = 0;
    const good = deps.collect as NonNullable<Deps["collect"]>;
    deps.collect = async (p) => {
      calls++;
      if (calls === 1) throw new Error("proc unreadable");
      return good(p);
    };
    let reports = 0;
    deps.stopped = () => reports >= 2;
    client.report.mockImplementation(async () => {
      reports++;
      return { next_in_s: 10 };
    });
    await runAgent(cfg, deps);
    const sent = client.report.mock.calls as unknown as [string, { errors?: string[] }][];
    expect(sent[0]?.[1].errors).toEqual(["collector: proc unreadable"]);
    expect(sent[1]?.[1].errors).toBeUndefined();
  });

  describe("extras", () => {
    const keys = ["containers", "units", "updates", "certs"];
    const sent = (client: ReturnType<typeof setup>["client"]) =>
      (client.report.mock.calls as unknown as [string, Record<string, unknown>][])[0]?.[1] as Record<string, unknown>;
    const fakes = () => ({
      docker: async () => [{ name: "web", image: "nginx", state: "running", health: "none" as const, status: "Up" }],
      systemd: async () => [{ name: "nginx.service", active: "active", sub: "running" }],
      updates: async () => ({ manager: "apt" as const, checked_at: "2030-01-01T00:00:00.000Z", items: [] }),
      tls: async () => [{ host: "h", port: 443, expires_at: null, days_left: null, issuer: "", subject: "", error: "x" }],
    });

    it("sends none of the keys when everything is disabled", async () => {
      const { cfg, client, deps } = setup({ token: "gha_t" });
      await runAgent(cfg, deps);
      const body = sent(client);
      for (const k of keys) expect(body).not.toHaveProperty(k);
    });

    it("sends all four when enabled", async () => {
      const { cfg, client, deps } = setup({ token: "gha_t" });
      await runAgent(cfg, { ...deps, extras: fakes() });
      const body = sent(client);
      for (const k of keys) expect(body).toHaveProperty(k);
    });

    it("a throwing docker adds an error and the report is still sent", async () => {
      const { cfg, client, deps } = setup({ token: "gha_t" });
      const f = fakes();
      f.docker = async () => {
        throw new Error("socket gone");
      };
      expect(await runAgent(cfg, { ...deps, extras: f })).toBe(0);
      const body = sent(client);
      expect(body).not.toHaveProperty("containers");
      expect(body).toHaveProperty("units");
      expect(body["errors"]).toEqual(["docker: socket gone"]);
    });

    it("never writes extras to the backlog", async () => {
      const { cfg, client, deps, stateDir } = setup({ token: "gha_t" });
      client.report.mockRejectedValueOnce(new HttpError(500, "boom"));
      await runAgent(cfg, { ...deps, extras: fakes() });
      const buf = new OfflineBuffer(stateDir);
      const [item] = buf.peek(5);
      expect(item).toBeDefined();
      for (const k of keys) expect(item).not.toHaveProperty(k);
      expect(JSON.stringify(item)).not.toContain("nginx");
    });
  });

  describe("self-update", () => {
    const offer = { version: "9.9.9", url: "/agent/gridhaven-agent.mjs", sha256: "a".repeat(64) };
    const active = (update: UpdateDeps) => ({
      env: {},
      bundlePath: "/opt/gridhaven-agent/gridhaven-agent.mjs",
      exists: () => false,
      update,
    });
    const fakeUpdate = (): UpdateDeps => ({
      download: async () => new Uint8Array(),
      writeFile: () => {},
      fsync: () => {},
      rename: () => {},
      unlink: () => {},
      log: () => {},
      addError: () => {},
    });

    it("sends self_update only when requested and not blocked", async () => {
      const a = setup({ token: "gha_t", selfUpdate: true });
      a.deps.selfUpdate = active(fakeUpdate());
      await runAgent(a.cfg, a.deps);
      expect((a.client.report.mock.calls[0]?.[1] as { self_update: boolean }).self_update).toBe(true);

      const b = setup({ token: "gha_t", selfUpdate: true });
      b.deps.selfUpdate = { ...active(fakeUpdate()), env: { GRIDHAVEN_IN_DOCKER: "1" } };
      await runAgent(b.cfg, b.deps);
      expect((b.client.report.mock.calls[0]?.[1] as { self_update: boolean }).self_update).toBe(false);
      expect(b.logs.filter((l) => l.includes("self-update requested but skipped: docker"))).toHaveLength(1);

      const c = setup({ token: "gha_t" });
      await runAgent(c.cfg, c.deps);
      expect((c.client.report.mock.calls[0]?.[1] as { self_update: boolean }).self_update).toBe(false);
    });

    it("exits 75 after a successful update", async () => {
      const { cfg, client, deps, logs } = setup({ token: "gha_t", selfUpdate: true, once: false });
      const { createHash } = await import("node:crypto");
      const data = new TextEncoder().encode("new bundle");
      const good = { ...offer, sha256: createHash("sha256").update(data).digest("hex") };
      const u = fakeUpdate();
      u.download = async () => data;
      const rename = vi.fn();
      u.rename = rename;
      deps.selfUpdate = active(u);
      client.report.mockResolvedValue({ next_in_s: 30, update: good });
      expect(await runAgent(cfg, deps)).toBe(75);
      expect(rename).toHaveBeenCalledTimes(1);
      expect(logs.some((l) => l.includes("updated to 9.9.9, restarting"))).toBe(true);
    });

    it("does not retry a failed version", async () => {
      const { cfg, client, deps } = setup({ token: "gha_t", selfUpdate: true, once: false });
      const u = fakeUpdate();
      const download = vi.fn(async () => new Uint8Array([1]));
      u.download = download; // sha will not match
      deps.selfUpdate = active(u);
      let n = 0;
      deps.stopped = () => n >= 3;
      client.report.mockImplementation(async () => {
        n++;
        return { next_in_s: 10, update: offer };
      });
      expect(await runAgent(cfg, deps)).toBe(0);
      expect(client.report).toHaveBeenCalledTimes(3);
      expect(download).toHaveBeenCalledTimes(1);
    });
  });
});
