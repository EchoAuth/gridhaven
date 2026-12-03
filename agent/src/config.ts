export class ConfigError extends Error {}

export interface Config {
  url: string;
  token?: string;
  key?: string;
  name?: string;
  tags: string[];
  intervalS: number;
  stateDir: string;
  once: boolean;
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

  return {
    url,
    token,
    key,
    name: get("AGENT_NAME"),
    tags,
    intervalS,
    stateDir: get("GRIDHAVEN_STATE_DIR") ?? "/var/lib/gridhaven-agent",
    once,
  };
}
