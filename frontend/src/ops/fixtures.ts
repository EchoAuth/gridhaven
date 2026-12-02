import type { BackupJobOut, PendingUpdateOut, UpdateNodeSummary, UpsOut } from "../api/types";

const stamp = { created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };

export const backup = (over: Partial<BackupJobOut> = {}): BackupJobOut => ({
  id: 1,
  node_id: 10,
  node_label: "nas-01",
  name: "nightly",
  tool: "restic",
  target: "s3:backups.example.net/nas",
  last_run_at: "2026-01-01T03:00:00Z",
  last_status: "success",
  last_size_bytes: 1_610_612_736,
  max_age_hours: 26,
  source: "manual",
  notes: "",
  age_hours: 5,
  state: "ok",
  ...stamp,
  ...over,
});

export const ups = (over: Partial<UpsOut> = {}): UpsOut => ({
  id: 1,
  node_id: 10,
  node_label: "rack-ups",
  name: "ups-main",
  load_pct: 34,
  runtime_s: 1800,
  battery_pct: 100,
  on_battery: false,
  observed_at: "2026-01-01T03:00:00Z",
  warn_runtime_s: 600,
  source: "manual",
  notes: "",
  state: "ok",
  ...stamp,
  ...over,
});

export const pendingUpdate = (over: Partial<PendingUpdateOut> = {}): PendingUpdateOut => ({
  id: 1,
  node_id: 10,
  node_label: "nas",
  package: "openssl",
  current_version: "3.0.11",
  new_version: "3.0.13",
  security: false,
  manager: "apt",
  observed_at: "2026-01-01T03:00:00Z",
  source: "manual",
  notes: "",
  ...stamp,
  ...over,
});

export const updateSummary = (over: Partial<UpdateNodeSummary> = {}): UpdateNodeSummary => ({
  node_id: 10,
  node_label: "nas",
  total: 2,
  security_count: 1,
  state: "security",
  ...over,
});
