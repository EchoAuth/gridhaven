import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "../api/client";
import type { SnmpConfig } from "../api/types";

export type SnmpState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; config: SnmpConfig };

interface Result {
  nodeId: number;
  tries: number;
  state: SnmpState;
}

const isConfig = (v: unknown): v is SnmpConfig =>
  typeof v === "object" && v !== null && "version" in v && "interval_s" in v;

/**
 * The SNMP settings of one device. A 404 is the normal "not configured" case, not an error.
 * `reload` keeps the current settings on screen while it refetches.
 */
export function useSnmp(
  nodeId: number,
  enabled: boolean,
): { state: SnmpState; retry: () => void; reload: () => void } {
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .getSnmp(nodeId)
      .then((config) => {
        if (live)
          setResult({
            nodeId,
            tries,
            state: isConfig(config) ? { status: "ready", config } : { status: "missing" },
          });
      })
      .catch((e: unknown) => {
        if (!live) return;
        const state: SnmpState =
          e instanceof ApiError && e.status === 404
            ? { status: "missing" }
            : { status: "error", message: e instanceof Error ? e.message : "Request failed" };
        setResult({ nodeId, tries, state });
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

  const state: SnmpState = result && result.nodeId === nodeId ? result.state : { status: "loading" };
  return { state, retry, reload };
}
