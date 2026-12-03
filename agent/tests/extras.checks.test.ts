import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { runChecks } from "../src/extras/checks.js";
import type { RemoteCheck } from "../src/config.js";

const servers: net.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

const http = (extra: Partial<RemoteCheck> = {}): RemoteCheck => ({
  key: "k",
  kind: "http",
  target: "http://svc.test/",
  ...extra,
});
const reply = (status: number, body = "") => async () => new Response(body, { status });

describe("runChecks tcp", () => {
  it("is up when the port accepts and down when it refuses", async () => {
    const srv = net.createServer((s) => s.end());
    servers.push(srv);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const port = (srv.address() as net.AddressInfo).port;
    const dead = net.createServer();
    await new Promise<void>((r) => dead.listen(0, "127.0.0.1", r));
    const deadPort = (dead.address() as net.AddressInfo).port;
    await new Promise<void>((r) => dead.close(() => r()));
    const [up, down] = await runChecks([
      { key: "a", kind: "tcp", target: "127.0.0.1", port },
      { key: "b", kind: "tcp", target: "127.0.0.1", port: deadPort },
    ]);
    expect(up?.state).toBe("up");
    expect(up?.latency_ms).toBeTypeOf("number");
    expect(down?.state).toBe("down");
    expect(down?.latency_ms).toBeNull();
  });

  it("times out on a silent host", async () => {
    const [r] = await runChecks([{ key: "a", kind: "tcp", target: "10.255.255.1", port: 81 }], {
      connect: () => new net.Socket(),
      timeoutMs: 30,
    });
    expect(r?.state).toBe("down");
    expect(r?.detail).toBe("timed out");
  });
});

describe("runChecks http", () => {
  it("uses 200..399 by default and an exact status when set", async () => {
    const io = (s: number) => ({ fetch: reply(s) as unknown as typeof fetch });
    expect((await runChecks([http()], io(200)))[0]?.state).toBe("up");
    expect((await runChecks([http()], io(404)))[0]?.state).toBe("down");
    expect((await runChecks([http()], io(500)))[0]?.detail).toBe("HTTP 500");
    expect((await runChecks([http({ expect_status: 404 })], io(404)))[0]?.state).toBe("up");
    expect((await runChecks([http({ expect_status: 204 })], io(200)))[0]?.state).toBe("down");
  });

  it("counts a redirect as up and does not follow it", async () => {
    let opts: RequestInit | undefined;
    const f = (async (_u: string, o?: RequestInit) => {
      opts = o;
      return new Response(null, { status: 302 });
    }) as unknown as typeof fetch;
    const [r] = await runChecks([http()], { fetch: f });
    expect(r?.state).toBe("up");
    expect(opts?.redirect).toBe("manual");
  });

  it("fails on a keyword miss and passes on a hit", async () => {
    const io = { fetch: reply(200, "hello world") as unknown as typeof fetch };
    expect((await runChecks([http({ keyword: "world" })], io))[0]?.state).toBe("up");
    const miss = (await runChecks([http({ keyword: "nope" })], io))[0];
    expect(miss?.state).toBe("down");
    expect(miss?.detail).toContain("keyword");
  });

  it("only reads the first 64 KiB", async () => {
    const body = "a".repeat(64 * 1024) + "needle";
    const io = { fetch: reply(200, body) as unknown as typeof fetch };
    expect((await runChecks([http({ keyword: "needle" })], io))[0]?.state).toBe("down");
    const early = "needle" + "a".repeat(70_000);
    expect((await runChecks([http({ keyword: "needle" })], { fetch: reply(200, early) as unknown as typeof fetch }))[0]?.state).toBe("up");
  });

  it("is down on a network error and on timeout", async () => {
    const boom = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    expect((await runChecks([http()], { fetch: boom }))[0]?.detail).toBe("ECONNREFUSED");
    const hang = ((_u: string, o?: RequestInit) =>
      new Promise((_, rej) => o?.signal?.addEventListener("abort", () => rej(new Error("aborted"))))) as unknown as typeof fetch;
    const r = (await runChecks([http()], { fetch: hang, timeoutMs: 20 }))[0];
    expect(r?.state).toBe("down");
    expect(r?.detail).toBe("timed out");
  });
});
