import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Node, NodeType, NodeUpdate } from "../api/types";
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

const EMPTY: NodeDraft = {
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

const fromNode = (n: Node): NodeDraft => ({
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

const trimmed = (d: NodeDraft): NodeDraft => ({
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
  const [baseline, setBaseline] = useState<NodeDraft>(() =>
    node ? fromNode(node) : EMPTY,
  );
  const [draft, setDraft] = useState<NodeDraft>(baseline);
  const [errors, setErrors] = useState<Errors<NodeField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const firstRef = useRef<HTMLSelectElement>(null);

  const dirty = useMemo(() => {
    const a = trimmed(draft);
    const b = trimmed(baseline);
    return KEYS.some((k) => a[k] !== b[k]) || META_KEYS.some((k) => a[k] !== b[k]);
  }, [draft, baseline]);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const set = (k: NodeField) => (v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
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
        if (META_KEYS.some((k) => values[k] !== base[k])) body.meta = mergeMeta(node.meta, values);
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
                onChange={(e) => set("type")(e.target.value)}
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
        <Field id="node-model" label="Model" error={errors.model}>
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
        <Field id="node-mgmt-url" label="Management URL" error={errors.mgmt_url}>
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
            <button type="submit" className="btn btn--primary" disabled={busy !== null}>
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
