import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Exec } from "../src/extras/exec.js";
import { createUpdatesCollector, parseApt, parseDnf } from "../src/extras/updates.js";

const read = (n: string): string => fs.readFileSync(path.join(__dirname, "fixtures", n), "utf8");

describe("updates", () => {
  it("parses apt", () => {
    expect(parseApt(read("apt_simulate.txt"))).toEqual([
      { package: "libc6", current_version: "2.35-0ubuntu3.4", new_version: "2.35-0ubuntu3.8", security: false },
      { package: "openssl", current_version: "3.0.2-0ubuntu1.10", new_version: "3.0.2-0ubuntu1.15", security: true },
      { package: "htop", current_version: "", new_version: "3.3.0-1", security: false },
    ]);
  });

  it("parses dnf and ignores obsoleting packages", () => {
    expect(parseDnf(read("dnf_check_update.txt"))).toEqual([
      { package: "kernel", current_version: "", new_version: "5.14.0-427.el9", security: false },
      { package: "openssl-libs", current_version: "", new_version: "1:3.0.7-28.el9_4", security: false },
      { package: "bash", current_version: "", new_version: "5.1.8-9.el9", security: false },
    ]);
  });

  it("treats dnf exit 100 as updates available", async () => {
    const exec = vi.fn(async () => ({ stdout: read("dnf_check_update.txt"), code: 100 }));
    const u = await createUpdatesCollector(600, exec, (c) => c === "dnf", () => 0)();
    expect(u.manager).toBe("dnf");
    expect(u.items).toHaveLength(3);
    expect(exec).toHaveBeenCalledWith("dnf", ["-q", "check-update"], { timeoutMs: 120_000 });
  });

  it("dnf exit 0 means none; exit 1 is an error", async () => {
    const ok = await createUpdatesCollector(600, async () => ({ stdout: "", code: 0 }), (c) => c === "dnf")();
    expect(ok.items).toEqual([]);
    await expect(createUpdatesCollector(600, async () => ({ stdout: "", code: 1 }), (c) => c === "dnf")()).rejects.toThrow();
  });

  it("prefers apt and reports none when no manager exists", async () => {
    const exec = vi.fn<Exec>(async () => ({ stdout: read("apt_simulate.txt"), code: 0 }));
    const u = await createUpdatesCollector(600, exec, () => true)();
    expect(u.manager).toBe("apt");
    expect(exec.mock.calls[0]?.[1]).toEqual(["-s", "-o", "Debug::NoLocking=1", "upgrade"]);
    const none = await createUpdatesCollector(600, exec, () => false)();
    expect(none).toMatchObject({ manager: "none", items: [] });
  });

  it("caches within everyS", async () => {
    const exec = vi.fn(async () => ({ stdout: read("apt_simulate.txt"), code: 0 }));
    let t = 0;
    const run = createUpdatesCollector(600, exec, () => true, () => t);
    await run();
    t = 599_000;
    await run();
    expect(exec).toHaveBeenCalledTimes(1);
    t = 601_000;
    await run();
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it("caches a failure within everyS", async () => {
    const exec = vi.fn(async () => ({ stdout: "", code: 1 }));
    let t = 0;
    const run = createUpdatesCollector(600, exec, () => true, () => t);
    await expect(run()).rejects.toThrow("apt-get exited 1");
    t = 30_000;
    await expect(run()).rejects.toThrow("apt-get exited 1");
    expect(exec).toHaveBeenCalledTimes(1);
    t = 601_000;
    await expect(run()).rejects.toThrow();
    expect(exec).toHaveBeenCalledTimes(2);
  });
});
