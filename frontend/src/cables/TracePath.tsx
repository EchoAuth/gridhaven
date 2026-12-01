import "./cables.css";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { CableTrace } from "../api/types";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; trace: CableTrace };

/** Follows a port through patch panels; hops render as a chip chain. */
export default function TracePath({ nodeId, portKey }: { nodeId: number; portKey: string }) {
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<{ id: string; state: State } | null>(null);
  const id = `${nodeId}|${portKey}|${tries}`;

  useEffect(() => {
    const [group, num] = splitKey(portKey);
    let live = true;
    api
      .traceCable(nodeId, group, num)
      .then((trace) => {
        if (live) setResult({ id, state: { status: "ready", trace } });
      })
      .catch((e: unknown) => {
        if (live)
          setResult({
            id,
            state: { status: "error", message: e instanceof Error ? e.message : "Request failed" },
          });
      });
    return () => {
      live = false;
    };
  }, [nodeId, portKey, id]);

  const retry = useCallback(() => setTries((t) => t + 1), []);
  const state: State = result && result.id === id ? result.state : { status: "loading" };

  if (state.status === "loading")
    return (
      <p className="trace trace--note" role="status">
        Tracing...
      </p>
    );
  if (state.status === "error")
    return (
      <p className="trace trace--note" role="alert">
        <span>Trace unavailable</span>
        <button type="button" className="btn btn--secondary" onClick={retry}>
          Retry
        </button>
      </p>
    );
  const { hops, complete } = state.trace;
  return (
    <ol className="trace" aria-label="Cable path">
      {hops.map((h, i) => (
        <li key={`${h.node_id}:${h.port_key}:${h.side}:${i}`} className="trace__hop">
          {i > 0 && (
            <span className="trace__arrow" aria-hidden="true">
              {"->"}
            </span>
          )}
          <span className="trace__chip">
            <span className="trace__node">{h.node_label}</span>
            <span className="trace__port num">{h.port_key}</span>
            <span className="trace__side">({h.side})</span>
          </span>
        </li>
      ))}
      {!complete && (
        <li className="trace__hop">
          {hops.length > 0 && (
            <span className="trace__arrow" aria-hidden="true">
              {"->"}
            </span>
          )}
          <span className="trace__chip trace__chip--open">unterminated</span>
        </li>
      )}
    </ol>
  );
}

export function splitKey(key: string): [string, number] {
  const i = key.lastIndexOf(":");
  return [key.slice(0, i), Number(key.slice(i + 1))];
}
