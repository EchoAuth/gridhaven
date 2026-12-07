import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OfflineBuffer } from "../src/buffer.js";
import type { BacklogSample } from "../src/client.js";

const dir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), "ghb-"));
const sample = (i: number, pad = 0): BacklogSample => ({
  sent_at: new Date(1_700_000_000_000 + i * 1000).toISOString(),
  uptime_s: i, cpu_pct: 1, load1: 0, mem_pct: 1, swap_pct: 0,
  disks: pad ? [{ mount: "x".repeat(pad), used_bytes: 1, total_bytes: 2 }] : [],
  net_rx_bps: 0, net_tx_bps: 0,
});

describe("OfflineBuffer", () => {
  // Every push rewrites the whole file, so 3000 pushes write about 1 GB: slow on a CI disk.
  it("keeps the 2880 newest of 3000", () => {
    const b = new OfflineBuffer(dir());
    for (let i = 0; i < 3000; i++) b.push(sample(i));
    expect(b.size()).toBe(2880);
    expect(b.peek(1)[0]?.uptime_s).toBe(120);
  }, 60_000);

  it("enforces the byte cap", () => {
    const b = new OfflineBuffer(dir(), 1000, 5000);
    for (let i = 0; i < 50; i++) b.push(sample(i, 200));
    expect(b.size()).toBeLessThan(50);
    expect(fs.statSync(b.file).size).toBeLessThanOrEqual(5000);
    expect(b.peek(100).at(-1)?.uptime_s).toBe(49);
  });

  it("skips and counts corrupt lines", () => {
    const d = dir();
    fs.writeFileSync(path.join(d, "buffer.jsonl"), `${JSON.stringify(sample(1))}\n{broken\n"str"\n${JSON.stringify(sample(2))}\n`);
    const b = new OfflineBuffer(d);
    expect(b.size()).toBe(2);
    expect(b.corrupt).toBe(2);
  });

  it("writes mode 0600 and survives a new instance", () => {
    const d = dir();
    const a = new OfflineBuffer(d);
    a.push(sample(1));
    a.push(sample(2));
    expect(fs.statSync(a.file).mode & 0o777).toBe(0o600);
    const b = new OfflineBuffer(d);
    expect(b.size()).toBe(2);
    b.drop(1);
    expect(new OfflineBuffer(d).peek(5).map((s) => s.uptime_s)).toEqual([2]);
    expect(fs.readdirSync(d)).toEqual(["buffer.jsonl"]);
  });
});
