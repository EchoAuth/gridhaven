import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { Bond } from "../api/types";

export type BondsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: Bond[] };

interface Result {
  canvasId: number;
  state: BondsState;
}

/**
 * Fetches every bond on a canvas. Refetches when `canvasId` changes or on `retry`/`reload`;
 * a response for an earlier request is ignored. `reload` keeps the current list on screen.
 */
export function useBonds(canvasId: number): { state: BondsState; retry: () => void; reload: () => void } {
  const [tries, setTries] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let live = true;
    api
      .listBonds(canvasId)
      .then((data) => {
        if (live) setResult({ canvasId, state: { status: "ready", data: Array.isArray(data) ? data : [] } });
      })
      .catch((e: unknown) => {
        if (live)
          setResult({
            canvasId,
            state: { status: "error", message: e instanceof Error ? e.message : "Request failed" },
          });
      });
    return () => {
      live = false;
    };
  }, [canvasId, tries]);

  const retry = useCallback(() => {
    setResult(null);
    setTries((t) => t + 1);
  }, []);
  const reload = useCallback(() => setTries((t) => t + 1), []);

  const state: BondsState = result && result.canvasId === canvasId ? result.state : { status: "loading" };
  return { state, retry, reload };
}
