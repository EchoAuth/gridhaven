import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { collectExtras, createExtras } from "../src/extras/index.js";
import {
  createHardwareCollector,
  parseCpuInfo,
  parseMemTotalGb,
  readBlockDevices,
  readNics,
} from "../src/extras/hardware.js";

const read = (n: string): string => fs.readFileSync(path.join(__dirname, "fixtures", "hardware", n), "utf8");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "gh-hw-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
function put(rel: string, body: string): void {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}
for (const [n, sectors, rot] of [
  ["nvme0n1", 1000215216, "0"],
  ["sda", 7814037168, "1"],
  ["sdb", 468862128, "0"],
  ["mmcblk0", 62333952, "0"],
  ["loop0", 100, "0"],
  ["zram0", 100, "0"],
  ["dm-0", 100, "0"],
  ["sr0", 2097151, "1"],
  ["sdc", 0, "0"],
] as const) {
  put(`sys/block/${n}/size`, `${sectors}\n`);
  put(`sys/block/${n}/queue/rotational`, `${rot}\n`);
}
put("sys/class/net/lo/address", "00:00:00:00:00:00\n");
put("sys/class/net/eth0/address", "AA:BB:CC:DD:EE:01\n");
put("sys/class/net/eth0/device/vendor", "0x8086\n");
put("sys/class/net/eth0/speed", "1000\n");
put("sys/class/net/eth1/address", "aa:bb:cc:dd:ee:02\n");
put("sys/class/net/eth1/device/vendor", "0x8086\n");
put("sys/class/net/eth1/speed", "-1\n");
put("sys/class/net/docker0/address", "02:42:00:00:00:01\n");
put("sys/class/net/veth1/address", "02:42:00:00:00:02\n");
put("proc/cpuinfo", read("cpuinfo_x86.txt"));
put("proc/meminfo", read("meminfo.txt"));

describe("hardware parsers", () => {
  it("parses x86 cpuinfo", () => {
    expect(parseCpuInfo(read("cpuinfo_x86.txt"))).toEqual({
      cpu_model: "Intel(R) Core(TM) i5-8500 CPU @ 3.00GHz",
      cpu_cores: 4,
      cpu_threads: 8,
    });
  });
  it("parses ARM cpuinfo with Hardware fallback", () => {
    expect(parseCpuInfo(read("cpuinfo_arm.txt"))).toEqual({
      cpu_model: "BCM2711",
      cpu_cores: 4,
      cpu_threads: 4,
    });
  });
  it("handles empty cpuinfo", () => {
    expect(parseCpuInfo("")).toEqual({ cpu_model: null, cpu_cores: null, cpu_threads: null });
  });
  it("rounds MemTotal to 0.5 GB", () => {
    expect(parseMemTotalGb(read("meminfo.txt"))).toBe(15.5);
    expect(parseMemTotalGb("nothing")).toBeNull();
  });
});

describe("hardware sysfs", () => {
  it("lists real block devices only", () => {
    expect(readBlockDevices(root)).toEqual([
      { device: "mmcblk0", kind: "emmc", size_gb: 31.9 },
      { device: "nvme0n1", kind: "nvme", size_gb: 512.1 },
      { device: "sda", kind: "hdd", size_gb: 4000.8 },
      { device: "sdb", kind: "sata_ssd", size_gb: 240.1 },
    ]);
  });
  it("lists physical NICs only", () => {
    expect(readNics(root)).toEqual([
      { name: "eth0", mac: "aa:bb:cc:dd:ee:01", speed_mbps: 1000 },
      { name: "eth1", mac: "aa:bb:cc:dd:ee:02", speed_mbps: null },
    ]);
  });
  it("returns empty lists for a missing root", () => {
    expect(readBlockDevices("/nonexistent-gh")).toEqual([]);
    expect(readNics("/nonexistent-gh")).toEqual([]);
  });
});

describe("hardware collector", () => {
  it("sends first, then every 6 h", async () => {
    let t = 0;
    const c = createHardwareCollector(root, () => t);
    const first = await c();
    expect(first?.cpu_cores).toBe(4);
    expect(first?.ram_installed_gb).toBe(15.5);
    expect(first?.storage).toHaveLength(4);
    t = 3600_000;
    expect(await c()).toBeUndefined();
    t = 6 * 3600_000 + 1000;
    expect(await c()).toBeDefined();
  });
  it("is always enabled and omitted when undefined", async () => {
    const extras = createExtras({ docker: null, units: [], updates: null, tlsHosts: [], checks: [], hostRoot: root } as never);
    const a = await collectExtras(extras, () => {});
    expect(a.hardware?.nics).toHaveLength(2);
    const b = await collectExtras(extras, () => {});
    expect("hardware" in b).toBe(false);
  });
});
