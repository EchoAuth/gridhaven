import type { NodeSpecs } from "../api/types";

export const emptySpecs: NodeSpecs = {
  node_id: 7,
  model_slug: null,
  cpu_model: null,
  cpu_cores: null,
  cpu_threads: null,
  ram_installed_gb: null,
  ram_slots_total: null,
  ram_slots_free: null,
  sources: {},
  storage: [],
  nics: [],
  updated_at: null,
};

export const filledSpecs: NodeSpecs = {
  ...emptySpecs,
  cpu_model: "Core i5-1240P",
  cpu_cores: 6,
  cpu_threads: 12,
  ram_installed_gb: 32,
  ram_slots_total: 2,
  ram_slots_free: 1,
  sources: { cpu_model: "agent", cpu_cores: "agent", cpu_threads: "agent", ram_installed_gb: "manual" },
  storage: [
    { id: 1, device: "nvme0n1", kind: "nvme", size_gb: 512, health: "ok", source: "agent" },
    { id: 2, device: "sda", kind: "hdd", size_gb: 2000, health: "warn", source: "manual" },
  ],
  nics: [{ id: 3, name: "eno1", mac: "aa:bb:cc:dd:ee:01", speed_mbps: 2500, source: "snmp" }],
};
