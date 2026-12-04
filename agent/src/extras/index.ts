import fs from "node:fs";
import path from "node:path";
import type { Config } from "../config.js";
import { fetchContainers, type Container } from "./docker.js";
import { defaultExec, type Exec, type Which } from "./exec.js";
import { createHardwareCollector, type Hardware } from "./hardware.js";
import { runChecks, type CheckResult } from "./checks.js";
import { collectUnits, type Unit } from "./systemd.js";
import { createTlsCollector, type Cert } from "./tls.js";
import { createUpdatesCollector, type Updates } from "./updates.js";

export interface Extras {
  docker?: () => Promise<Container[]>;
  systemd?: () => Promise<Unit[]>;
  updates?: () => Promise<Updates>;
  tls?: () => Promise<Cert[]>;
  checks?: () => Promise<CheckResult[]>;
  hardware?: () => Promise<Hardware | undefined>;
}
export interface ExtraFields {
  containers?: Container[];
  units?: Unit[];
  updates?: Updates;
  certs?: Cert[];
  checks?: CheckResult[];
  hardware?: Hardware;
}

export const onPath: Which = (cmd) =>
  (process.env["PATH"] ?? "").split(path.delimiter).some((d) => {
    if (!d) return false;
    try {
      fs.accessSync(path.join(d, cmd), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

export function createExtras(
  cfg: Pick<Config, "docker" | "units" | "updates" | "tlsHosts" | "checks" | "hostRoot">,
  io: { exec?: Exec; which?: Which; now?: () => number } = {},
): Extras {
  const exec = io.exec ?? defaultExec;
  const extras: Extras = { hardware: createHardwareCollector(cfg.hostRoot ?? "", io.now) };
  const dock = cfg.docker;
  if (dock) extras.docker = () => fetchContainers(dock.socket);
  if (cfg.units.length > 0) extras.systemd = () => collectUnits(cfg.units, exec);
  if (cfg.updates) extras.updates = createUpdatesCollector(cfg.updates.everyS, exec, io.which ?? onPath, io.now);
  if (cfg.tlsHosts.length > 0) extras.tls = createTlsCollector(cfg.tlsHosts, io.now);
  if (cfg.checks.length > 0) {
    const list = cfg.checks;
    extras.checks = () => runChecks(list);
  }
  return extras;
}

/** Runs every enabled extra concurrently. A failing one is reported through `onError` and left out. */
export async function collectExtras(
  extras: Extras,
  onError: (kind: string, e: unknown) => void,
): Promise<ExtraFields> {
  const jobs: { kind: string; run: () => Promise<unknown>; apply: (f: ExtraFields, v: unknown) => void }[] = [];
  if (extras.docker) {
    const fn = extras.docker;
    jobs.push({ kind: "docker", run: fn, apply: (f, v) => (f.containers = v as Container[]) });
  }
  if (extras.systemd) {
    const fn = extras.systemd;
    jobs.push({ kind: "systemd", run: fn, apply: (f, v) => (f.units = v as Unit[]) });
  }
  if (extras.updates) {
    const fn = extras.updates;
    jobs.push({ kind: "updates", run: fn, apply: (f, v) => (f.updates = v as Updates) });
  }
  if (extras.tls) {
    const fn = extras.tls;
    jobs.push({ kind: "tls", run: fn, apply: (f, v) => (f.certs = v as Cert[]) });
  }
  if (extras.checks) {
    const fn = extras.checks;
    jobs.push({ kind: "checks", run: fn, apply: (f, v) => (f.checks = v as CheckResult[]) });
  }
  if (extras.hardware) {
    const fn = extras.hardware;
    jobs.push({
      kind: "hardware",
      run: fn,
      apply: (f, v) => {
        if (v !== undefined) f.hardware = v as Hardware;
      },
    });
  }
  const results = await Promise.allSettled(jobs.map((j) => Promise.resolve().then(j.run)));
  const out: ExtraFields = {};
  results.forEach((r, i) => {
    const job = jobs[i] as (typeof jobs)[number];
    if (r.status === "fulfilled") job.apply(out, r.value);
    else onError(job.kind, r.reason);
  });
  return out;
}
