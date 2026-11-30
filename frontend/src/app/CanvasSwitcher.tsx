import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../api/client";
import { useBasePath } from "../auth/readOnly";
import type { Canvas } from "../api/types";

type State =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; canvases: Canvas[] };

/** Canvas name plus a native select that jumps between canvases (select hidden under 640 px). */
export function CanvasSwitcher({
  currentId,
  name,
}: {
  currentId: number;
  name: string;
}) {
  const navigate = useNavigate();
  const base = useBasePath();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((canvases) => {
        if (!live) return;
        setState(
          Array.isArray(canvases)
            ? { status: "ready", canvases }
            : { status: "error" },
        );
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, []);

  const hasSelect = state.status !== "error";
  const canvases = state.status === "ready" ? state.canvases : [];
  const known = canvases.some((c) => c.id === currentId);

  return (
    <div className="canvas-switcher" data-select={hasSelect ? "" : undefined}>
      <span className="canvas-bar__name" title={name}>
        {name}
      </span>
      {hasSelect && (
        <div className="canvas-switcher__field">
          <label htmlFor="canvas-switcher" className="sr-only">
            Canvas
          </label>
          <select
            id="canvas-switcher"
            className="canvas-switcher__select"
            value={state.status === "ready" ? currentId : "loading"}
            disabled={state.status === "loading" || canvases.length <= 1}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (next !== currentId) navigate(`${base}/canvas/${next}`);
            }}
          >
            {state.status === "loading" ? (
              <option value="loading">Loading…</option>
            ) : (
              <>
                {!known && <option value={currentId}>{name}</option>}
                {canvases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>
      )}
    </div>
  );
}
