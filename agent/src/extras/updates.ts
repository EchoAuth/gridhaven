import type { Exec, Which } from "./exec.js";

export interface UpdateItem {
  package: string;
  current_version: string;
  new_version: string;
  security: boolean;
}
export interface Updates {
  manager: "apt" | "dnf" | "none";
  checked_at: string;
  items: UpdateItem[];
}

export const MAX_UPDATES = 500;

export function parseApt(text: string): UpdateItem[] {
  const out: UpdateItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^Inst (\S+) (?:\[([^\]]*)\] )?\((\S+) (.*)\)\s*$/.exec(line);
    if (!m) continue;
    out.push({
      package: m[1] as string,
      current_version: m[2] ?? "",
      new_version: m[3] as string,
      security: (m[4] ?? "").includes("-security"),
    });
  }
  return out;
}

export function parseDnf(text: string): UpdateItem[] {
  const out: UpdateItem[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^obsoleting packages/i.test(line)) break;
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 3) continue;
    const [nameArch, version] = parts as [string, string, string];
    const dot = nameArch.lastIndexOf(".");
    if (dot <= 0) continue;
    out.push({ package: nameArch.slice(0, dot), current_version: "", new_version: version, security: false });
  }
  return out;
}

export function createUpdatesCollector(
  everyS: number,
  exec: Exec,
  which: Which,
  now: () => number = Date.now,
): () => Promise<Updates> {
  let cached: Updates | null = null;
  let failure: Error | null = null;
  let at = 0;
  return async () => {
    if ((cached || failure) && now() - at < everyS * 1000) {
      if (failure) throw failure;
      return cached as Updates;
    }
    try {
      const result = await run();
      cached = result;
      failure = null;
      at = now();
      return result;
    } catch (e) {
      cached = null;
      failure = e instanceof Error ? e : new Error(String(e));
      at = now();
      throw failure;
    }
  };

  async function run(): Promise<Updates> {
    const checkedAt = new Date(now()).toISOString();
    let result: Updates;
    if (which("apt-get")) {
      const r = await exec("apt-get", ["-s", "-o", "Debug::NoLocking=1", "upgrade"], { timeoutMs: 120_000 });
      if (r.code !== 0) throw new Error(`apt-get exited ${r.code}`);
      result = { manager: "apt", checked_at: checkedAt, items: parseApt(r.stdout).slice(0, MAX_UPDATES) };
    } else if (which("dnf")) {
      const r = await exec("dnf", ["-q", "check-update"], { timeoutMs: 120_000 });
      if (r.code !== 0 && r.code !== 100) throw new Error(`dnf exited ${r.code}`);
      result = { manager: "dnf", checked_at: checkedAt, items: r.code === 100 ? parseDnf(r.stdout).slice(0, MAX_UPDATES) : [] };
    } else {
      result = { manager: "none", checked_at: checkedAt, items: [] };
    }
    return result;
  }
}
