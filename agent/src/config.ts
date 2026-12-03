export class ConfigError extends Error {}

export interface Config {
  url: string;
  token?: string;
  key?: string;
  name?: string;
  tags: string[];
  intervalS: number;
  stateDir: string;
  hostRoot: string;
  once: boolean;
  docker: { socket: string } | null;
  units: string[];
  updates: { everyS: number } | null;
  tlsHosts: { host: string; port: number }[];
  checks: RemoteCheck[];
  selfUpdate: boolean;
}

export interface RemoteCheck {
  key: string;
  kind: "tcp" | "http";
  target: string;
  port?: number;
  expect_status?: number;
  keyword?: string;
}

export type ReadFile = (path: string) => string | null;

export function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = (m[2] ?? "").trim();
    const q = v[0];
    if ((q === '"' || q === "'") && v.length >= 2 && v.endsWith(q)) {
      v = v.slice(1, -1);
    } else {
      v = v.replace(/\s+#.*$/, "");
    }
    out[m[1] as string] = v;
  }
  return out;
}

const VALUE_FLAGS: Record<string, string> = {
  "--url": "GRIDHAVEN_URL",
  "--token": "GRIDHAVEN_AGENT_TOKEN",
  "--key": "GRIDHAVEN_ENROLMENT_KEY",
  "--name": "AGENT_NAME",
  "--tags": "AGENT_TAGS",
  "--interval": "GRIDHAVEN_INTERVAL",
  "--state-dir": "GRIDHAVEN_STATE_DIR",
  "--host-root": "GRIDHAVEN_HOST_ROOT",
  "--units": "GRIDHAVEN_UNITS",
  "--tls-hosts": "GRIDHAVEN_TLS_HOSTS",
  "--checks": "GRIDHAVEN_CHECKS",
  "--env-file": "--env-file",
};

export function parseFlags(argv: string[]): { values: Record<string, string>; once: boolean } {
  const values: Record<string, string> = {};
  let once = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--once") {
      once = true;
      continue;
    }
    if (a === "--self-update") {
      values["GRIDHAVEN_SELF_UPDATE"] = "1";
      continue;
    }
    const eq = a.indexOf("=");
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const target = VALUE_FLAGS[flag];
    if (!target) throw new ConfigError(`unknown option ${flag}`);
    let val: string | undefined;
    if (eq > 0) val = a.slice(eq + 1);
    else {
      val = argv[++i];
      if (val === undefined) throw new ConfigError(`option ${flag} needs a value`);
    }
    values[target] = val;
  }
  return { values, once };
}

const MAX_UNITS = 100;
const MAX_TLS_HOSTS = 50;

function parseUnits(raw: string | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    const u = part.trim();
    if (!u) continue;
    if (!/^[A-Za-z0-9][A-Za-z0-9:_.@\\-]*$/.test(u)) throw new ConfigError(`GRIDHAVEN_UNITS: invalid unit "${u}"`);
    const full = /\.(service|socket|timer|mount|target|path|slice|scope|swap|automount|device)$/.test(u) ? u : `${u}.service`;
    if (!out.includes(full)) out.push(full);
  }
  if (out.length > MAX_UNITS) throw new ConfigError(`GRIDHAVEN_UNITS: at most ${MAX_UNITS} units`);
  return out;
}

function parseTlsHosts(raw: string | undefined): { host: string; port: number }[] {
  const out: { host: string; port: number }[] = [];
  for (const part of (raw ?? "").split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    const m = /^(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(entry);
    const port = m?.[2] === undefined ? 443 : Number(m[2]);
    if (!m || port < 1 || port > 65535) throw new ConfigError(`GRIDHAVEN_TLS_HOSTS: invalid entry "${entry}"`);
    const host = (m[1] as string).replace(/^\[|\]$/g, "");
    out.push({ host, port });
  }
  if (out.length > MAX_TLS_HOSTS) throw new ConfigError(`GRIDHAVEN_TLS_HOSTS: at most ${MAX_TLS_HOSTS} hosts`);
  return out;
}

const MAX_CHECKS = 20;
const MAX_KEY = 300;

function parseCheck(entry: string): RemoteCheck | null {
  const [urlPart, ...opts] = entry.split("|").map((p) => p.trim());
  const base = urlPart ?? "";
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(base)?.[1]?.toLowerCase();
  if (scheme === "tcp") {
    if (opts.length > 0) return null;
    const m = /^tcp:\/\/(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?):(\d{1,5})$/i.exec(base);
    const port = m ? Number(m[2]) : 0;
    if (!m || port < 1 || port > 65535) return null;
    const host = (m[1] as string).replace(/^\[|\]$/g, "");
    return { key: `tcp://${m[1]}:${port}`, kind: "tcp", target: host, port };
  }
  if (scheme !== "http" && scheme !== "https") return null;
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return null;
  }
  if (!u.hostname) return null;
  const check: RemoteCheck = { key: "", kind: "http", target: `${scheme}${base.slice(base.indexOf("://"))}` };
  let status: number | undefined;
  let keyword: string | undefined;
  for (const o of opts) {
    const eq = o.indexOf("=");
    const name = eq > 0 ? o.slice(0, eq).trim().toLowerCase() : "";
    const val = eq > 0 ? o.slice(eq + 1).trim() : "";
    if (name === "status" && status === undefined && /^\d{3}$/.test(val) && Number(val) >= 100 && Number(val) <= 599) {
      status = Number(val);
    } else if (name === "keyword" && keyword === undefined && val.length >= 1 && val.length <= 255) {
      keyword = val;
    } else return null;
  }
  if (status !== undefined) check.expect_status = status;
  if (keyword !== undefined) check.keyword = keyword;
  check.key = check.target + (status !== undefined ? `|status=${status}` : "") + (keyword !== undefined ? `|keyword=${keyword}` : "");
  if (check.target.length > 255) return null;
  return check;
}

