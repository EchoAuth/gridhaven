import net from "node:net";
import type { RemoteCheck } from "../config.js";

export interface CheckResult extends RemoteCheck {
  state: "up" | "down";
  latency_ms: number | null;
  detail: string;
}

export interface ChecksIo {
  connect?: (opts: { host: string; port: number }) => net.Socket;
  fetch?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

const BODY_CAP = 64 * 1024;

interface Outcome {
  up: boolean;
  detail: string;
}

function probeTcp(c: RemoteCheck, io: ChecksIo, timeoutMs: number): Promise<Outcome> {
  const connect = io.connect ?? ((o) => net.connect(o));
  return new Promise((resolve) => {
    let done = false;
    let socket: net.Socket | undefined;
    const finish = (o: Outcome): void => {
      if (done) return;
      done = true;
      socket?.destroy();
      resolve(o);
    };
    try {
      socket = connect({ host: c.target, port: c.port as number });
    } catch (e) {
      finish({ up: false, detail: msg(e) });
      return;
    }
    socket.setTimeout(timeoutMs, () => finish({ up: false, detail: "timed out" }));
    socket.once("connect", () => finish({ up: true, detail: "connected" }));
    socket.once("error", (e) => finish({ up: false, detail: msg(e) }));
  });
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < BODY_CAP) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = BODY_CAP - total;
      const part = value.length > room ? value.subarray(0, room) : value;
      chunks.push(part);
      total += part.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function probeHttp(c: RemoteCheck, io: ChecksIo, timeoutMs: number): Promise<Outcome> {
  const f = io.fetch ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await f(c.target, { redirect: "manual", signal: ctl.signal });
    const statusOk = c.expect_status !== undefined ? res.status === c.expect_status : res.status >= 200 && res.status <= 399;
    if (!statusOk) {
      await res.body?.cancel().catch(() => undefined);
      return { up: false, detail: `HTTP ${res.status}` };
    }
    if (c.keyword !== undefined) {
      const body = await readCapped(res);
      if (!body.includes(c.keyword)) return { up: false, detail: `HTTP ${res.status}, keyword not found` };
    } else {
      await res.body?.cancel().catch(() => undefined);
    }
    return { up: true, detail: `HTTP ${res.status}` };
  } catch (e) {
    return { up: false, detail: ctl.signal.aborted ? "timed out" : msg(e) };
  } finally {
    clearTimeout(timer);
  }
}

function msg(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 200);
}

/** Probes every check concurrently; each gets `timeoutMs` (5 s by default). */
export function runChecks(checks: RemoteCheck[], io: ChecksIo = {}): Promise<CheckResult[]> {
  const timeoutMs = io.timeoutMs ?? 5000;
  const now = io.now ?? Date.now;
  return Promise.all(
    checks.map(async (c) => {
      const started = now();
      const o = c.kind === "tcp" ? await probeTcp(c, io, timeoutMs) : await probeHttp(c, io, timeoutMs);
      return {
        ...c,
        state: o.up ? "up" : "down",
        latency_ms: o.up ? Math.max(0, Math.round(now() - started)) : null,
        detail: o.detail.slice(0, 200),
      } satisfies CheckResult;
    }),
  );
}
