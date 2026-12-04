import fs from "node:fs";
import path from "node:path";
import { underRoot } from "../collect.js";

export interface StorageRow {
  device: string;
  kind: "nvme" | "sata_ssd" | "hdd" | "emmc" | "other";
  size_gb: number;
}
export interface NicRow {
  name: string;
  mac: string | null;
  speed_mbps: number | null;
}
export interface Hardware {
  cpu_model: string | null;
  cpu_cores: number | null;
  cpu_threads: number | null;
  ram_installed_gb: number | null;
  storage: StorageRow[];
  nics: NicRow[];
}

const MAX_ROWS = 64;
const EVERY_MS = 6 * 3600 * 1000;
const SKIP_BLOCK = /^(loop|ram|zram|dm-|md|sr|nbd)/;
const MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

export function parseCpuInfo(text: string): {
  cpu_model: string | null;
  cpu_cores: number | null;
  cpu_threads: number | null;
} {
  let model: string | null = null;
  let fallback: string | null = null;
  let threads = 0;
  const cores = new Set<string>();
  let phys = "";
  let core = "";
  const flush = (): void => {
    if (phys !== "" && core !== "") cores.add(`${phys}:${core}`);
    phys = "";
    core = "";
  };
  for (const line of text.split("\n")) {
    const i = line.indexOf(":");
    if (i < 0) {
      if (line.trim() === "") flush();
      continue;
    }
    const key = line.slice(0, i).trim().toLowerCase();
    const val = line.slice(i + 1).trim();
    if (key === "processor") {
      flush();
      threads++;
    } else if (key === "model name" && model === null && val) model = val;
    else if ((key === "hardware" || key === "model") && fallback === null && val) fallback = val;
    else if (key === "physical id") phys = val;
    else if (key === "core id") core = val;
  }
  flush();
  const t = threads > 0 ? threads : null;
  return {
    cpu_model: (model ?? fallback)?.slice(0, 120) ?? null,
    cpu_cores: cores.size > 0 ? cores.size : t,
    cpu_threads: t,
  };
}

export function parseMemTotalGb(meminfo: string): number | null {
  const m = /^MemTotal:\s+(\d+)\s*kB/m.exec(meminfo);
  if (!m) return null;
  const gb = Number(m[1]) / 1048576;
  if (!(gb > 0)) return null;
  return Math.round(gb * 2) / 2;
}

function readText(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8").trim();
  } catch {
    return null;
  }
}

function listDir(p: string): string[] {
  try {
    return fs.readdirSync(p).sort();
  } catch {
    return [];
  }
}

export function readBlockDevices(root: string): StorageRow[] {
  const base = underRoot(root, "/sys/block");
  const rows: StorageRow[] = [];
  for (const name of listDir(base)) {
    if (SKIP_BLOCK.test(name)) continue;
    const sectors = Number(readText(path.join(base, name, "size")));
    if (!Number.isFinite(sectors) || sectors <= 0) continue;
    const sizeGb = Math.round(((sectors * 512) / 1e9) * 10) / 10;
    if (sizeGb <= 0) continue;
    let kind: StorageRow["kind"];
    if (name.startsWith("nvme")) kind = "nvme";
    else if (name.startsWith("mmcblk")) kind = "emmc";
    else if (readText(path.join(base, name, "queue", "rotational")) === "1") kind = "hdd";
    else kind = "sata_ssd";
    rows.push({ device: name, kind, size_gb: sizeGb });
  }
  return rows;
}

export function readNics(root: string): NicRow[] {
  const base = underRoot(root, "/sys/class/net");
  const rows: NicRow[] = [];
  for (const name of listDir(base)) {
    if (name === "lo") continue;
    if (!fs.existsSync(path.join(base, name, "device"))) continue;
    const mac = readText(path.join(base, name, "address"));
    const speed = Number(readText(path.join(base, name, "speed")));
    rows.push({
      name,
      mac: mac && MAC_RE.test(mac) ? mac.toLowerCase() : null,
      speed_mbps: Number.isFinite(speed) && speed > 0 ? Math.round(speed) : null,
    });
  }
  return rows;
}

export function collectHardware(root: string): Hardware {
  const cpu = parseCpuInfo(readText(underRoot(root, "/proc/cpuinfo")) ?? "");
  const mem = readText(underRoot(root, "/proc/meminfo"));
  return {
    ...cpu,
    ram_installed_gb: mem ? parseMemTotalGb(mem) : null,
    storage: readBlockDevices(root).slice(0, MAX_ROWS),
    nics: readNics(root).slice(0, MAX_ROWS),
  };
}

/** Returns data on the first call, then again only once 6 h have passed since the last send. */
export function createHardwareCollector(
  root: string,
  now: () => number = Date.now,
): () => Promise<Hardware | undefined> {
  let last: number | null = null;
  return async () => {
    const t = now();
    if (last !== null && t - last <= EVERY_MS) return undefined;
    const hw = collectHardware(root);
    last = t;
    return hw;
  };
}
