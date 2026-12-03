import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadState, machineId, saveState } from "../src/state.js";

describe("state", () => {
  it("creates uid, 0600 file, 0700 dir, no tmp left", () => {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gha-")), "s");
    const s = loadState(dir);
    expect(s.agent_uid).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(fs.statSync(path.join(dir, "state.json")).mode & 0o777).toBe(0o600);
    expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
    expect(loadState(dir).agent_uid).toBe(s.agent_uid);
    saveState(dir, { ...s, token: "t" });
    expect(fs.readdirSync(dir)).toEqual(["state.json"]);
    expect(loadState(dir).token).toBe("t");
    expect(fs.statSync(path.join(dir, "state.json")).mode & 0o777).toBe(0o600);
  });
});

describe("machineId", () => {
  it("hashes to 64 hex, with fallback and null", () => {
    expect(machineId((p) => (p === "/etc/machine-id" ? "abc\n" : null))).toMatch(/^[a-f0-9]{64}$/);
    const a = machineId((p) => (p === "/var/lib/dbus/machine-id" ? "abc" : null));
    expect(a).toBe(machineId((p) => (p === "/etc/machine-id" ? "abc" : null)));
    expect(machineId(() => null)).toBeNull();
  });
  it("tries the host root first", () => {
    const files: Record<string, string> = { "/host/etc/machine-id": "host", "/etc/machine-id": "own" };
    const read = (p: string): string | null => files[p] ?? null;
    expect(machineId(read, "/host")).toBe(machineId((p) => (p === "/etc/machine-id" ? "host" : null)));
    expect(machineId(read, "")).toBe(machineId((p) => (p === "/etc/machine-id" ? "own" : null)));
    expect(machineId((p) => (p === "/etc/machine-id" ? "own" : null), "/host")).not.toBeNull();
  });
});
