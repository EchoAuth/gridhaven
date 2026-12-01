import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { DeviceKind, DeviceModel, DeviceModelBody, PortGroup, PortType } from "../api/types";
import CloneDialog from "../models/CloneDialog";
import FrontPanel, { TYPE_NAMES } from "../models/FrontPanel";
import { expandModel, isModel, PORT_TYPES, validateModel, type Problem } from "../models/expand";
import { KINDS, KIND_LABELS } from "../models/kinds";
import { clearModelCache } from "../models/useModel";
import "./model-editor.css";

/** Numeric inputs hold text so a field can be empty while typing. */
interface FormGroup {
  key: number;
  id: string;
  type: PortType;
  count: string;
  start: string;
  rows: string;
  numbering: PortGroup["numbering"];
  speed: string;
  poe: string;
}

interface Draft {
  vendor: string;
  name: string;
  kind: DeviceKind;
  height: string;
  groups: FormGroup[];
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "missing" }
  | { status: "ready"; model: DeviceModel };

const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));

let nextKey = 1;
const toForm = (g: PortGroup): FormGroup => ({
  key: nextKey++,
  id: g.id,
  type: g.type,
  count: String(g.count),
  start: String(g.start),
  rows: String(g.rows),
  numbering: g.numbering,
  speed: g.speed_mbps === null ? "" : String(g.speed_mbps),
  poe: g.poe,
});

const toDraft = (m: DeviceModel): Draft => ({
  vendor: m.vendor,
  name: m.name,
  kind: m.kind,
  height: String(m.height_u),
  groups: m.groups.map(toForm),
});

const toBody = (slug: string, d: Draft): DeviceModelBody => ({
  slug,
  vendor: d.vendor,
  name: d.name,
  kind: d.kind,
  height_u: num(d.height),
  groups: d.groups.map((g) => ({
    id: g.id,
    type: g.type,
    count: num(g.count),
    start: num(g.start),
    rows: num(g.rows),
    numbering: g.numbering,
    speed_mbps: g.speed.trim() === "" ? null : num(g.speed),
    poe: g.poe,
  })),
});

const NUMBERING_LABEL: Record<PortGroup["numbering"], string> = {
  sequential: "Sequential",
  odd_top: "Odd on top",
};

