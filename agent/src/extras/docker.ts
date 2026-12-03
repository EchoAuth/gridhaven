import http from "node:http";

export type Health = "healthy" | "unhealthy" | "starting" | "none";
export interface Container {
  name: string;
  image: string;
  state: string;
  health: Health;
  status: string;
}

export const MAX_CONTAINERS = 200;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function parseHealth(status: string): Health {
  if (/\(unhealthy\)/.test(status)) return "unhealthy";
  if (/\(healthy\)/.test(status)) return "healthy";
  if (/\(health: starting\)/.test(status)) return "starting";
  return "none";
}

export function parseContainers(json: unknown): Container[] {
  if (!Array.isArray(json)) throw new Error("unexpected Docker response");
  const out: Container[] = [];
  for (const raw of json) {
    if (!raw || typeof raw !== "object") continue;
    const c = raw as Record<string, unknown>;
    const names = Array.isArray(c["Names"]) ? c["Names"] : [];
    const name = str(names[0]).replace(/^\//, "") || str(c["Id"]).slice(0, 12);
    const status = str(c["Status"]);
    out.push({
      name,
      image: str(c["Image"]),
      state: str(c["State"]),
      health: parseHealth(status),
      status,
    });
    if (out.length >= MAX_CONTAINERS) break;
  }
  return out;
}

/** GET /containers/json?all=1 over the Docker unix socket. The only request this agent makes to Docker. */
export function fetchContainers(socketPath: string, timeoutMs = 5000): Promise<Container[]> {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, method: "GET", path: "/containers/json?all=1", timeout: timeoutMs }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (d: Buffer) => {
        size += d.length;
        if (size > 8 * 1024 * 1024) req.destroy(new Error("Docker response too large"));
        else chunks.push(d);
      });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          reject(new Error(`Docker answered HTTP ${res.statusCode}`));
          return;
        }
        try {
          resolve(parseContainers(JSON.parse(Buffer.concat(chunks).toString("utf8"))));
        } catch (e) {
          reject(e as Error);
        }
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Docker socket timed out")));
    req.on("error", reject);
    req.end();
  });
}
