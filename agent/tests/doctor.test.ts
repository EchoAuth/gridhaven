import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runDoctor } from "../src/doctor.js";

const TOKEN = "gha_abcdefghijklmnop1234";

function run(argv: string[], fetchFn: typeof fetch) {
  const out: string[] = [];
  const stateDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ghd-")), "s");
  return runDoctor([...argv, "--state-dir", stateDir], {
    env: {}, readFile: () => null, fetchFn, print: (l) => out.push(l),
  }).then((code) => ({ code, out: out.join("\n") }));
}

describe("doctor", () => {
  it("healthy server exits 0 and never prints the token", async () => {
    const fetchFn = (async () =>
      new Response("{}", { status: 200, headers: { date: new Date().toUTCString() } })) as typeof fetch;
    const { code, out } = await run(["--url", "https://h.example", "--token", TOKEN], fetchFn);
    expect(code).toBe(0);
    expect(out).toMatch(/ok\s+health\s+reachable \(\d+ ms\)/);
    expect(out).toContain("gha_****1234");
    expect(out).not.toContain(TOKEN);
    expect(out).not.toMatch(/^fail/m);
  });

  it("unreachable server fails with exit 1", async () => {
    const fetchFn = (async () => {
      throw new Error("connect ECONNREFUSED");
    }) as typeof fetch;
    const { code, out } = await run(["--url", "http://h.example", "--token", TOKEN], fetchFn);
    expect(code).toBe(1);
    expect(out).toMatch(/fail\s+health\s+unreachable/);
    expect(out).toMatch(/warn\s+url/);
    expect(out).not.toContain(TOKEN);
  });

  it("flags a clock more than 300 s off", async () => {
    const fetchFn = (async () =>
      new Response("{}", { headers: { date: new Date(Date.now() + 400_000).toUTCString() } })) as typeof fetch;
    const { code, out } = await run(["--url", "https://h.example", "--token", TOKEN], fetchFn);
    expect(code).toBe(1);
    expect(out).toMatch(/fail\s+clock/);
  });

  it("fails on missing config", async () => {
    const { code, out } = await run([], fetch);
    expect(code).toBe(1);
    expect(out).toMatch(/fail\s+config/);
  });
});