function Arrow({ down }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d={down ? "M5 8l5 5 5-5" : "M5 12l5-5 5 5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Cross() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export default function ModelEditor() {
  const { slug = "" } = useParams();
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<{ slug: string; tries: number; state: LoadState } | null>(null);

  useEffect(() => {
    let live = true;
    const done = (state: LoadState) => live && setResult({ slug, tries, state });
    api.models
      .get(slug)
      .then((model) => done({ status: "ready", model }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) done({ status: "missing" });
        else done({ status: "error", message: e instanceof Error ? e.message : "Request failed" });
      });
    return () => {
      live = false;
    };
  }, [slug, tries]);

  const load: LoadState =
    result && result.slug === slug && result.tries === tries ? result.state : { status: "loading" };

  return (
    <div className="medit">
      <nav className="medit__crumbs" aria-label="Breadcrumb">
        <Link to={slug ? `/models/${encodeURIComponent(slug)}` : "/models"}>Models</Link>
      </nav>
      {load.status === "loading" && (
        <div className="medit__skeleton" role="status" aria-label="Loading model">
          <div className="medit__skel-bar" />
          <div className="medit__skel-block" />
          <div className="medit__skel-block" />
        </div>
      )}
      {load.status === "missing" && (
        <div className="medit__note">
          <h1 className="medit__title">Model not found</h1>
          <p>No model has the slug {slug}.</p>
          <Link className="btn btn--secondary" to="/models">
            Back to models
          </Link>
        </div>
      )}
      {load.status === "error" && (
        <div className="medit__note" role="alert">
          <p>{load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={() => setTries((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {load.status === "ready" && load.model.builtin && <BuiltinNotice model={load.model} />}
      {load.status === "ready" && !load.model.builtin && <Editor key={load.model.slug} initial={load.model} />}
    </div>
  );
}

function BuiltinNotice({ model }: { model: DeviceModel }) {
  const [cloning, setCloning] = useState(false);
  return (
    <div className="medit__note">
      <h1 className="medit__title">
        {model.vendor} {model.name}
      </h1>
      <p>Built-in models are read-only. Clone this one to change its port groups.</p>
      <button type="button" className="btn btn--primary" onClick={() => setCloning(true)}>
        Clone to edit
      </button>
      {cloning && <CloneDialog source={model} onClose={() => setCloning(false)} />}
    </div>
  );
}

function Editor({ initial }: { initial: DeviceModel }) {
  const slug = initial.slug;
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [saved, setSaved] = useState(() => JSON.stringify(toBody(slug, toDraft(initial))));
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [lastValid, setLastValid] = useState<DeviceModel>(initial);

  const body = useMemo(() => toBody(slug, draft), [slug, draft]);
  const problems = useMemo(() => validateModel(body), [body]);
  const expanded = useMemo(() => expandModel(body), [body]);
  const valid = isModel(expanded);
  if (isModel(expanded) && expanded !== lastValid) setLastValid(expanded);
  const errorList = isModel(expanded) ? [] : expanded.errors;
  const dirty = JSON.stringify(body) !== saved;
  const canSave = dirty && valid && !saving;
  const empty = draft.groups.length === 0;

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setServerError(null);
    setJustSaved(false);
  };
  const editGroup = (key: number, patch: Partial<FormGroup>) =>
    edit({ groups: draft.groups.map((g) => (g.key === key ? { ...g, ...patch } : g)) });

  const addGroup = () => {
    const used = new Set(draft.groups.map((g) => g.id));
    let n = draft.groups.length + 1;
    while (used.has(`group-${n}`)) n++;
    const top = draft.groups
      .filter((g) => g.type === "rj45")
      .reduce((m, g) => Math.max(m, num(g.start) + num(g.count) || 0), 1);
    edit({
      groups: [
        ...draft.groups,
        { key: nextKey++, id: `group-${n}`, type: "rj45", count: "8", start: String(top), rows: "1", numbering: "sequential", speed: "1000", poe: "" },
      ],
    });
  };
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= draft.groups.length) return;
    const groups = [...draft.groups];
    [groups[i], groups[j]] = [groups[j], groups[i]];
    edit({ groups });
  };
  const remove = (key: number) => edit({ groups: draft.groups.filter((g) => g.key !== key) });

  const save = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    setServerError(null);
    try {
      const made = await api.models.update(slug, body);
      clearModelCache(slug);
      setLastValid(made);
      setSaved(JSON.stringify(body));
      setJustSaved(true);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [canSave, slug, body]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);
  const blocker = useBlocker(() => dirtyRef.current);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Discard unsaved changes to this model?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const fieldProblems = (group: number | undefined, field: Problem["field"]) =>
    problems.filter((p) => p.group === group && p.field === field).map((p) => p.message);

  return (
    <>
      <header className="medit__head">
        <div className="medit__heading">
          <h1 className="medit__title">Edit model</h1>
          <p className="medit__slug">
            <span>Slug</span> <code className="medit__mono" aria-label="Slug, read-only">{slug}</code>
          </p>
        </div>
        <div className="medit__save">
          <span className="medit__state" role="status">
            {saving ? "Saving" : dirty ? "Unsaved changes" : justSaved ? "Saved" : ""}
          </span>
          <button type="button" className="btn btn--primary" disabled={!canSave} onClick={() => void save()}>
            Save
          </button>
        </div>
      </header>

      {serverError && (
        <p className="medit__error" role="alert">
          {serverError}
        </p>
      )}

      <section className="medit__meta" aria-label="Model details">
        <Field label="Vendor" errors={fieldProblems(undefined, "vendor")}>
          {(p) => <input {...p} value={draft.vendor} maxLength={80} onChange={(e) => edit({ vendor: e.target.value })} />}
        </Field>
        <Field label="Name" errors={fieldProblems(undefined, "name")}>
          {(p) => <input {...p} value={draft.name} maxLength={120} onChange={(e) => edit({ name: e.target.value })} />}
        </Field>
        <Field label="Kind" errors={[]}>
          {(p) => (
            <select {...p} value={draft.kind} onChange={(e) => edit({ kind: e.target.value as DeviceKind })}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Height (U)" errors={fieldProblems(undefined, "height_u")} mono>
          {(p) => (
            <input {...p} type="number" min={0} max={4} inputMode="numeric" value={draft.height} onChange={(e) => edit({ height: e.target.value })} />
          )}
        </Field>
      </section>

      <div className="medit__work">
        <section className="medit__groups" aria-label="Port groups">
          <div className="medit__bar">
            <h2 className="medit__h2">Port groups</h2>
            <button type="button" className="btn btn--secondary" onClick={addGroup}>
              Add group
            </button>
          </div>
          {empty && (
            <div className="medit__note">
              <p>Add a port group to start</p>
              <button type="button" className="btn btn--primary" onClick={addGroup}>
                Add group
              </button>
            </div>
          )}
          <ol className="medit__list">
            {draft.groups.map((g, i) => {
              const label = g.id || `${i + 1}`;
              const f = (field: Problem["field"]) => fieldProblems(i, field);
              return (
                <li key={g.key} className="medit__group">
                  <div className="medit__group-head">
                    <span className="medit__group-title">
                      Group <span className="medit__mono">{i + 1}</span>
                    </span>
                    <span className="medit__group-tools">
                      <button type="button" className="icon-btn" aria-label={`Move group ${label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                        <Arrow />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Move group ${label} down`}
                        disabled={i === draft.groups.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <Arrow down />
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Remove group ${label}`} onClick={() => remove(g.key)}>
                        <Cross />
                      </button>
                    </span>
                  </div>
                  <div className="medit__fields">
                    <Field label="Id" errors={f("id")} mono>
                      {(p) => <input {...p} value={g.id} spellCheck={false} onChange={(e) => editGroup(g.key, { id: e.target.value })} />}
                    </Field>
                    <Field label="Type" errors={f("type")}>
                      {(p) => (
                        <select {...p} value={g.type} onChange={(e) => editGroup(g.key, { type: e.target.value as PortType })}>
                          {PORT_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {TYPE_NAMES[t]}
                            </option>
                          ))}
                        </select>
                      )}
                    </Field>
                    <Field label="Count" errors={f("count")} mono>
                      {(p) => <input {...p} type="number" min={1} max={96} inputMode="numeric" value={g.count} onChange={(e) => editGroup(g.key, { count: e.target.value })} />}
                    </Field>
                    <Field label="Start" errors={f("start")} mono>
                      {(p) => <input {...p} type="number" min={0} max={999} inputMode="numeric" value={g.start} onChange={(e) => editGroup(g.key, { start: e.target.value })} />}
                    </Field>
                    <Field label="Rows" errors={f("rows")} mono>
                      {(p) => <input {...p} type="number" min={1} max={4} inputMode="numeric" value={g.rows} onChange={(e) => editGroup(g.key, { rows: e.target.value })} />}
                    </Field>
                    <Field label="Numbering" errors={f("numbering")}>
                      {(p) => (
                        <select {...p} value={g.numbering} onChange={(e) => editGroup(g.key, { numbering: e.target.value as PortGroup["numbering"] })}>
                          {(Object.keys(NUMBERING_LABEL) as PortGroup["numbering"][]).map((n) => (
                            <option key={n} value={n}>
                              {NUMBERING_LABEL[n]}
                            </option>
                          ))}
                        </select>
                      )}
                    </Field>
                    <Field label="Speed (Mbps)" errors={f("speed_mbps")} mono>
                      {(p) => <input {...p} type="number" min={1} inputMode="numeric" placeholder="none" value={g.speed} onChange={(e) => editGroup(g.key, { speed: e.target.value })} />}
                    </Field>
                    <Field label="PoE ranges" errors={f("poe")} mono wide>
                      {(p) => <input {...p} placeholder="1-4,7" spellCheck={false} value={g.poe} onChange={(e) => editGroup(g.key, { poe: e.target.value })} />}
                    </Field>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="medit__preview" aria-label="Live preview">
          <h2 className="medit__h2">Preview</h2>
          {!empty && errorList.length > 0 && (
            <div className="medit__errors" role="alert">
              <p>Fix these to update the preview</p>
              <ul>
                {errorList.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {empty ? (
            <p className="medit__muted">The front panel appears here once there is a group.</p>
          ) : (
            <div className={valid ? undefined : "medit__dim"} {...(valid ? {} : ({ inert: "" } as object))}>
              <FrontPanel model={lastValid} />
            </div>
          )}
          {valid && (
            <p className="medit__muted">
              <span className="medit__mono">{expanded.port_count}</span> ports in{" "}
              <span className="medit__mono">{expanded.groups.length}</span> {expanded.groups.length === 1 ? "group" : "groups"}
            </p>
          )}
        </section>
      </div>
    </>
  );
}

type InputProps = { id: string; className: string; "aria-invalid"?: true; "aria-describedby"?: string };

function Field({
  label,
  errors,
  mono,
  wide,
  children,
}: {
  label: string;
  errors: string[];
  mono?: boolean;
  wide?: boolean;
  children: (p: InputProps) => React.ReactNode;
}) {
  const id = useId();
  const errId = `${id}-err`;
  return (
    <div className={`medit__field${wide ? " medit__field--wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        className: `medit__input${mono ? " medit__mono" : ""}`,
        ...(errors.length ? { "aria-invalid": true as const, "aria-describedby": errId } : {}),
      })}
      {errors.length > 0 && (
        <span id={errId} className="medit__field-error">
          {errors[0]}
        </span>
      )}
    </div>
  );
}

