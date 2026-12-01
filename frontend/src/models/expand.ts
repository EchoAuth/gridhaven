import type { DeviceKind, DeviceModel, DeviceModelBody, ExpandedPort, PortGroup } from "../api/types";
import { KINDS } from "./kinds";

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,79}$/;
export const GROUP_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const MAX_PORTS = 96;

export const PORT_TYPES = ["rj45", "sfp", "sfp_plus", "sfp28", "qsfp", "console", "mgmt", "usb"] as const;

/** One problem: `group` is the group's index, `field` the input it belongs to. */
export interface Problem {
  group?: number;
  field?: keyof PortGroup | "slug" | "vendor" | "name" | "kind" | "height_u";
  message: string;
}

/** Mirrors backend `parse_poe`; throws an Error with the backend's wording. */
export function parsePoe(spec: string, start: number, count: number): Set<number> {
  const trimmed = spec.trim();
  const seen = new Set<number>();
  if (!trimmed) return seen;
  const first = start;
  const last = start + count - 1;
  for (const raw of trimmed.split(",")) {
    const part = raw.trim();
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) throw new Error(`invalid PoE range '${part}'`);
    const lo = Number(m[1]);
    const hi = m[2] === undefined ? lo : Number(m[2]);
    if (lo > hi) throw new Error(`PoE range '${part}' is backwards`);
    if (lo < first || hi > last) throw new Error(`PoE range '${part}' lies outside ports ${first}-${last}`);
    const span: number[] = [];
    for (let n = lo; n <= hi; n++) span.push(n);
    if (span.some((n) => seen.has(n))) throw new Error(`PoE ranges overlap at '${part}'`);
    span.forEach((n) => seen.add(n));
  }
  return seen;
}

type Full = PortGroup;

const withDefaults = (g: DeviceModelBody["groups"][number]): Full => ({
  start: 1,
  rows: 1,
  numbering: "sequential",
  speed_mbps: null,
  poe: "",
  ...g,
});

const isInt = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Every problem in a draft, located so the editor can show it next to the field. */
export function validateModel(body: DeviceModelBody): Problem[] {
  const out: Problem[] = [];
  const slug = body.slug.trim();
  if (!SLUG_RE.test(slug)) out.push({ field: "slug", message: "slug must match ^[a-z0-9][a-z0-9-]{1,79}$" });
  if (!body.vendor.trim() || body.vendor.trim().length > 80)
    out.push({ field: "vendor", message: "vendor needs 1 to 80 characters" });
  if (!body.name.trim() || body.name.trim().length > 120)
    out.push({ field: "name", message: "name needs 1 to 120 characters" });
  if (!KINDS.includes(body.kind)) out.push({ field: "kind", message: "unknown kind" });
  if (!isInt(body.height_u) || body.height_u < 0 || body.height_u > 4)
    out.push({ field: "height_u", message: "height must be 0 to 4 U" });

  const groups = body.groups.map(withDefaults);
  groups.forEach((g, i) => {
    const at = (field: Problem["field"], message: string) => {
      out.push({ group: i, field, message });
    };
    if (!GROUP_ID_RE.test(g.id)) at("id", "id must match ^[a-z0-9][a-z0-9_-]{0,31}$");
    if (!(PORT_TYPES as readonly string[]).includes(g.type)) at("type", "unknown port type");
    if (!isInt(g.count) || g.count < 1 || g.count > MAX_PORTS) at("count", `count must be 1 to ${MAX_PORTS}`);
    if (!isInt(g.start) || g.start < 0 || g.start > 999) at("start", "start must be 0 to 999");
    if (!isInt(g.rows) || g.rows < 1 || g.rows > 4) at("rows", "rows must be 1 to 4");
    if (g.numbering !== "sequential" && g.numbering !== "odd_top") at("numbering", "unknown numbering");
    if (g.speed_mbps !== null && (!isInt(g.speed_mbps) || g.speed_mbps <= 0))
      at("speed_mbps", "speed must be a positive number of Mbps");
    if (g.poe.length > 120) at("poe", "PoE ranges are limited to 120 characters");
    else if (isInt(g.count) && isInt(g.start) && g.count >= 1) {
      try {
        parsePoe(g.poe, g.start, g.count);
      } catch (e) {
        at("poe", e instanceof Error ? e.message : "invalid PoE");
      }
    }
  });

  const ids = groups.map((g) => g.id);
  const dupes = [...new Set(ids.filter((id) => ids.filter((x) => x === id).length > 1))].sort();
  dupes.forEach((id) => {
    ids.forEach((x, i) => {
      if (x === id) out.push({ group: i, field: "id", message: `duplicate group id '${id}'` });
    });
  });

  const countsOk = groups.every((g) => isInt(g.count));
  if (countsOk) {
    const total = groups.reduce((n, g) => n + g.count, 0);
    if (total < 1 || total > MAX_PORTS)
      out.push({ message: `a model needs 1 to ${MAX_PORTS} ports in total, got ${total}` });
  }
  const used = new Map<string, Map<number, number>>();
  groups.forEach((g, i) => {
    if (!isInt(g.count) || !isInt(g.start) || g.count < 1) return;
    const seen = used.get(g.type) ?? new Map<number, number>();
    used.set(g.type, seen);
    const clash: number[] = [];
    for (let n = g.start; n < g.start + g.count; n++) {
      if (seen.has(n)) clash.push(n);
      seen.set(n, i);
    }
    if (clash.length) {
      const shown = clash.length > 6 ? `${clash.slice(0, 6).join(", ")}, ...` : clash.join(", ");
      out.push({ group: i, field: "start", message: `port numbers ${shown} are used twice in ${g.type} groups` });
    }
  });
  return out;
}

/** Mirrors backend `expand_ports`: sequential runs along a row, odd_top down a column. */
export function expandPorts(groups: Full[]): ExpandedPort[] {
  const ports: ExpandedPort[] = [];
  for (const g of groups) {
    const rows = Math.min(g.rows, g.count);
    const cols = Math.ceil(g.count / rows);
    const poe = parsePoe(g.poe, g.start, g.count);
    for (let i = 0; i < g.count; i++) {
      const odd = g.numbering === "odd_top";
      const number = g.start + i;
      ports.push({
        number,
        label: String(number),
        group: g.id,
        type: g.type,
        speed_mbps: g.speed_mbps,
        poe: poe.has(number),
        row: odd ? i % rows : Math.floor(i / cols),
        col: odd ? Math.floor(i / rows) : i % cols,
      });
    }
  }
  return ports;
}

export const describeProblem = (p: Problem, body: DeviceModelBody): string =>
  p.group === undefined ? p.message : `Group ${body.groups[p.group]?.id || p.group + 1}: ${p.message}`;

/** Validates a draft and expands it into what `FrontPanel` draws, or lists what is wrong. */
export function expandModel(body: DeviceModelBody): DeviceModel | { errors: string[] } {
  const problems = validateModel(body);
  if (problems.length) return { errors: [...new Set(problems.map((p) => describeProblem(p, body)))] };
  const groups = body.groups.map(withDefaults);
  return {
    slug: body.slug.trim(),
    vendor: body.vendor.trim(),
    name: body.name.trim(),
    kind: body.kind as DeviceKind,
    height_u: body.height_u,
    builtin: false,
    port_count: groups.reduce((n, g) => n + g.count, 0),
    groups,
    ports: expandPorts(groups),
  };
}

export const isModel = (r: DeviceModel | { errors: string[] }): r is DeviceModel => !("errors" in r);
