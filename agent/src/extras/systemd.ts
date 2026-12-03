import type { Exec } from "./exec.js";

export interface Unit {
  name: string;
  active: string;
  sub: string;
}

export function parseSystemctlShow(text: string): Unit[] {
  const out: Unit[] = [];
  for (const block of text.split(/\r?\n\s*\r?\n/)) {
    const props: Record<string, string> = {};
    for (const line of block.split(/\r?\n/)) {
      const i = line.indexOf("=");
      if (i > 0) props[line.slice(0, i)] = line.slice(i + 1).trim();
    }
    if (!props["Id"]) continue;
    out.push({ name: props["Id"], active: props["ActiveState"] ?? "inactive", sub: props["SubState"] ?? "dead" });
  }
  return out;
}

export async function collectUnits(units: string[], exec: Exec): Promise<Unit[]> {
  if (units.length === 0) return [];
  const r = await exec("systemctl", ["show", ...units, "--property=Id,ActiveState,SubState", "--no-pager"], {
    timeoutMs: 5000,
  });
  if (r.stdout.trim() === "" && r.code !== 0) throw new Error(`systemctl exited ${r.code}`);
  return parseSystemctlShow(r.stdout);
}
