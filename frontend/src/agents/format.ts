/** "3 d 4 h", "4 h 5 m", "12 m", "30 s". */
export function formatUptime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "n/a";
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} m`;
  if (m > 0) return `${m} m`;
  return `${s} s`;
}

/** Bytes per second as "812 B/s", "1.5 KB/s", "3.2 MB/s". */
export function formatRate(bps: number | null): string {
  if (bps === null || !Number.isFinite(bps) || bps < 0) return "n/a";
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let v = bps;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i += 1;
  }
  return `${i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function formatPct(v: number | null | undefined): string {
  return v === null || v === undefined ? "n/a" : `${Math.round(v * 10) / 10}%`;
}

export function maxDiskPct(disks: { used_pct?: number }[] | undefined): number | null {
  const all = (disks ?? []).map((d) => d.used_pct).filter((v): v is number => typeof v === "number");
  return all.length ? Math.max(...all) : null;
}
