import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { api } from "../api/client";
import type {
  DeviceKind,
  DeviceModel,
  DeviceModelSummary,
  PortGroup,
} from "../api/types";
import ModelSpecCard from "../hardware/ModelSpecCard";
import FrontPanel, { TYPE_NAMES, speedText } from "../models/FrontPanel";
import { KINDS, KIND_LABELS, KIND_NAMES } from "../models/kinds";
import { clearModelCache, useModel } from "../models/useModel";
import AddDeviceDialog from "../models/AddDeviceDialog";
import ModelFilterBar from "../models/ModelFilterBar";
import {
  activeCount,
  fromSearchParams,
  toParams,
  toSearchParams,
  type ModelFilters,
} from "../models/filters";
import CloneDialog from "../models/CloneDialog";
import ImportDialog from "../models/ImportDialog";
import { downloadText } from "../models/download";
import { MAX_COMPARE, compareHref, useCompareSelection } from "../models/compare";
import "./models.css";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; models: DeviceModelSummary[] };

const NUMBERING: Record<PortGroup["numbering"], string> = {
  sequential: "Sequential",
  odd_top: "Odd on top",
};

const messageOf = (e: unknown) =>
  e instanceof Error ? e.message : "Request failed";

export default function Models() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const kindParam = params.get("kind");
  const kind = KINDS.includes(kindParam as DeviceKind)
    ? (kindParam as DeviceKind)
    : null;
  const filters = useMemo(() => fromSearchParams(params), [params]);
  const filterKey = JSON.stringify(filters);
  const filtered = activeCount(filters) > 0;
  const cmp = useCompareSelection();
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const [manualImport, setManualImport] = useState(false);
  const [closedToken, setClosedToken] = useState<number | undefined>();
  const navigate = useNavigate();
  const location = useLocation();
  const importToken = (location.state as { importYaml?: number } | null)
    ?.importYaml;
  const importing =
    manualImport || (!!importToken && importToken !== closedToken);
  const closeImport = () => {
    setManualImport(false);
    setClosedToken(importToken);
  };

  const update = useCallback(
    (
      patch:
        | { q?: string; kind?: DeviceKind | null }
        | Record<string, string | null>,
    ) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v) next.set(k, v);
            else next.delete(k);
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const setFilters = useCallback(
    (next: ModelFilters) => update(toSearchParams(next)),
    [update],
  );

  useEffect(() => {
    let live = true;
    const active = JSON.parse(filterKey) as ModelFilters;
    const t = window.setTimeout(
      () => {
        setList({ status: "loading" });
        api.models
          .list({
            ...(kind ? { kind } : {}),
            ...(q.trim() ? { q: q.trim() } : {}),
            ...toParams(active),
          })
          .then((models) => live && setList({ status: "ready", models }))
          .catch(
            (e: unknown) =>
              live && setList({ status: "error", message: messageOf(e) }),
          );
      },
      q ? 200 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q, kind, filterKey, tries]);

  const search = params.toString() ? `?${params.toString()}` : "";

  return (
    <div className="models">
      <header className="models__head">
        <div className="models__head-text">
          <h1 className="models__title">Models</h1>
          <p className="models__lede">
            Device catalog. Each model draws its real front panel.
          </p>
        </div>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => setManualImport(true)}
        >
          Import YAML
        </button>
      </header>
      {importing && (
        <ImportDialog
          onClose={closeImport}
          onImported={(m) => {
            clearModelCache(m.slug);
            closeImport();
            setTries((n) => n + 1);
            void navigate(`/models/${encodeURIComponent(m.slug)}`);
          }}
        />
      )}
      <div className={`models__body${slug ? " models__body--detail" : ""}`}>
        <section className="models__list" aria-label="Catalog">
          <input
            type="search"
            className="models__search"
            aria-label="Search models"
            placeholder="Search vendor or name"
            value={q}
            onChange={(e) => update({ q: e.target.value })}
          />
          <div
            className="models__chips"
            role="group"
            aria-label="Filter by kind"
          >
            <button
              type="button"
              className="models__chip"
              aria-pressed={kind === null}
              onClick={() => update({ kind: null })}
            >
              All
            </button>
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                className="models__chip"
                aria-pressed={kind === k}
                onClick={() => update({ kind: kind === k ? null : k })}
              >
                {KIND_NAMES[k]}
              </button>
            ))}
          </div>
          <ModelFilterBar filters={filters} onChange={setFilters} />
          {list.status === "loading" && (
            <div
              className="models__skeletons"
              role="status"
              aria-label="Loading models"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="models__skeleton" />
              ))}
            </div>
          )}
          {list.status === "error" && (
            <div className="models__note" role="alert">
              <p>{list.message}</p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setTries((n) => n + 1)}
              >
                Retry
              </button>
            </div>
          )}
          {list.status === "ready" && list.models.length === 0 && (
            <div className="models__note">
              <p>
                {filtered
                  ? "No models match these filters"
                  : q || kind
                    ? `No models match "${q.trim() || KIND_NAMES[kind as DeviceKind]}"`
                    : "The catalog is empty"}
              </p>
              {(q || kind || filtered) && (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setParams({}, { replace: true })}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
          {list.status === "ready" && list.models.length > 0 && (
            <ul className="models__rows">
              {list.models.map((m) => (
                <li key={m.slug} className="models__item">
                  <Link
                    to={`/models/${encodeURIComponent(m.slug)}${search}`}
                    className="models__row"
                    aria-current={m.slug === slug ? "true" : undefined}
                  >
                    <span className="models__row-main">
                      <span className="models__row-name">
                        <span className="models__row-vendor">{m.vendor}</span>{" "}
                        {m.name}
                      </span>
                      <span className="models__row-kind">
                        {KIND_LABELS[m.kind]}
                      </span>
                    </span>
                    <span className="models__row-side">
                      {m.ram_max_gb != null && (
                        <span
                          className="models__mono models__ram"
                          aria-label={`max RAM ${m.ram_max_gb} GB`}
                        >
                          {m.ram_max_gb} GB
                        </span>
                      )}
                      <span
                        className="models__mono"
                        aria-label={`${m.port_count} ports`}
                      >
                        {m.port_count}
                      </span>
                      {m.builtin && (
                        <span className="models__tag">Built-in</span>
                      )}
                    </span>
                  </Link>
                  <button
                    type="button"
                    className="models__cmp"
                    aria-pressed={cmp.selected.includes(m.slug)}
                    aria-label={`Compare ${m.vendor} ${m.name}`}
                    disabled={
                      cmp.selected.length >= MAX_COMPARE &&
                      !cmp.selected.includes(m.slug)
                    }
                    title={
                      cmp.selected.length >= MAX_COMPARE &&
                      !cmp.selected.includes(m.slug)
                        ? `Up to ${MAX_COMPARE} models`
                        : undefined
                    }
                    onClick={() => cmp.toggle(m.slug)}
                  >
                    Compare
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cmp.selected.length > 0 && (
            <div className="models__tray" role="region" aria-label="Compare selection">
              <span className="models__mono">{cmp.selected.length} selected</span>
              {cmp.selected.length >= 2 ? (
                <Link className="btn btn--primary" to={compareHref(cmp.selected)}>
                  Compare
                </Link>
              ) : (
                <span className="btn btn--primary" aria-disabled="true">
                  Compare
                </span>
              )}
              <button type="button" className="btn btn--secondary" onClick={cmp.clear}>
                Clear
              </button>
            </div>
          )}
        </section>
        <section className="models__detail" aria-label="Model detail">
          {slug ? (
            <Detail
              key={slug}
              slug={slug}
              onChanged={() => setTries((n) => n + 1)}
            />
          ) : (
            <p className="models__empty">
              Select a model to see its front panel
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function Detail({ slug, onChanged }: { slug: string; onChanged: () => void }) {
  const { state, retry } = useModel(slug);
  if (!state || state.status === "loading")
    return (
      <div
        className="models__skeleton models__skeleton--detail"
        role="status"
        aria-label="Loading model"
      />
    );
  if (state.status === "error")
    return (
      <div className="models__note" role="alert">
        <p>{state.message}</p>
        <button type="button" className="btn btn--secondary" onClick={retry}>
          Retry
        </button>
      </div>
    );
  return <ModelDetail model={state.model} onChanged={onChanged} />;
}

function ModelDetail({
  model,
  onChanged,
}: {
  model: DeviceModel;
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const [cloning, setCloning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function exportYaml() {
    setActionError(null);
    try {
      downloadText(
        `${model.slug}.yaml`,
        await api.models.exportYaml(model.slug),
      );
    } catch (e) {
      setActionError(messageOf(e));
    }
  }

  async function remove() {
    if (!window.confirm(`Delete ${model.vendor} ${model.name}?`)) return;
    setActionError(null);
    try {
      await api.models.remove(model.slug);
      clearModelCache(model.slug);
      onChanged();
      void navigate("/models");
    } catch (e) {
      setActionError(messageOf(e));
    }
  }

  return (
    <>
      <div className="models__detail-head">
        <h2 className="models__detail-name">
          {model.vendor} {model.name}
        </h2>
        <p className="models__detail-meta">
          {KIND_LABELS[model.kind]}
          {model.builtin && <span className="models__tag">Built-in</span>}
        </p>
        <div className="models__actions">
          {model.builtin ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setCloning(true)}
            >
              Clone to edit
            </button>
          ) : (
            <Link
              className="btn btn--primary"
              to={`/models/${encodeURIComponent(model.slug)}/edit`}
            >
              Edit
            </Link>
          )}
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => setAdding(true)}
          >
            Add device
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => void exportYaml()}
          >
            Export YAML
          </button>
          {!model.builtin && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void remove()}
            >
              Delete
            </button>
          )}
        </div>
        {actionError && (
          <p className="models__error" role="alert">
            {actionError}
          </p>
        )}
      </div>
      {adding && (
        <AddDeviceDialog model={model} onClose={() => setAdding(false)} />
      )}
      {cloning && (
        <CloneDialog source={model} onClose={() => setCloning(false)} />
      )}
      <FrontPanel model={model} />
      <ModelSpecCard specs={model.specs} />
      <p className="models__count">
        <span className="models__mono">{model.port_count}</span> ports in{" "}
        <span className="models__mono">{model.groups.length}</span>{" "}
        {model.groups.length === 1 ? "group" : "groups"}
      </p>
      <div
        className="models__table-wrap"
        tabIndex={0}
        role="group"
        aria-label="Port groups, scrolls sideways"
      >
        <table className="models__table">
          <thead>
            <tr>
              <th scope="col">Group</th>
              <th scope="col">Type</th>
              <th scope="col" className="models__num">
                Count
              </th>
              <th scope="col" className="models__num">
                Start
              </th>
              <th scope="col">Numbering</th>
              <th scope="col">Speed</th>
              <th scope="col">PoE</th>
            </tr>
          </thead>
          <tbody>
            {model.groups.map((g) => (
              <tr key={g.id}>
                <th scope="row" className="models__mono">
                  {g.id}
                </th>
                <td>{TYPE_NAMES[g.type]}</td>
                <td className="models__num models__mono">{g.count}</td>
                <td className="models__num models__mono">{g.start}</td>
                <td>{NUMBERING[g.numbering]}</td>
                <td className="models__mono">
                  {speedText(g.speed_mbps) || "-"}
                </td>
                <td className="models__mono">{g.poe || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
