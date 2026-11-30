import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { useBasePath } from "../auth/readOnly";
import type { SearchResult } from "../api/types";
import Snippet from "./Snippet";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; results: SearchResult[] };

export default function SearchResults({ q }: { q: string }) {
  const base = useBasePath();
  const [state, setState] = useState<State>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const query = q.trim();

  useEffect(() => {
    if (!query) return;
    let live = true;
    const t = window.setTimeout(() => {
      setState({ status: "loading" });
      api.pages
        .search(query)
        .then((results) => live && setState({ status: "ready", results }))
        .catch((e: unknown) =>
          live &&
          setState({ status: "error", message: e instanceof Error ? e.message : "Search failed" }),
        );
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [query, tries]);

  const retry = useCallback(() => setTries((n) => n + 1), []);

  if (!query) return null;

  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Searching page text" className="docs-skel docs-skel--tight">
        <span className="sr-only">Searching page text</span>
        <div className="docs-skel__row" aria-hidden="true" />
        <div className="docs-skel__row" aria-hidden="true" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="notice">
        <p>{state.message}</p>
        <button type="button" className="btn btn--secondary" onClick={retry}>
          Retry
        </button>
      </div>
    );
  }
  if (state.results.length === 0) {
    return <p className="docs-listempty">No page text matches “{query}”.</p>;
  }
  return (
    <ul className="docs-items">
      {state.results.map((r) => (
        <li key={r.page_id}>
          <Link to={`${base}/docs/${r.slug}`} className="docs-item">
            <span className="docs-item__title">{r.title}</span>
            <span className="docs-item__snippet">
              <Snippet text={r.snippet} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
