import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import { KIND_NAMES } from "../models/kinds";
import ModelFilterBar from "../models/ModelFilterBar";
import {
  EMPTY_FILTERS,
  KIND_TO_NODE_TYPE,
  toParams,
  type ModelFilters,
} from "../models/filters";
import type {
  DeviceKind,
  DeviceModelSummary,
  Node,
  NodeCreate,
  NodeType,
  NodeUpdate,
} from "../api/types";
import { nodeIcons } from "../icons/nodes";
import Field from "./Field";
import {
  fieldErrors,
  validateNode,
  type Errors,
  type NodeDraft,
  type NodeField,
} from "./validate";

export const NODE_TYPES: NodeType[] = [
  "server",
  "vm",
  "container",
  "switch",
  "router",
  "ap",
  "nas",
  "iot",
  "service",
];

export const TYPE_LABELS: Record<NodeType, string> = {
  server: "Server",
  vm: "Virtual machine",
  container: "Container",
  switch: "Switch",
  router: "Router",
  ap: "Access point",
  nas: "NAS",
  iot: "IoT device",
  service: "Service",
};

const FIELDS: readonly NodeField[] = [
  "type",
  "label",
  "hostname",
  "ip",
  "mac",
  "notes",
  "model",
  "os",
  "serial",
  "mgmt_url",
];
const KEYS = ["type", "label", "hostname", "ip", "mac", "notes"] as const;
/** Optional fields kept in node.meta under the same key. */
const META_KEYS = ["model", "os", "serial", "mgmt_url"] as const;
type Meta = Record<string, unknown>;

const metaText = (meta: Meta | undefined, k: string): string => {
  const v = meta?.[k];
  return typeof v === "string" ? v : "";
};

/** Existing meta with the four optional keys set or removed; every other key survives. */
const mergeMeta = (base: Meta | undefined, d: NodeDraft): Meta => {
  const next: Meta = { ...(base ?? {}) };
  for (const k of META_KEYS) {
    const v = (d[k] ?? "").trim();
    if (v) next[k] = v;
    else delete next[k];
  }
  return next;
};

type Draft = NodeDraft & { model_slug: string };

const EMPTY: Draft = {
  model_slug: "",
  type: "server",
  label: "",
  hostname: "",
  ip: "",
  mac: "",
  notes: "",
  model: "",
  os: "",
  serial: "",
  mgmt_url: "",
};

const fromNode = (n: Node): Draft => ({
  model_slug: n.model_slug ?? "",
  type: n.type,
  label: n.label,
  hostname: n.hostname,
  ip: n.ip,
  mac: n.mac,
  notes: n.notes,
  model: metaText(n.meta, "model"),
  os: metaText(n.meta, "os"),
  serial: metaText(n.meta, "serial"),
  mgmt_url: metaText(n.meta, "mgmt_url"),
});

const fromPrefill = (p?: Partial<NodeCreate>): Draft => ({
  ...EMPTY,
  ...(p?.type ? { type: p.type } : {}),
  label: p?.label ?? "",
  hostname: p?.hostname ?? "",
  ip: p?.ip ?? "",
  mac: p?.mac ?? "",
  notes: p?.notes ?? "",
  model_slug: p?.model_slug ?? "",
});

const trimmed = (d: Draft): Draft => ({
  model_slug: d.model_slug,
  type: d.type,
  label: d.label.trim(),
  hostname: d.hostname.trim(),
  ip: d.ip.trim(),
  mac: d.mac.trim(),
  notes: d.notes.trim(),
  model: (d.model ?? "").trim(),
  os: (d.os ?? "").trim(),
  serial: (d.serial ?? "").trim(),
  mgmt_url: (d.mgmt_url ?? "").trim(),
});

