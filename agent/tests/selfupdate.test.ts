import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { applyUpdate, realUpdateDeps, selfUpdateBlocker } from "../src/selfupdate.js";

const never = (): boolean => false;
const data = new TextEncoder().encode("export const v = 2;\n");
const sha = createHash("sha256").update(data).digest("hex");
const offer = { version: "2.0.0", url: "/agent/gridhaven-agent.mjs", sha256: sha };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gha-su-"));
  const bundle = path.join(dir, "gridhaven-agent.mjs");
  fs.writeFileSync(bundle, "original");
  const logs: string[] = [];
  const errors: string[] = [];
  const deps = realUpdateDeps(
    async () => data,
    (l) => logs.push(l),
    (k, e) => errors.push(`${k}: ${(e as Error).message}`),
  );
  return { dir, bundle, deps, logs, errors };
}

describe("selfUpdateBlocker", () => {
  const p = "/opt/gridhaven-agent/gridhaven-agent.mjs";
  it("allows a plain bundle", () => {
    expect(selfUpdateBlocker({}, p, never)).toBeNull();
  });
  it("blocks npx", () => {
    expect(selfUpdateBlocker({}, "/home/u/.npm/_npx/ab/x.mjs", never)).toBe("npx");
    expect(selfUpdateBlocker({ npm_execpath: "/usr/bin/npm" }, p, never)).toBe("npx");
  });
  it("blocks docker", () => {
    expect(selfUpdateBlocker({}, p, (f) => f === "/.dockerenv")).toBe("docker");
    expect(selfUpdateBlocker({ GRIDHAVEN_IN_DOCKER: "1" }, p, never)).toBe("docker");
  });
  it("blocks a path that is not a bundle", () => {
    expect(selfUpdateBlocker({}, "/src/cli.ts", never)).toBe("not a bundle");
  });
});

describe("applyUpdate", () => {
  it("swaps the bundle in and leaves no tmp file", async () => {
    const { dir, bundle, deps } = setup();
    expect(await applyUpdate(offer, bundle, deps)).toBe("updated");
    expect(fs.readFileSync(bundle)).toEqual(Buffer.from(data));
    expect(fs.statSync(bundle).mode & 0o777).toBe(0o755);
    expect(fs.readdirSync(dir)).toEqual(["gridhaven-agent.mjs"]);
  });

  it("leaves the original bytes on a sha mismatch", async () => {
    const { bundle, deps, errors, dir } = setup();
    const before = fs.readFileSync(bundle);
    deps.download = async () => new TextEncoder().encode("tampered");
    expect(await applyUpdate(offer, bundle, deps)).toBe("failed");
    expect(fs.readFileSync(bundle).equals(before)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual(["gridhaven-agent.mjs"]);
    expect(errors[0]).toMatch(/^self-update:/);
  });

  it("removes the tmp file and fails on EACCES", async () => {
    const { bundle, deps, dir, errors } = setup();
    deps.rename = () => {
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    };
    expect(await applyUpdate(offer, bundle, deps)).toBe("failed");
    expect(fs.readFileSync(bundle, "utf8")).toBe("original");
    expect(fs.readdirSync(dir)).toEqual(["gridhaven-agent.mjs"]);
    expect(errors[0]).toMatch(/EACCES/);
  });

  it("skips an offer with a bad sha256 without downloading", async () => {
    const { bundle, deps } = setup();
    const download = vi.fn(async () => data);
    deps.download = download;
    expect(await applyUpdate({ ...offer, sha256: "XYZ" }, bundle, deps)).toBe("skipped");
    expect(download).not.toHaveBeenCalled();
  });

  it("fails when the download fails", async () => {
    const { bundle, deps } = setup();
    deps.download = async () => {
      throw new Error("boom");
    };
    expect(await applyUpdate(offer, bundle, deps)).toBe("failed");
  });
});
