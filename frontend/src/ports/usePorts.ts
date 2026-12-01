import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { NodePorts } from "../api/types";

export type PortsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: NodePorts };

interface Result {
  nodeId: number;
  tries: number;
  state: PortsState;
}

/**
 * Fetches the merged per-port view of one device. Refetches when `nodeId` changes
 * or on `retry`/`reload`; a response for an earlier request is ignored.
 * `reload` keeps the current rows on screen while it refetches.
 */
export function usePorts(
  nodeId: number,
  enabled: boolean,
): { state: PortsState; retry: () => void; reload: () => void } {
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .listPorts(nodeId)
      .then((data) => {
        if (live) setResult({ nodeId, tries, state: { status: "ready", data } });
      })
      .catch((e: unknown) => {
        if (live)
          setResult({
            nodeId,
            tries,
            state: { status: "error", message: e instanceof Error ? e.message : "Request failed" },
          });
      });
    return () => {
      live = false;
    };
  }, [nodeId, enabled, tries]);

  const retry = useCallback(() => {
    setResult(null);
    setTries((t) => t + 1);
  }, []);
  const reload = useCallback(() => setTries((t) => t + 1), []);

  // Show the last result for this node while a reload is in flight.
  const state: PortsState =
    result && result.nodeId === nodeId ? result.state : { status: "loading" };
  return { state, retry, reload };
}
