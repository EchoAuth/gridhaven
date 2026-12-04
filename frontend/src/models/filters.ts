import type {
  DeviceKind,
  FormFactor,
  ModelListParams,
  NodeType,
} from "../api/types";

export interface ModelFilters {
  vendor: string;
  family: string;
  form: FormFactor | "";
  /** Minimum of the model's max RAM in GB; 0 means any. */
  ram: number;
  bay25: boolean;
  /** Needs a 2.5G or faster NIC. */
  nic: boolean;
}

export const EMPTY_FILTERS: ModelFilters = {
  vendor: "",
  family: "",
  form: "",
  ram: 0,
  bay25: false,
  nic: false,
};

export const NIC_MIN_MBPS = 2500;
export const RAM_STEPS = [8, 16, 32, 64, 96];

export const FORM_FACTORS: FormFactor[] = [
  "tiny",
  "micro",
  "mini",
  "sff",
  "desktop",
  "tower",
  "1u",
  "2u",
  "4u",
  "desktop_switch",
  "rack_switch",
];

export const KIND_TO_NODE_TYPE: Record<DeviceKind, NodeType> = {
  switch: "switch",
  router: "router",
  firewall: "router",
  ap: "ap",
  patch_panel: "switch",
  nas: "nas",
  server: "server",
  mini_pc: "server",
};

export const activeCount = (f: ModelFilters): number =>
  [f.vendor, f.family, f.form, f.ram > 0, f.bay25, f.nic].filter(Boolean)
    .length;

export function toParams(f: ModelFilters): ModelListParams {
  return {
    ...(f.vendor ? { vendor: f.vendor } : {}),
    ...(f.family ? { family: f.family } : {}),
    ...(f.form ? { form_factor: f.form } : {}),
    ...(f.ram > 0 ? { ram_min_gb: f.ram } : {}),
    ...(f.bay25 ? { bay_25: true } : {}),
    ...(f.nic ? { nic_min_mbps: NIC_MIN_MBPS } : {}),
  };
}

export function fromSearchParams(sp: URLSearchParams): ModelFilters {
  const form = sp.get("form");
  const ram = Number(sp.get("ram"));
  return {
    vendor: sp.get("vendor") ?? "",
    family: sp.get("family") ?? "",
    form: FORM_FACTORS.includes(form as FormFactor) ? (form as FormFactor) : "",
    ram: Number.isInteger(ram) && ram > 0 ? ram : 0,
    bay25: sp.get("bay25") === "1",
    nic: sp.get("nic") === "1",
  };
}

/** The URL keys for a set of filters; unset filters are absent. */
export function toSearchParams(f: ModelFilters): Record<string, string | null> {
  return {
    vendor: f.vendor || null,
    family: f.family || null,
    form: f.form || null,
    ram: f.ram > 0 ? String(f.ram) : null,
    bay25: f.bay25 ? "1" : null,
    nic: f.nic ? "1" : null,
  };
}