interface NodeFormProps {
  canvasId: number;
  /** Absent for the create form. */
  node?: Node;
  /** Starting values for a new device (create mode only). */
  prefill?: Partial<NodeCreate>;
  /** Number of links that go with the device when it is deleted. */
  linkCount?: number;
  /** Where a new device lands, read at submit time. */
  getPosition?: () => { x: number; y: number };
  onCreated?: (node: Node) => void;
  onSaved?: (node: Node) => void;
  onDeleted?: () => void;
  /** The device is gone on the server (404). */
  onGone?: () => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export default function NodeForm({
  canvasId,
  node,
  prefill,
  linkCount = 0,
  getPosition,
  onCreated,
  onSaved,
  onDeleted,
  onGone,
  onCancel,
  onDirtyChange,
}: NodeFormProps) {
  const editing = node !== undefined;
  const [baseline, setBaseline] = useState<Draft>(() =>
    node ? fromNode(node) : fromPrefill(prefill),
  );
  const [draft, setDraft] = useState<Draft>(baseline);
  const [errors, setErrors] = useState<Errors<NodeField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const firstRef = useRef<HTMLSelectElement>(null);
  const [typeTouched, setTypeTouched] = useState(!!prefill?.type);

  const dirty = useMemo(() => {
    const a = trimmed(draft);
    const b = trimmed(baseline);
    return (
      a.model_slug !== b.model_slug ||
      KEYS.some((k) => a[k] !== b[k]) ||
      META_KEYS.some((k) => a[k] !== b[k])
    );
  }, [draft, baseline]);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const set = (k: NodeField | "model_slug") => (v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (k !== "model_slug")
      setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 404 && editing) {
      onGone?.();
      return;
    }
    const mapped = fieldErrors(err, FIELDS);
    setErrors(mapped.fields);
    setFormError(mapped.form);
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    const found = validateNode(draft);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    const values = trimmed(draft);
    setBusy("save");
    try {
      if (node) {
        const base = trimmed(baseline);
        const body: Record<string, unknown> = {};
        for (const k of KEYS) if (values[k] !== base[k]) body[k] = values[k];
        if (values.model_slug !== base.model_slug)
          body.model_slug = values.model_slug || null;
        if (META_KEYS.some((k) => values[k] !== base[k]))
          body.meta = mergeMeta(node.meta, values);
        const saved = await api.nodes.update(node.id, body as NodeUpdate);
        setBaseline(fromNode(saved));
        setDraft(fromNode(saved));
        onSaved?.(saved);
      } else {
        const pos = getPosition?.() ?? { x: 0, y: 0 };
        const meta = mergeMeta(undefined, values);
        const created = await api.nodes.create(canvasId, {
          type: values.type as NodeType,
          label: values.label,
          hostname: values.hostname,
          ip: values.ip,
          mac: values.mac,
          notes: values.notes,
          x: Math.round(pos.x),
          y: Math.round(pos.y),
          ...(Object.keys(meta).length > 0 ? { meta } : {}),
          ...(values.model_slug ? { model_slug: values.model_slug } : {}),
        });
        onCreated?.(created);
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!node || busy) return;
    const links =
      linkCount === 0
        ? "It has no links."
        : `Its ${linkCount} ${linkCount === 1 ? "link goes" : "links go"} with it.`;
    if (!window.confirm(`Delete ${node.label}? ${links}`)) return;
    setBusy("delete");
    setFormError(null);
    try {
      await api.nodes.remove(node.id);
      onDeleted?.();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const Glyph = nodeIcons[draft.type as NodeType] ?? nodeIcons.server;
  const saving = busy === "save";

  return (
    <form className="editor-form" onSubmit={(e) => void submit(e)} noValidate>
      <fieldset className="editor-form__fields" disabled={busy !== null}>
        <Field id="node-type" label="Type" error={errors.type}>
          {(p) => (
            <div className="select-row">
              <span className="select-row__glyph">
                <Glyph width={20} height={20} />
              </span>
              <select
                {...p}
                ref={firstRef}
                className="select"
                value={draft.type}
                onChange={(e) => {
                  setTypeTouched(true);
                  set("type")(e.target.value);
                }}
              >
                {NODE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Field>
        <Field id="node-label" label="Label" error={errors.label}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={draft.label}
              maxLength={200}
              onChange={(e) => set("label")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-hostname" label="Hostname" error={errors.hostname}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={draft.hostname}
              placeholder="nas-01.lan"
              onChange={(e) => set("hostname")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-ip" label="IP address" error={errors.ip}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              value={draft.ip}
              placeholder="10.0.0.12"
              onChange={(e) => set("ip")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-mac" label="MAC address" error={errors.mac}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              value={draft.mac}
              placeholder="AA:BB:CC:DD:EE:FF"
              onChange={(e) => set("mac")(e.target.value)}
            />
          )}
        </Field>
        <ModelPicker
          value={draft.model_slug}
          onChange={(slug, picked) => {
            set("model_slug")(slug);
            if (!editing && picked && !typeTouched)
              setDraft((d) => ({ ...d, type: KIND_TO_NODE_TYPE[picked.kind] }));
          }}
        />
        <Field id="node-model" label="Model (free text)" error={errors.model}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={draft.model ?? ""}
              onChange={(e) => set("model")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-os" label="OS" error={errors.os}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={draft.os ?? ""}
              onChange={(e) => set("os")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-serial" label="Serial" error={errors.serial}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              value={draft.serial ?? ""}
              onChange={(e) => set("serial")(e.target.value)}
            />
          )}
        </Field>
        <Field
          id="node-mgmt-url"
          label="Management URL"
          error={errors.mgmt_url}
        >
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              inputMode="url"
              value={draft.mgmt_url ?? ""}
              placeholder="https://10.0.0.12:8006"
              onChange={(e) => set("mgmt_url")(e.target.value)}
            />
          )}
        </Field>
        <Field id="node-notes" label="Notes" error={errors.notes}>
          {(p) => (
            <textarea
              {...p}
              className="textarea"
              rows={4}
              value={draft.notes}
              onChange={(e) => set("notes")(e.target.value)}
            />
          )}
        </Field>
      </fieldset>

      {formError && (
        <p role="alert" className="form-error">
          {formError}
        </p>
      )}

      <div className="editor-form__actions">
        {editing ? (
          <>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={!dirty || busy !== null}
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={!dirty || busy !== null}
              onClick={() => {
                setDraft(baseline);
                setErrors({});
                setFormError(null);
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={busy !== null}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--danger editor-form__delete"
              disabled={busy !== null}
              onClick={() => void remove()}
            >
              Delete device
            </button>
          </>
        ) : (
          <>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy !== null}
            >
              {saving ? "Saving..." : "Add device"}
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={busy !== null}
              onClick={onCancel}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </form>
  );
}

function ModelPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (slug: string, model?: DeviceModelSummary) => void;
}) {
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<ModelFilters>(EMPTY_FILTERS);
  const filterKey = JSON.stringify(filters);
  const [tries, setTries] = useState(0);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; models: DeviceModelSummary[] }
  >({ status: "loading" });
  const [known, setKnown] = useState<Record<string, DeviceModelSummary>>({});

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      () => {
        setState({ status: "loading" });
        const params = {
          ...(q.trim() ? { q: q.trim() } : {}),
          ...toParams(JSON.parse(filterKey) as ModelFilters),
        };
        api.models
          .list(Object.keys(params).length > 0 ? params : undefined)
          .then((models) => {
            if (!live) return;
            setKnown((k) => ({
              ...k,
              ...Object.fromEntries(models.map((m) => [m.slug, m])),
            }));
            setState({ status: "ready", models });
          })
          .catch((e: unknown) => {
            if (live)
              setState({
                status: "error",
                message: e instanceof Error ? e.message : "Request failed",
              });
          });
      },
      q ? 200 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, filterKey, tries]);

  const models = useMemo(
    () => (state.status === "ready" ? state.models : []),
    [state],
  );
  const groups = useMemo(() => {
    const by = new Map<DeviceKind, DeviceModelSummary[]>();
    for (const m of models) by.set(m.kind, [...(by.get(m.kind) ?? []), m]);
    return [...by.entries()].sort((a, b) =>
      KIND_NAMES[a[0]].localeCompare(KIND_NAMES[b[0]]),
    );
  }, [models]);
  const selected =
    value && !models.some((m) => m.slug === value) ? known[value] : undefined;

  return (
    <Field
      id="node-device-model"
      label="Device model"
      hint={
        state.status === "loading" ? (
          "Loading models..."
        ) : state.status === "error" ? (
          <>
            Could not load models.{" "}
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setTries((n) => n + 1)}
            >
              Retry
            </button>
          </>
        ) : undefined
      }
    >
      {(p) => (
        <>
          <input
            type="search"
            className="input"
            aria-label="Search device models"
            placeholder="Search models"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <ModelFilterBar filters={filters} onChange={setFilters} />
          <select
            {...p}
            className="select"
            value={value}
            onChange={(e) =>
              onChange(
                e.target.value,
                models.find((m) => m.slug === e.target.value),
              )
            }
          >
            <option value="">None</option>
            {value && !models.some((m) => m.slug === value) && (
              <option value={value}>
                {selected ? `${selected.vendor} ${selected.name}` : value}
              </option>
            )}
            {groups.map(([kind, list]) => (
              <optgroup key={kind} label={KIND_NAMES[kind]}>
                {list.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.vendor} {m.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </>
      )}
    </Field>
  );
}
