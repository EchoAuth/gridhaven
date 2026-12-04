import { useCallback, useSyncExternalStore } from "react";
import type { CpuOption, DeviceModel } from "../api/types";
import { gbpsText } from "../hardware/format";
import { KIND_LABELS } from "./kinds";

export const MAX_COMPARE = 4;
export const MISSING = "—";
const STORAGE_KEY = "gridhaven.models.compare";

export type CompareSection =
  | "General"
  | "CPU"
  | "Memory"
  | "Storage"
  | "Network"
  | "Power"
  | "Physical"
  | "Source";

export type CompareRow = {
  section: CompareSection;
  label: string;
  values: string[];
  differs: boolean;
};

/** Every distinct non-empty slug in a comma list, in order. */
export function parseAllSlugs(param: string | null): string[] {
  if (!param) return [];
  const out: string[] = [];
  for (const raw of param.split(",")) {
    const s = raw.trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export const parseSlugs = (param: string | null): string[] =>
  parseAllSlugs(param).slice(0, MAX_COMPARE);

const num = (v: number | null | undefined): v is number => typeof v === "number";
const txt = (v: string | null | undefined): string => (v ? v : MISSING);
const numText = (v: number | null | undefined): string => (num(v) ? String(v) : MISSING);

function cpuLine(c: CpuOption): string {
  const parts = [c.name];
  if (num(c.cores)) parts.push(num(c.threads) ? `${c.cores}/${c.threads}` : `${c.cores}`);
  if (num(c.base_ghz)) parts.push(num(c.boost_ghz) ? `${c.base_ghz}-${c.boost_ghz} GHz` : `${c.base_ghz} GHz`);
  if (num(c.tdp_w)) parts.push(`${c.tdp_w} W`);
  return parts.join(" ");
}

const nicSpeed = (mbps: number) => gbpsText(mbps).replace("Gbps", "GbE");

const POWER_TYPE = { adapter: "Adapter", internal: "Internal", poe: "PoE" } as const;

type Spec = {
  section: CompareSection;
  label: string;
  get: (m: DeviceModel) => string;
};

const SPECS: Spec[] = [
  { section: "General", label: "Vendor", get: (m) => txt(m.vendor) },
  { section: "General", label: "Kind", get: (m) => KIND_LABELS[m.kind] ?? txt(m.kind) },
  { section: "General", label: "Family", get: (m) => txt(m.specs?.family) },
  { section: "General", label: "Form factor", get: (m) => txt(m.specs?.form_factor) },
  { section: "General", label: "Release year", get: (m) => numText(m.specs?.release_year) },
  { section: "General", label: "Height (U)", get: (m) => numText(m.height_u) },
  { section: "General", label: "Ports", get: (m) => numText(m.port_count) },
  {
    section: "CPU",
    label: "CPU options",
    get: (m) => {
      const c = m.specs?.cpu_options ?? [];
      return c.length ? c.map(cpuLine).join("\n") : MISSING;
    },
  },
  { section: "Memory", label: "RAM type", get: (m) => txt(m.specs?.ram?.type) },
  { section: "Memory", label: "RAM slots", get: (m) => numText(m.specs?.ram?.slots) },
  { section: "Memory", label: "Max RAM (GB)", get: (m) => numText(m.specs?.ram?.max_gb) },
  { section: "Memory", label: "RAM speed (MT/s)", get: (m) => numText(m.specs?.ram?.speed_mts) },
  { section: "Storage", label: "M.2 NVMe", get: (m) => numText(m.specs?.storage?.m2_nvme) },
  { section: "Storage", label: "M.2 SATA", get: (m) => numText(m.specs?.storage?.m2_sata) },
  { section: "Storage", label: '2.5" bays', get: (m) => numText(m.specs?.storage?.bays_25) },
  { section: "Storage", label: '3.5" bays', get: (m) => numText(m.specs?.storage?.bays_35) },
  { section: "Storage", label: "PCIe", get: (m) => txt(m.specs?.storage?.pcie) },
  {
    section: "Network",
    label: "NICs",
    get: (m) => {
      const n = m.specs?.nics ?? [];
      return n.length ? n.map((x) => `${x.count} x ${nicSpeed(x.speed_mbps)}`).join("\n") : MISSING;
    },
  },
  { section: "Network", label: "PoE budget (W)", get: (m) => numText(m.specs?.poe_budget_w) },
  { section: "Power", label: "Power (W)", get: (m) => numText(m.specs?.power_w) },
  {
    section: "Power",
    label: "Power type",
    get: (m) => {
      const t = m.specs?.power_type;
      return t ? (POWER_TYPE[t] ?? t) : MISSING;
    },
  },
  {
    section: "Power",
    label: "vPro / AMT",
    get: (m) => {
      const v = m.specs?.vpro_amt;
      return typeof v === "boolean" ? (v ? "Yes" : "No") : MISSING;
    },
  },
  {
    section: "Physical",
    label: "Dimensions (mm, WxDxH)",
    get: (m) => {
      const d = m.specs?.dimensions_mm;
      if (!d || !(num(d.w) || num(d.d) || num(d.h))) return MISSING;
      return `${d.w ?? "?"} x ${d.d ?? "?"} x ${d.h ?? "?"}`;
    },
  },
  { section: "Physical", label: "Weight (kg)", get: (m) => numText(m.specs?.weight_kg) },
  { section: "Physical", label: "Video", get: (m) => txt(m.specs?.video) },
  { section: "Physical", label: "USB", get: (m) => txt(m.specs?.usb) },
  {
    section: "Source",
    label: "Verified",
    get: (m) => (m.specs ? (m.specs.verified ? "Yes" : "No") : MISSING),
  },
  { section: "Source", label: "Source", get: (m) => txt(m.specs?.source) },
];

export function compareRows(models: DeviceModel[]): CompareRow[] {
  const rows: CompareRow[] = [];
  for (const s of SPECS) {
    const values = models.map(s.get);
    if (values.every((v) => v === MISSING)) continue;
    rows.push({
      section: s.section,
      label: s.label,
      values,
      differs: values.some((v) => v !== values[0]),
    });
  }
  return rows;
}

// Selection store: sessionStorage-backed, shared across components.
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedList: string[] = [];

function read(): string[] {
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    let list: string[] = [];
    try {
      const p: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(p)) list = p.filter((x): x is string => typeof x === "string").slice(0, MAX_COMPARE);
    } catch {
      list = [];
    }
    cachedList = list;
  }
  return cachedList;
}

function write(list: string[]) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: selection lasts until reload */
  }
  listeners.forEach((l) => l());
}

export const getCompareSelection = (): string[] => read();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useCompareSelection() {
  const selected = useSyncExternalStore(subscribe, read, read);
  const has = useCallback((slug: string) => read().includes(slug), []);
  const toggle = useCallback((slug: string): boolean => {
    const cur = read();
    if (cur.includes(slug)) {
      write(cur.filter((s) => s !== slug));
      return true;
    }
    if (cur.length >= MAX_COMPARE) return false;
    write([...cur, slug]);
    return true;
  }, []);
  const clear = useCallback(() => write([]), []);
  return { selected, has, toggle, clear };
}

export const compareHref = (slugs: string[]): string =>
  slugs.length ? `/models/compare?slugs=${slugs.map(encodeURIComponent).join(",")}` : "/models/compare";
