import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  collect,
  cpuPct,
  parseCpu,
  parseLoad,
  parseMem,
  parseMounts,
  parseNetDev,
  parseUptime,
  rateBps,
  underRoot,
} from "../src/collect.js";

const fx = (n: string) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), "utf8");

describe("parsers", () => {
  it("parseCpu", () => {
    expect(parseCpu(fx("proc_stat"))).toEqual({ idle: 85320, total: 4705 + 150 + 3120 + 85000 + 320 + 0 + 45 });
  });
  it("parseLoad", () => expect(parseLoad(fx("proc_loadavg"))).toBe(0.52));
  it("parseMem", () => {
    expect(parseMem(fx("proc_meminfo"))).toEqual({ mem_pct: 25, swap_pct: 25 });
    expect(parseMem(fx("proc_meminfo_noswap"))).toEqual({ mem_pct: 75, swap_pct: 0 });
  });
  it("parseUptime", () => expect(parseUptime(fx("proc_uptime"))).toBe(351735));
  it("parseNetDev skips lo", () => {
    expect(parseNetDev(fx("proc_net_dev"))).toEqual({ rx: 1500000, tx: 500000 });
  });
  it("parseMounts keeps real fs and dedupes devices", () => {
    const m = parseMounts(fx("proc_mounts"));
    expect(m.map((x) => x.mount)).toEqual(["/", "/boot/efi", "/mnt/data disk"]);
  });
  it("parseMounts caps at 64", () => {
    const text = Array.from({ length: 100 }, (_, i) => `/dev/d${i} /m${i} ext4 rw 0 0`).join("\n");
    expect(parseMounts(text)).toHaveLength(64);
  });
});

describe("rates", () => {
  it("cpuPct: first sample is 0", () => expect(cpuPct(null, { idle: 1, total: 2 })).toBe(0));
  it("cpuPct computes busy share", () => {
    expect(cpuPct({ idle: 100, total: 200 }, { idle: 150, total: 300 })).toBe(50);
  });
  it("cpuPct handles counter wrap / no progress", () => {
    expect(cpuPct({ idle: 100, total: 200 }, { idle: 10, total: 20 })).toBe(0);
    expect(cpuPct({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBe(0);
  });
  it("rateBps", () => {
    expect(rateBps(null, 100, 10)).toBe(0);
    expect(rateBps(1000, 3500, 10)).toBe(2000);
    expect(rateBps(5000, 100, 10)).toBe(0);
    expect(rateBps(0, 100, 0)).toBe(0);
  });
});

describe("host root", () => {
  const root = fileURLToPath(new URL("./fixtures/hostroot", import.meta.url));

  it("underRoot joins and leaves an empty root alone", () => {
    expect(underRoot("", "/proc/stat")).toBe("/proc/stat");
    expect(underRoot("/host/", "/proc/stat")).toBe("/host/proc/stat");
  });

  it("reads /proc and disks under the root and reports host mount paths", async () => {
    const first = await collect(null, root);
    expect(first.metrics.uptime_s).toBe(351735);
    expect(first.metrics.load1).toBe(0.52);
    expect(first.metrics.mem_pct).toBe(25);
    expect(first.sample.net).toEqual({ rx: 1500000, tx: 500000 });
    // "/" and "/data" exist under the root; "/tmp" does not, so it is skipped
    expect(first.metrics.disks.map((d) => d.mount)).toEqual(["/", "/data"]);
    for (const d of first.metrics.disks) expect(d.mount.startsWith(root)).toBe(false);
  });

  it("without a root it reads the real /proc, not the fixture", async () => {
    const { metrics } = await collect(null);
    expect(metrics.uptime_s).not.toBe(351735);
  });
});
