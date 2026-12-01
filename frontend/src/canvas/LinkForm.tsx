import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../api/client";
import type { Link, LinkKind, LinkUpdate } from "../api/types";
import { linkGlyphs } from "../icons/links";
import Field from "./Field";
import { formatSpeed } from "./LinkEdge";
import {
  fieldErrors,
  validateLink,
  type Errors,
  type LinkDraft,
  type LinkField,
} from "./validate";

export const LINK_KINDS: LinkKind[] = ["ethernet", "wifi", "vlan", "virtual"];

export const KIND_LABELS: Record<LinkKind, string> = {
  ethernet: "Ethernet",
  wifi: "Wi-Fi",
  vlan: "VLAN",
  virtual: "Virtual",
};

const FIELDS: readonly LinkField[] = ["kind", "label", "vlan_id", "speed_mbps"];

const fromLink = (l: Link): LinkDraft => ({
  kind: l.kind,
  label: l.label,
  vlan_id: l.vlan_id == null ? "" : String(l.vlan_id),
  speed_mbps: l.speed_mbps == null ? "" : String(l.speed_mbps),
});

const clean = (d: LinkDraft): LinkDraft => ({
  kind: d.kind,
  label: d.label.trim(),
  vlan_id: d.vlan_id.trim(),
  speed_mbps: d.speed_mbps.trim(),
});

interface LinkFormProps {
  link: Link;
  fromLabel: string;
  toLabel: string;
  onSaved?: (link: Link) => void;
  onDeleted?: () => void;
  onGone?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export default function LinkForm({
  link,
  fromLabel,
  toLabel,
  onSaved,
  onDeleted,
  onGone,
  onDirtyChange,
}: LinkFormProps) {
  const [baseline, setBaseline] = useState<LinkDraft>(() => fromLink(link));
  const [draft, setDraft] = useState<LinkDraft>(baseline);
  const [errors, setErrors] = useState<Errors<LinkField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const firstRef = useRef<HTMLSelectElement>(null);

  const dirty = useMemo(() => {
    const a = clean(draft);
    const b = clean(baseline);
    return FIELDS.some((k) => a[k] !== b[k]);
  }, [draft, baseline]);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const set = (k: LinkField) => (v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));
  };

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 404) {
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
    const found = validateLink(draft);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    const now = clean(draft);
    const base = clean(baseline);
    const body: LinkUpdate = {};
    if (now.kind !== base.kind) body.kind = now.kind as LinkKind;
    if (now.label !== base.label) body.label = now.label;
    if (now.vlan_id !== base.vlan_id)
      body.vlan_id = now.vlan_id === "" ? null : Number(now.vlan_id);
    if (now.speed_mbps !== base.speed_mbps)
      body.speed_mbps = now.speed_mbps === "" ? null : Number(now.speed_mbps);
    setBusy("save");
    try {
      const saved = await api.links.update(link.id, body);
      setBaseline(fromLink(saved));
      setDraft(fromLink(saved));
      onSaved?.(saved);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (busy) return;
    if (!window.confirm(`Delete the link between ${fromLabel} and ${toLabel}?`)) return;
    setBusy("delete");
    setFormError(null);
    try {
      await api.links.remove(link.id);
      onDeleted?.();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(null);
    }
  };

  const Glyph = linkGlyphs[draft.kind as LinkKind] ?? linkGlyphs.ethernet;
  const speed = clean(draft).speed_mbps;
  const speedHint =
    speed && /^\d+$/.test(speed) && Number(speed) > 0
      ? `Shown on the canvas as ${formatSpeed(Number(speed))}`
      : undefined;
  const saving = busy === "save";

  return (
    <form className="editor-form" onSubmit={(e) => void submit(e)} noValidate>
      <p className="editor-form__ends">
        <span className="editor-form__end">{fromLabel}</span>
        <span aria-hidden="true"> {"->"} </span>
        <span className="sr-only"> to </span>
        <span className="editor-form__end">{toLabel}</span>
      </p>
      <fieldset className="editor-form__fields" disabled={busy !== null}>
        <Field id="link-kind" label="Kind" error={errors.kind}>
          {(p) => (
            <div className="select-row">
              <span className="select-row__glyph">
                <Glyph width={20} height={20} />
              </span>
              <select
                {...p}
                ref={firstRef}
                className="select"
                value={draft.kind}
                onChange={(e) => set("kind")(e.target.value)}
              >
                {LINK_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Field>
        <Field id="link-label" label="Label" error={errors.label}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={draft.label}
              placeholder="uplink"
              onChange={(e) => set("label")(e.target.value)}
            />
          )}
        </Field>
        <Field id="link-vlan" label="VLAN ID" error={errors.vlan_id}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              inputMode="numeric"
              value={draft.vlan_id}
              placeholder="20"
              onChange={(e) => set("vlan_id")(e.target.value)}
            />
          )}
        </Field>
        <Field id="link-speed" label="Speed Mbps" error={errors.speed_mbps} hint={speedHint}>
          {(p) => (
            <input
              {...p}
              className="input input--mono"
              inputMode="numeric"
              value={draft.speed_mbps}
              placeholder="1000"
              onChange={(e) => set("speed_mbps")(e.target.value)}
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
          className="btn btn--danger editor-form__delete"
          disabled={busy !== null}
          onClick={() => void remove()}
        >
          Delete link
        </button>
      </div>
    </form>
  );
}
