import fs from "node:fs";
import path from "node:path";
import { OfflineBuffer } from "./buffer.js";
import { parseServerTime } from "./clock.js";
import { Client, type FetchFn } from "./client.js";
import { ConfigError, loadConfig, type ReadFile } from "./config.js";

export type Status = "ok" | "warn" | "fail";

export interface DoctorDeps {
  env: Record<string, string | undefined>;
  readFile: ReadFile;
  fetchFn?: FetchFn;
  print: (line: string) => void;
  nowMs?: () => number;
}

/** `gha_****` plus the last 4 characters; short secrets show only the prefix. */
export function maskSecret(secret: string): string {
  const prefix = secret.slice(0, 4);
  return secret.length > 12 ? `${prefix}****${secret.slice(-4)}` : `${prefix}****`;
}

function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "::1" || host === "[::1]" || /^127\./.test(host);
}

function nearestDir(dir: string): string | null {
  let cur = path.resolve(dir);
  for (;;) {
    try {
      if (fs.statSync(cur).isDirectory()) return cur;
    } catch {
      // keep walking up
    }
    const up = path.dirname(cur);
    if (up === cur) return null;
    cur = up;
  }
}

export async function runDoctor(argv: string[], deps: DoctorDeps): Promise<number> {
  let failed = false;
  const line = (status: Status, name: string, detail: string): void => {
    if (status === "fail") failed = true;
    deps.print(`${status.padEnd(4)}  ${name.padEnd(9)} ${detail}`);
  };

  let cfg;
  try {
    cfg = loadConfig(argv, deps.env, deps.readFile);
    line("ok", "config", "loaded");
  } catch (e) {
    line("fail", "config", e instanceof ConfigError ? e.message : (e as Error).message);
    return 1;
  }

  const parsed = new URL(cfg.url);
  if (parsed.protocol === "https:") line("ok", "url", "https");
  else if (isLocalHost(parsed.hostname)) line("ok", "url", "http on localhost");
  else line("warn", "url", "http sends the token in clear text; use https");

  let serverDate: string | null = null;
  const client = new Client(cfg.url, deps.fetchFn, (d) => {
    serverDate = d;
  });
  const now = deps.nowMs ?? Date.now;
  const started = now();
  let reachable = false;
  try {
    await client.ping();
    reachable = true;
    line("ok", "health", `reachable (${Math.max(0, Math.round(now() - started))} ms)`);
  } catch (e) {
    line("fail", "health", `unreachable: ${(e as Error).message}`);
  }

  const serverMs = parseServerTime(serverDate);
  if (!reachable && serverMs === null) {
    line("warn", "clock", "skipped, server not reachable");
  } else if (serverMs === null) {
    line("warn", "clock", "server sent no Date header");
  } else {
    const off = serverMs - now();
    const secs = Math.round(off / 100) / 10;
    const text = `offset ${secs > 0 ? "+" : ""}${secs} s`;
    if (Math.abs(off) > 300_000) line("fail", "clock", `${text}; fix the system time`);
    else if (Math.abs(off) > 30_000) line("warn", "clock", `${text}; timestamps are corrected`);
    else line("ok", "clock", text);
  }

  if (cfg.token) line("ok", "token", `agent token ${maskSecret(cfg.token)}`);
  else if (cfg.key) line("ok", "token", `enrolment key ${maskSecret(cfg.key)}`);
  else line("fail", "token", "no token or key");

  const dir = nearestDir(cfg.stateDir);
  let writable = false;
  if (dir) {
    try {
      fs.accessSync(dir, fs.constants.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
  }
  if (writable) line("ok", "state", `${cfg.stateDir} writable`);
  else line("fail", "state", `${cfg.stateDir} is not writable`);

  try {
    const buf = new OfflineBuffer(cfg.stateDir);
    const bad = buf.corrupt > 0 ? `, ${buf.corrupt} unreadable lines skipped` : "";
    line(buf.corrupt > 0 ? "warn" : "ok", "buffer", `${buf.size()} samples waiting${bad}`);
  } catch (e) {
    line("warn", "buffer", `cannot read: ${(e as Error).message}`);
  }

  if (cfg.docker) {
    if (fs.existsSync(cfg.docker.socket)) line("ok", "docker", `socket ${cfg.docker.socket}`);
    else line("warn", "docker", `socket ${cfg.docker.socket} not found`);
  }
  if (cfg.units.length > 0) line("ok", "systemd", `${cfg.units.length} units: ${cfg.units.join(", ")}`.slice(0, 120));
  if (cfg.updates) line("ok", "updates", `checked every ${cfg.updates.everyS} s`);
  if (cfg.tlsHosts.length > 0) {
    line("ok", "tls", `${cfg.tlsHosts.length} hosts: ${cfg.tlsHosts.map((h) => `${h.host}:${h.port}`).join(", ")}`.slice(0, 120));
  }
  if (cfg.checks.length > 0) {
    line("ok", "checks", `${cfg.checks.length} entries: ${cfg.checks.map((c) => c.key).join("; ")}`.slice(0, 120));
  }

  return failed ? 1 : 0;
}
