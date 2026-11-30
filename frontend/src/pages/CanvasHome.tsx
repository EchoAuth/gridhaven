import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { TopbarActions } from "../app/TopbarActions";
import { ApiError, api } from "../api/client";
import type { Canvas } from "../api/types";
import "./pages.css";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; canvases: Canvas[] };

function messageOf(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : "Request failed";
}

export default function CanvasHome() {
  const readOnly = useReadOnly();
  const base = useBasePath();
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((canvases) => live && setState({ status: "ready", canvases }))
      .catch((e: unknown) => live && setState({ status: "error", message: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  async function create() {
    setCreating(true);
    setCreateError(null);
    try {
      await api.canvases.create({ name: "Untitled canvas" });
      reload();
    } catch (e) {
      setCreateError(messageOf(e));
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="page" aria-labelledby="canvases-title">
      <h2 id="canvases-title">Canvases</h2>

      {state.status === "loading" && (
        <div role="status" aria-label="Loading canvases" className="skeleton-list">
          <span className="sr-only">Loading canvases</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-row" aria-hidden="true" />
          ))}
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className="notice">
          <p>{state.message}</p>
          <button type="button" className="btn btn--secondary" onClick={reload}>
            Retry
          </button>
        </div>
      )}

      {state.status === "ready" && state.canvases.length === 0 && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">
            A canvas holds the devices, links and zones of one network, laid out the way you read it.
          </p>
          {!readOnly && (
            <button type="button" className="btn btn--primary" onClick={create} disabled={creating}>
              New canvas
            </button>
          )}
        </div>
      )}

      {state.status === "ready" && state.canvases.length > 0 && (
        <>
          {!readOnly && (
            <TopbarActions>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={create}
                disabled={creating}
              >
                New canvas
              </button>
            </TopbarActions>
          )}
          <ul className="canvas-list">
            {state.canvases.map((c) => (
              <li key={c.id} className="canvas-row">
                <div className="canvas-row__main">
                  <Link className="canvas-row__name" to={`${base}/canvas/${c.id}`}>
                    {c.name}
                  </Link>
                  {c.is_default && <span className="tag">Default</span>}
                  {c.description && <p className="canvas-row__desc">{c.description}</p>}
                </div>
                <dl className="canvas-row__counts">
                  <div>
                    <dt>Nodes</dt>
                    <dd className="num">{c.node_count}</dd>
                  </div>
                  <div>
                    <dt>Links</dt>
                    <dd className="num">{c.link_count}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}

      {createError && (
        <p role="alert" className="form-error">
          {createError}
        </p>
      )}
    </section>
  );
}
