import { useEffect, useId, useState } from "react";
import { api } from "../api/client";
import type { ModelFacets } from "../api/types";
import {
  EMPTY_FILTERS,
  RAM_STEPS,
  activeCount,
  type ModelFilters,
} from "./filters";
import "./filterbar.css";

type FacetState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; facets: ModelFacets };

const FORM_NAMES: Record<string, string> = {
  tiny: "Tiny",
  micro: "Micro",
  mini: "Mini",
  sff: "SFF",
  desktop: "Desktop",
  tower: "Tower",
  "1u": "1U",
  "2u": "2U",
  "4u": "4U",
  desktop_switch: "Desktop switch",
  rack_switch: "Rack switch",
};

/** A compact row of spec filters. Controlled; the facet lists load once. */
export default function ModelFilterBar({
  filters,
  onChange,
}: {
  filters: ModelFilters;
  onChange: (next: ModelFilters) => void;
}) {
  const [facets, setFacets] = useState<FacetState>({ status: "loading" });
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const count = activeCount(filters);
  const patch = (p: Partial<ModelFilters>) => onChange({ ...filters, ...p });

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api.models.facets())
      .then((f) => {
        if (!live) return;
        const ok = Array.isArray(f?.vendors) && Array.isArray(f.families) && Array.isArray(f.form_factors);
        setFacets(ok ? { status: "ready", facets: f } : { status: "error" });
      })
      .catch(() => live && setFacets({ status: "error" }));
    return () => {
      live = false;
    };
  }, []);

  const ready = facets.status === "ready" ? facets.facets : null;
  // Keep a value that came from the URL selectable even before facets list it.
  const withCurrent = (list: string[], cur: string) =>
    cur && !list.includes(cur) ? [...list, cur] : list;

  return (
    <div className="mfilter">
      <button
        type="button"
        className="models__chip mfilter__toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        Filters ({count})
      </button>
      <div
        id={bodyId}
        className={`mfilter__body${open ? " mfilter__body--open" : ""}`}
      >
        {ready && (
          <>
            <select
              className="select mfilter__select"
              aria-label="Vendor"
              value={filters.vendor}
              onChange={(e) => patch({ vendor: e.target.value })}
            >
              <option value="">Any vendor</option>
              {withCurrent(ready.vendors, filters.vendor).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <select
              className="select mfilter__select"
              aria-label="Family"
              value={filters.family}
              onChange={(e) => patch({ family: e.target.value })}
            >
              <option value="">Any family</option>
              {withCurrent(ready.families, filters.family).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
            <select
              className="select mfilter__select"
              aria-label="Form factor"
              value={filters.form}
              onChange={(e) =>
                patch({ form: e.target.value as ModelFilters["form"] })
              }
            >
              <option value="">Any form factor</option>
              {ready.form_factors.map((v) => (
                <option key={v} value={v}>
                  {FORM_NAMES[v] ?? v}
                </option>
              ))}
            </select>
          </>
        )}
        <select
          className="select mfilter__select mfilter__num"
          aria-label="RAM max at least"
          value={filters.ram}
          onChange={(e) => patch({ ram: Number(e.target.value) })}
        >
          <option value={0}>Any RAM max</option>
          {RAM_STEPS.map((n) => (
            <option key={n} value={n}>
              RAM max {n} GB+
            </option>
          ))}
        </select>
        <button
          type="button"
          className="models__chip"
          aria-pressed={filters.bay25}
          onClick={() => patch({ bay25: !filters.bay25 })}
        >
          2.5" bay
        </button>
        <button
          type="button"
          className="models__chip"
          aria-pressed={filters.nic}
          onClick={() => patch({ nic: !filters.nic })}
        >
          2.5G+ NIC
        </button>
        {count > 0 && (
          <button
            type="button"
            className="mfilter__clear"
            onClick={() => onChange(EMPTY_FILTERS)}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
