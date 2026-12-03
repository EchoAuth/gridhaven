import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ReadFile } from "./config.js";

export interface State {
  agent_uid: string;
  token?: string;
  node_id?: number | string;
}

export function loadState(dir: string): State {
  const file = path.join(dir, "state.json");
  let existing: Partial<State>;
  try {
    existing = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<State>;
  } catch {
    existing = {};
  }
  if (typeof existing.agent_uid === "string" && existing.agent_uid) {
    return { ...existing, agent_uid: existing.agent_uid };
  }
  const state: State = { ...existing, agent_uid: randomUUID() };
  saveState(dir, state);
  return state;
}

export function saveState(dir: string, state: State): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "state.json");
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

export function machineId(readFile: ReadFile, hostRoot = ""): string | null {
  const paths = ["/etc/machine-id", "/var/lib/dbus/machine-id"];
  const root = hostRoot.replace(/\/+$/, "");
  for (const p of root ? [...paths.map((x) => root + x), ...paths] : paths) {
    const text = readFile(p)?.trim();
    if (text) return createHash("sha256").update(text).digest("hex");
  }
  return null;
}
