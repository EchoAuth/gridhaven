import type { BackupState, BackupStatus, UpdateState, UpsState } from "../api/types";

/** Tone names map to theme status tokens in ops.css. */
export type OpsTone = "ok" | "warning" | "down" | "critical" | "muted";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Age in hours as a short phrase. Null means the job never ran. */
export function ageLabel(hours: number | null): string {
  if (hours === null) return "Never run";
  if (hours < 1) return "Under 1 hour ago";
  if (hours < 24) return `${plural(Math.floor(hours), "hour")} ago`;
  return `${plural(Math.floor(hours / 24), "day")} ago`;
}

/** Hours between an ISO timestamp and `now` (ms), never negative. Null when unset or invalid. */
export function hoursSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : Math.max(0, (now - t) / 3_600_000);
}

/** "Observed" column text: a missing timestamp reads "Never". */
export function observedLabel(iso: string | null, now: number): string {
  const h = hoursSince(iso, now);
  return h === null ? "Never" : ageLabel(h);
}

export function absoluteTime(iso: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d.toLocaleString();
}

const UNITS = ["KiB", "MiB", "GiB", "TiB"];

export function bytesLabel(n: number | null): string {
  if (n === null || n < 0) return "-";
  if (n < 1024) return `${n} B`;
  let value = n / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = value.toFixed(1).replace(/\.0$/, "");
  return `${text} ${UNITS[unit]}`;
}

export function runtimeLabel(s: number | null): string {
  if (s === null || s < 0) return "-";
  if (s < 60) return `${Math.floor(s)} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function pctLabel(n: number | null): string {
  return n === null ? "-" : `${Math.round(n)} %`;
}

export function backupStateLabel(s: BackupState): string {
  switch (s) {
    case "ok":
      return "OK";
    case "warn":
      return "Overdue";
    case "failed":
      return "Failed";
    case "unknown":
      return "Unknown";
  }
}

export function backupStateTone(s: BackupState): OpsTone {
  switch (s) {
    case "ok":
      return "ok";
    case "warn":
      return "warning";
    case "failed":
      return "down";
    case "unknown":
      return "muted";
  }
}

export function upsStateLabel(s: UpsState): string {
  switch (s) {
    case "ok":
      return "OK";
    case "warn":
      return "Warning";
    case "on_battery":
      return "On battery";
    case "unknown":
      return "Unknown";
  }
}

export function upsStateTone(s: UpsState): OpsTone {
  switch (s) {
    case "ok":
      return "ok";
    case "warn":
      return "warning";
    case "on_battery":
      return "critical";
    case "unknown":
      return "muted";
  }
}

export function updateStateLabel(s: UpdateState): string {
  switch (s) {
    case "security":
      return "Security";
    case "pending":
      return "Pending";
    case "ok":
      return "OK";
  }
}

export function updateStateTone(s: UpdateState): OpsTone {
  switch (s) {
    case "security":
      return "critical";
    case "pending":
      return "warning";
    case "ok":
      return "ok";
  }
}

export const BACKUP_STATUSES: BackupStatus[] = ["success", "failed", "running", "unknown"];

export function backupStatusLabel(s: BackupStatus): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const sourceLabel = (source: string) =>
  source === "manual" ? "Manual" : source === "agent" ? "Agent" : source;

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO timestamp to the local value a datetime-local input expects. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value back to an ISO timestamp, or null when empty or invalid. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Parses a number field. Blank is null; anything else must be a finite number. */
export function parseNumber(text: string): number | null | "invalid" {
  const t = text.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : "invalid";
}