function parseChecks(raw: string | undefined): RemoteCheck[] {
  const out: RemoteCheck[] = [];
  for (const part of (raw ?? "").split(";")) {
    const entry = part.trim();
    if (!entry) continue;
    const c = parseCheck(entry);
    if (!c || c.key.length > MAX_KEY) throw new ConfigError(`GRIDHAVEN_CHECKS: invalid entry "${entry}"`);
    if (!out.some((o) => o.key === c.key)) out.push(c);
  }
  if (out.length > MAX_CHECKS) throw new ConfigError(`GRIDHAVEN_CHECKS: at most ${MAX_CHECKS} entries`);
  return out;
}

export function loadConfig(
  argv: string[],
  env: Record<string, string | undefined>,
  readFile: ReadFile,
): Config {
  const { values: flags, once } = parseFlags(argv);

  let fileVars: Record<string, string> = {};
  const explicit = flags["--env-file"];
  if (explicit) {
    const text = readFile(explicit);
    if (text === null) throw new ConfigError(`cannot read env file ${explicit}`);
    fileVars = parseEnvFile(text);
  } else {
    for (const p of ["/etc/gridhaven-agent.env", "./.env"]) {
      const text = readFile(p);
      if (text !== null) {
        fileVars = parseEnvFile(text);
        break;
      }
    }
  }

  const get = (k: string): string | undefined => {
    const v = flags[k] ?? env[k] ?? fileVars[k];
    return v === undefined || v === "" ? undefined : v;
  };

  const rawUrl = get("GRIDHAVEN_URL");
  if (!rawUrl) throw new ConfigError("GRIDHAVEN_URL is required (set --url or GRIDHAVEN_URL)");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ConfigError("GRIDHAVEN_URL is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError("GRIDHAVEN_URL must start with http:// or https://");
  }
  const url = rawUrl.replace(/\/+$/, "");

  const token = get("GRIDHAVEN_AGENT_TOKEN");
  const key = get("GRIDHAVEN_ENROLMENT_KEY");
  if (!token && !key) {
    throw new ConfigError(
      "no credentials: set GRIDHAVEN_AGENT_TOKEN (gha_...) or GRIDHAVEN_ENROLMENT_KEY (ghk_...)",
    );
  }
  if (token && !token.startsWith("gha_")) {
    throw new ConfigError("GRIDHAVEN_AGENT_TOKEN must start with gha_");
  }
  if (key && !key.startsWith("ghk_")) {
    throw new ConfigError("GRIDHAVEN_ENROLMENT_KEY must start with ghk_");
  }

  let intervalS = 30;
  const rawInt = get("GRIDHAVEN_INTERVAL");
  if (rawInt !== undefined) {
    const n = Number(rawInt);
    if (!Number.isFinite(n)) throw new ConfigError("GRIDHAVEN_INTERVAL must be a number of seconds");
    intervalS = Math.min(3600, Math.max(10, Math.round(n)));
  }

  const tags = (get("AGENT_TAGS") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  const dockerOn = ["1", "true"].includes((get("GRIDHAVEN_DOCKER") ?? "").toLowerCase());
  let updates: { everyS: number } | null = { everyS: 21600 };
  if (get("GRIDHAVEN_UPDATES") === "0") updates = null;
  const rawEvery = get("GRIDHAVEN_UPDATES_EVERY");
  if (updates && rawEvery !== undefined) {
    const n = Number(rawEvery);
    if (!Number.isFinite(n)) throw new ConfigError("GRIDHAVEN_UPDATES_EVERY must be a number of seconds");
    updates = { everyS: Math.max(600, Math.round(n)) };
  }

  return {
    url,
    token,
    key,
    name: get("AGENT_NAME"),
    tags,
    intervalS,
    stateDir: get("GRIDHAVEN_STATE_DIR") ?? "/var/lib/gridhaven-agent",
    hostRoot: (get("GRIDHAVEN_HOST_ROOT") ?? "").replace(/\/+$/, ""),
    once,
    docker: dockerOn ? { socket: get("GRIDHAVEN_DOCKER_SOCKET") ?? "/var/run/docker.sock" } : null,
    units: parseUnits(get("GRIDHAVEN_UNITS")),
    updates,
    tlsHosts: parseTlsHosts(get("GRIDHAVEN_TLS_HOSTS")),
    checks: parseChecks(get("GRIDHAVEN_CHECKS")),
    selfUpdate: ["1", "true", "yes"].includes((get("GRIDHAVEN_SELF_UPDATE") ?? "").toLowerCase()),
  };
}
