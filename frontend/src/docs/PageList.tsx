import { forwardRef, type Ref } from "react";
import { Link } from "react-router";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import SearchResults from "./SearchResults";
import type { PageSummary } from "../api/types";

export function relativeTime(iso: string, now = Date.now()): string {
  const t = Date.parse(iso.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(t).toISOString().slice(0, 10);
}

interface Props {
  state: { status: "loading" } | { status: "error"; message: string } | { status: "ready"; pages: PageSummary[] };
  filter: string;
  onFilter: (v: string) => void;
  activeSlug?: string;
  onRetry: () => void;
  onNew: () => void;
}

function PageList(
  { state, filter, onFilter, activeSlug, onRetry, onNew }: Props,
  inputRef: Ref<HTMLInputElement>,
) {
  const readOnly = useReadOnly();
  const base = useBasePath();
  const searching = filter.trim() !== "";
  return (
    <div className="docs-list">
      <div className="docs-list__head">
        <input
          ref={inputRef}
          type="search"
          aria-label="Search pages"
          placeholder="Search pages"
          value={filter}
          onChange={(e) => onFilter(e.target.value)}
        />
        {!readOnly && (
          <button type="button" className="btn btn--secondary" onClick={onNew}>
            New page
          </button>
        )}
      </div>

      {state.status === "loading" && (
        <div role="status" aria-label="Loading pages" className="docs-skel">
          <span className="sr-only">Loading pages</span>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="docs-skel__row" aria-hidden="true" />
          ))}
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className="notice">
          <p>{state.message}</p>
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {state.status === "ready" && state.pages.length === 0 && (
        <div className="docs-listempty">
          {filter ? (
            <p>No page title matches “{filter}”.</p>
          ) : (
            <>
              <p>
                {readOnly
                  ? "No pages have been written yet."
                  : "No pages yet. Device pages and free notes live here."}
              </p>
              {!readOnly && (
                <button type="button" className="btn btn--primary" onClick={onNew}>
                  New page
                </button>
              )}
            </>
          )}
        </div>
      )}

      {searching && state.status === "ready" && state.pages.length > 0 && (
        <h3 className="docs-list__heading">Titles</h3>
      )}

      {state.status === "ready" && state.pages.length > 0 && (
        <ul className="docs-items">
          {state.pages.map((p) => (
            <li key={p.id}>
              <Link
                to={`${base}/docs/${p.slug}`}
                className="docs-item"
                aria-current={p.slug === activeSlug ? "page" : undefined}
              >
                <span className="docs-item__title">
                  {p.title}
                  {p.node_id !== null && <span className="docs-tag">device</span>}
                </span>
                <span className="docs-item__meta">
                  <span className="docs-mono">{p.slug}</span>
                  <span className="num">{relativeTime(p.updated_at)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {searching && (
        <>
          <h3 className="docs-list__heading">In page text</h3>
          <SearchResults q={filter} />
        </>
      )}
    </div>
  );
}

export default forwardRef(PageList);
