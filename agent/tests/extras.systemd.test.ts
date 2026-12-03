import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { collectUnits, parseSystemctlShow } from "../src/extras/systemd.js";

const text = fs.readFileSync(path.join(__dirname, "fixtures/systemctl_show.txt"), "utf8");

describe("systemd", () => {
  it("parses blocks", () => {
    expect(parseSystemctlShow(text)).toEqual([
      { name: "nginx.service", active: "active", sub: "running" },
      { name: "sshd.service", active: "failed", sub: "failed" },
      { name: "ghost.service", active: "inactive", sub: "dead" },
    ]);
  });

  it("calls systemctl show with the units", async () => {
    const exec = vi.fn(async () => ({ stdout: text, code: 0 }));
    const units = await collectUnits(["nginx.service", "sshd.service"], exec);
    expect(units).toHaveLength(3);
    expect(exec).toHaveBeenCalledWith(
      "systemctl",
      ["show", "nginx.service", "sshd.service", "--property=Id,ActiveState,SubState", "--no-pager"],
      { timeoutMs: 5000 },
    );
  });

  it("throws when systemctl fails with no output", async () => {
    await expect(collectUnits(["a.service"], async () => ({ stdout: "", code: 1 }))).rejects.toThrow(/exited 1/);
  });
});
