import fs from "node:fs";

export interface CpuTotals {
  idle: number;
  total: number;
}
export interface NetTotals {
  rx: number;
  tx: number;
}
export interface Disk {
  mount: string;
  used_bytes: number;
  total_bytes: number;
}
export interface Sample {
  at: number;
  cpu: CpuTotals;
  net: NetTotals;
}
export interface Metrics {
  uptime_s: number;
  cpu_pct: number;
  load1: number;
  mem_pct: number;
  swap_pct: number;
  disks: Disk[];
  net_rx_bps: number;
  net_tx_bps: number;
}

const nonNeg = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function parseCpu(text: string): CpuTotals {
  const line = text.split("\n").find((l) => /^cpu\s/.test(l));
  if (!line) return { idle: 0, total: 0 };
  const f = line.trim().split(/\s+/).slice(1).map(Number);
  const total = f.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
  const idle = (f[3] ?? 0) + (f[4] ?? 0);
  return { idle, total };
}

export function cpuPct(prev: CpuTotals | null, cur: CpuTotals): number {
  if (!prev) return 0;
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  if (dt <= 0 || di < 0) return 0;
  return round2(Math.min(100, Math.max(0, ((dt - di) / dt) * 100)));
}

export function parseLoad(text: string): number {
  return nonNeg(parseFloat(text.trim().split(/\s+/)[0] ?? ""));
}

export function parseMem(text: string): { mem_pct: number; swap_pct: number } {
  const kv: Record<string, number> = {};
  for (const l of text.split("\n")) {
    const m = /^(\w+):\s+(\d+)/.exec(l);
    if (m) kv[m[1] as string] = Number(m[2]);
  }
  const total = kv["MemTotal"] ?? 0;
  const avail = kv["MemAvailable"] ?? kv["MemFree"] ?? 0;
  const swapT = kv["SwapTotal"] ?? 0;
  const swapF = kv["SwapFree"] ?? 0;
  const pct = (used: number, all: number): number =>
    all > 0 ? round2(Math.min(100, nonNeg(used) / all * 100)) : 0;
  return { mem_pct: pct(total - avail, total), swap_pct: pct(swapT - swapF, swapT) };
}

export function parseUptime(text: string): number {
  return Math.floor(nonNeg(parseFloat(text.trim().split(/\s+/)[0] ?? "")));
}

export function parseNetDev(text: string): NetTotals {
  let rx = 0;
  let tx = 0;
  for (const l of text.split("\n")) {
    const i = l.indexOf(":");
    if (i < 0) continue;
    const iface = l.slice(0, i).trim();
    if (iface === "lo") continue;
    const f = l.slice(i + 1).trim().split(/\s+/).map(Number);
    rx += nonNeg(f[0] ?? 0);
    tx += nonNeg(f[8] ?? 0);
  }
  return { rx, tx };
}

export function rateBps(prev: number | null, cur: number, dtS: number): number {
  if (prev === null || dtS <= 0 || cur < prev) return 0;
  return Math.round(((cur - prev) * 8) / dtS);
}

const REAL_FS = new Set(["ext4", "xfs", "btrfs", "zfs", "vfat", "f2fs"]);

export function parseMounts(text: string): { device: string; mount: string; fstype: string }[] {
  const seen = new Set<string>();
  const out: { device: string; mount: string; fstype: string }[] = [];
  const unescape = (s: string): string => s.replace(/\\([0-7]{3})/g, (_, o: string) => String.fromCharCode(parseInt(o, 8)));
  for (const l of text.split("\n")) {
    const f = l.trim().split(/\s+/);
    if (f.length < 3) continue;
    const [device, mount, fstype] = [unescape(f[0] as string), unescape(f[1] as string), f[2] as string];
    if (!REAL_FS.has(fstype) || seen.has(device)) continue;
    seen.add(device);
    out.push({ device, mount, fstype });
    if (out.length >= 64) break;
  }
  return out;
}

function read(p: string): string {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}

/** Join a host root (e.g. "/host") and an absolute path; an empty root leaves the path alone. */
export function underRoot(root: string, p: string): string {
  return root ? `${root.replace(/\/+$/, "")}${p}` : p;
}

async function readDisks(root: string): Promise<Disk[]> {
  const disks: Disk[] = [];
  for (const m of parseMounts(read(underRoot(root, "/proc/mounts")))) {
    try {
      const s = await fs.promises.statfs(underRoot(root, m.mount));
      const total = Number(s.blocks) * Number(s.bsize);
      const used = (Number(s.blocks) - Number(s.bfree)) * Number(s.bsize);
      disks.push({ mount: m.mount, used_bytes: Math.round(nonNeg(used)), total_bytes: Math.round(nonNeg(total)) });
    } catch {
      /* unreadable mount: skip */
    }
  }
  return disks;
}

export async function collect(
  prev: Sample | null,
  hostRoot = "",
): Promise<{ metrics: Metrics; sample: Sample }> {
  const at = Date.now();
  const proc = (n: string): string => read(underRoot(hostRoot, `/proc/${n}`));
  const cpu = parseCpu(proc("stat"));
  const net = parseNetDev(proc("net/dev"));
  const mem = parseMem(proc("meminfo"));
  const dt = prev ? (at - prev.at) / 1000 : 0;
  const metrics: Metrics = {
    uptime_s: parseUptime(proc("uptime")),
    cpu_pct: cpuPct(prev?.cpu ?? null, cpu),
    load1: parseLoad(proc("loadavg")),
    mem_pct: mem.mem_pct,
    swap_pct: mem.swap_pct,
    disks: await readDisks(hostRoot),
    net_rx_bps: prev ? rateBps(prev.net.rx, net.rx, dt) : 0,
    net_tx_bps: prev ? rateBps(prev.net.tx, net.tx, dt) : 0,
  };
  return { metrics, sample: { at, cpu, net } };
}
