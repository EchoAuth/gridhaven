export interface InstallOpts {
  token?: string;
  key?: string;
  name?: string;
  tags: string[];
}

const SAFE = /^[A-Za-z0-9._,:/-]+$/;

/** Single-quote a value for a POSIX shell unless it is plainly safe. */
export function shellQuote(v: string): string {
  if (SAFE.test(v)) return v;
  return `'${v.replace(/'/g, `'\\''`)}'`;
}

export function installCommand(origin: string, o: InstallOpts): string {
  const parts = [`curl -fsSL ${shellQuote(origin)}/agent/install.sh | sh -s -- --url ${shellQuote(origin)}`];
  if (o.key !== undefined) parts.push(`--key ${shellQuote(o.key)}`);
  else parts.push(`--token ${shellQuote(o.token ?? "")}`);
  parts.push(`--name ${o.name?.trim() ? shellQuote(o.name.trim()) : "vps-1"}`);
  if (o.tags.length) parts.push(`--tags ${shellQuote(o.tags.join(","))}`);
  return parts.join(" ");
}

export function envFile(origin: string, token: string): string {
  return `GRIDHAVEN_URL=${shellQuote(origin)}\nGRIDHAVEN_AGENT_TOKEN=${shellQuote(token)}\n`;
}

/** "a, b,,a" -> ["a", "b"] */
export function parseTags(raw: string): string[] {
  return [...new Set(raw.split(",").map((t) => t.trim()).filter(Boolean))];
}
