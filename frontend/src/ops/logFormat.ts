import type { OpsTone } from "./opsFormat";

const SEVERITIES = ["Emergency", "Alert", "Critical", "Error", "Warning", "Notice", "Info", "Debug"];

/** Syslog severity 0..7 as a word. Out-of-range values read "Unknown". */
export function severityLabel(s: number): string {
  return SEVERITIES[s] ?? "Unknown";
}

export function severityTone(s: number): OpsTone {
  if (s >= 0 && s <= 3) return "down";
  if (s === 4) return "warning";
  return "muted";
}

export type DiffKind = "context" | "add" | "del" | "hunk";

export interface DiffRow {
  kind: DiffKind;
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

export interface DiffPair {
  left: DiffRow | null;
  right: DiffRow | null;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Parses a unified diff into rows with old and new line numbers. File headers are skipped. */
export function parseUnifiedDiff(text: string): DiffRow[] {
  const rows: DiffRow[] = [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (const line of lines) {
    const m = HUNK.exec(line);
    if (m) {
      inHunk = true;
      oldNo = Number(m[1]);
      newNo = Number(m[2]);
      rows.push({ kind: "hunk", oldNo: null, newNo: null, text: line });
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith("\\")) continue;
    const body = line.slice(1);
    if (line.startsWith("+")) rows.push({ kind: "add", oldNo: null, newNo: newNo++, text: body });
    else if (line.startsWith("-")) rows.push({ kind: "del", oldNo: oldNo++, newNo: null, text: body });
    else rows.push({ kind: "context", oldNo: oldNo++, newNo: newNo++, text: body });
  }
  return rows;
}

/** Pairs rows for a two-column view. A run of deletions meets the run of additions that follows it. */
export function sideBySide(rows: DiffRow[]): DiffPair[] {
  const out: DiffPair[] = [];
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (row.kind === "context" || row.kind === "hunk") {
      out.push({ left: row, right: row });
      i += 1;
      continue;
    }
    const dels: DiffRow[] = [];
    const adds: DiffRow[] = [];
    while (i < rows.length && rows[i].kind === "del") dels.push(rows[i++]);
    while (i < rows.length && rows[i].kind === "add") adds.push(rows[i++]);
    const n = Math.max(dels.length, adds.length);
    for (let k = 0; k < n; k++) out.push({ left: dels[k] ?? null, right: adds[k] ?? null });
  }
  return out;
}
