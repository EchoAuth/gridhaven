import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { DeviceModel } from "../api/types";
import { compareRows, parseAllSlugs, MAX_COMPARE, MISSING } from "../models/compare";
import "../models/compare.css";

type Slot =
  | { status: "loading" }
  | { status: "ready"; model: DeviceModel }
  | { status: "missing" }
  | { status: "error"; message: string };

export default function ModelCompare() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const all = useMemo(() => parseAllSlugs(params.get("slugs")), [params]);
  const slugs = useMemo(() => all.slice(0, MAX_COMPARE), [all]);
  const key = slugs.join(",");
  const [slots, setSlots] = useState<Record<string, Slot>>({});
  const [tries, setTries] = useState(0);
  const [onlyDiff, setOnlyDiff] = useState(false);

  useEffect(() => {
    let live = true;
    for (const slug of key ? key.split(",") : []) {
      api.models
        .get(slug)
        .then((model) => live && setSlots((s) => ({ ...s, [slug]: { status: "ready", model } })))
        .catch((e: unknown) => {
          if (!live) return;
          const slot: Slot =
            e instanceof ApiError && e.status === 404
              ? { status: "missing" }
              : { status: "error", message: e instanceof Error ? e.message : "Request failed" };
          setSlots((s) => ({ ...s, [slug]: slot }));
        });
    }
    return () => {
      live = false;
    };
  }, [key, tries]);

  const retry = useCallback(() => {
    setSlots({});
    setTries((n) => n + 1);
  }, []);

  const remove = (slug: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const rest = slugs.filter((s) => s !== slug);
        if (rest.length) next.set("slugs", rest.join(","));
        else next.delete("slugs");
        return next;
      },
      { replace: true },
    );

  const state = (slug: string): Slot => slots[slug] ?? { status: "loading" };
  const ready = slugs.flatMap((s) => {
    const st = state(s);
    return st.status === "ready" ? [st.model] : [];
  });
  const readyKey = ready.map((m) => m.slug).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => compareRows(ready), [readyKey]);
  const shown = onlyDiff ? rows.filter((r) => r.differs) : rows;
  const sections = shown.reduce<Array<{ name: string; rows: typeof shown }>>((acc, r) => {
    const last = acc[acc.length - 1];
    if (last && last.name === r.section) last.rows.push(r);
    else acc.push({ name: r.section, rows: [r] });
    return acc;
  }, []);
  const loading = slugs.some((s) => state(s).status === "loading");
  const errors = slugs.flatMap((s) => {
    const st = state(s);
    return st.status === "error" ? [{ slug: s, message: st.message }] : [];
  });

  const header = (
    <header className="mcmp__head">
      <div className="mcmp__head-text">
        <h1 className="mcmp__title">Compare models</h1>
        <Link to="/models" className="mcmp__back">
          Back to catalog
        </Link>
      </div>
      {slugs.length >= 2 && (
        <button
          type="button"
          className="mcmp__toggle"
          aria-pressed={onlyDiff}
          onClick={() => setOnlyDiff((v) => !v)}
        >
          Only differences
        </button>
      )}
    </header>
  );

  if (slugs.length < 2)
    return (
      <div className="mcmp">
        {header}
        <div className="mcmp__empty">
          <p>Pick two to four models to compare</p>
          <button type="button" className="btn btn--secondary" onClick={() => void navigate("/models")}>
            Open catalog
          </button>
        </div>
      </div>
    );

  return (
    <div className="mcmp">
      {header}
      {all.length > MAX_COMPARE && <p className="mcmp__note">Showing the first {MAX_COMPARE} models</p>}
      {errors.length > 0 && (
        <div className="mcmp__alerts">
          {errors.map((e) => (
            <div key={e.slug} className="mcmp__alert" role="alert">
              <p>
                Could not load {e.slug}: {e.message}
              </p>
              <button type="button" className="btn btn--secondary" onClick={retry}>
                Retry
              </button>
            </div>
          ))}
        </div>
      )}
      {loading ? (
        <div className="mcmp__skeleton" role="status" aria-label="Loading models" />
      ) : (
        <div className="mcmp__wrap" tabIndex={0} role="group" aria-label="Model comparison, scrolls sideways">
          <table className="mcmp__table">
            <thead>
              <tr>
                <th scope="col" className="mcmp__corner">
                  Spec
                </th>
                {slugs.map((slug) => {
                  const st = state(slug);
                  const model = st.status === "ready" ? st.model : null;
                  const name = model ? model.name : slug;
                  return (
                    <th key={slug} scope="col">
                      <div className="mcmp__col">
                        {model ? (
                          <Link to={`/models/${encodeURIComponent(slug)}`}>
                            <span className="mcmp__vendor">{model.vendor}</span>
                            {model.name}
                          </Link>
                        ) : st.status === "missing" ? (
                          <span>Model {slug} not found</span>
                        ) : (
                          <span>{slug}</span>
                        )}
                        <button
                          type="button"
                          className="mcmp__x"
                          aria-label={`Remove ${name} from comparison`}
                          onClick={() => remove(slug)}
                        >
                          Remove
                        </button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            {sections.length === 0 && (
              <tbody>
                <tr>
                  <td colSpan={slugs.length + 1}>
                    {ready.length < 2 ? "Nothing to compare yet" : "No differences between these models"}
                  </td>
                </tr>
              </tbody>
            )}
            {sections.map((sec) => (
              <tbody key={sec.name}>
                <tr>
                  <th scope="rowgroup" colSpan={slugs.length + 1} className="mcmp__section">
                    {sec.name}
                  </th>
                </tr>
                {sec.rows.map((r) => {
                  let i = -1;
                  return (
                    <tr key={r.label} className={r.differs ? "mcmp__row--differs" : undefined}>
                      <th scope="row" className="mcmp__label">
                        {r.label}
                        {r.differs && <span className="mcmp__mark">Differs</span>}
                      </th>
                      {slugs.map((slug) => {
                        if (state(slug).status !== "ready") return <td key={slug}>{MISSING}</td>;
                        i += 1;
                        return (
                          <td key={slug} className="mcmp__mono">
                            {r.values[i]}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
