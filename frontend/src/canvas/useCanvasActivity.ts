import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { CanvasSummary, NodeEvent } from "../api/types";

export type Loadable<T> =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: T };

const DEBOUNCE_MS = 500;
export const CHANGES_LIMIT = 20;

const isSummary = (v: unknown): v is CanvasSummary =>
  typeof v === "object" && v !== null && typeof (v as CanvasSummary).nodes === "number";

/**
 * The Map header's summary and the Recent changes feed for one canvas.
 * `refresh` is debounced (500 ms); a failed refetch keeps what is already shown.
 */
export function useCanvasActivity(canvasId: number) {
  const [summary, setSummary] = useState<Loadable<CanvasSummary>>({ status: "loading" });
  const [changes, setChanges] = useState<Loadable<NodeEvent[]>>({ status: "loading" });
  const liveRef = useRef(true);
  const timerRef = useRef<number | undefined>(undefined);

  const loadSummary = useCallback(() => {
    api.canvases
      .summary(canvasId)
      .then((data) => {
        if (!liveRef.current) return;
        if (isSummary(data)) setSummary({ status: "ready", data });
        else setSummary((s) => (s.status === "ready" ? s : { status: "error" }));
      })
      .catch(() => {
        if (liveRef.current) setSummary((s) => (s.status === "ready" ? s : { status: "error" }));
      });
  }, [canvasId]);

  const loadChanges = useCallback(() => {
    api.canvases
      .changes(canvasId, CHANGES_LIMIT)
      .then((data) => {
        if (!liveRef.current) return;
        if (Array.isArray(data)) setChanges({ status: "ready", data });
        else setChanges((s) => (s.status === "ready" ? s : { status: "error" }));
      })
      .catch(() => {
        if (liveRef.current) setChanges((s) => (s.status === "ready" ? s : { status: "error" }));
      });
  }, [canvasId]);

  useEffect(() => {
    liveRef.current = true;
    loadSummary();
    loadChanges();
    return () => {
      liveRef.current = false;
      window.clearTimeout(timerRef.current);
    };
  }, [loadSummary, loadChanges]);

  const refresh = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      loadSummary();
      loadChanges();
    }, DEBOUNCE_MS);
  }, [loadSummary, loadChanges]);

  const retrySummary = useCallback(() => {
    setSummary({ status: "loading" });
    loadSummary();
  }, [loadSummary]);

  const retryChanges = useCallback(() => {
    setChanges({ status: "loading" });
    loadChanges();
  }, [loadChanges]);

  return { summary, changes, refresh, refreshNow: loadSummary, retrySummary, retryChanges };
}
