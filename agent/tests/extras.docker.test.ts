import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fetchContainers, parseContainers } from "../src/extras/docker.js";

const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/docker_containers.json"), "utf8"));

describe("docker", () => {
  it("parses containers", () => {
    expect(parseContainers(fixture)).toEqual([
      { name: "web", image: "nginx:1.27", state: "running", health: "healthy", status: "Up 3 hours (healthy)" },
      { name: "db", image: "postgres:16", state: "running", health: "unhealthy", status: "Up 3 hours (unhealthy)" },
      { name: "cache", image: "redis:7", state: "running", health: "starting", status: "Up 5 seconds (health: starting)" },
      { name: "job", image: "alpine", state: "exited", health: "none", status: "Exited (0) 2 days ago" },
    ]);
  });

  it("caps at 200 and rejects non arrays", () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ Names: [`/c${i}`], Image: "i", State: "running", Status: "Up" }));
    expect(parseContainers(many)).toHaveLength(200);
    expect(() => parseContainers({})).toThrow();
  });

  it("makes only GET /containers/json?all=1", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ghd-"));
    const sock = path.join(dir, "d.sock");
    const seen: string[] = [];
    const server = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(fixture));
    });
    await new Promise<void>((r) => server.listen(sock, r));
    try {
      const got = await fetchContainers(sock);
      expect(got).toHaveLength(4);
      expect(seen).toEqual(["GET /containers/json?all=1"]);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  it("rejects when the socket is missing", async () => {
    await expect(fetchContainers("/nonexistent/docker.sock")).rejects.toThrow();
  });
});
