import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { api } from "../api/client";
import type { Node } from "../api/types";
import { useCanvases, useLoad } from "../domains/common";

/**
 * Shared page state for the Monitoring tables: the chosen canvas (`?canvas=`, else the
 * first), its devices for the form selects, and helpers for boolean URL flags.
 */
export function useOps() {
  const [params, setParams] = useSearchParams();
  const { state: canvases, list, retry: retryCanvases } = useCanvases();
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const detail = useLoad(
    canvasId !== null ? () => Promise.resolve(api.canvases.get(canvasId)) : null,
    `ops-cv${canvasId}`,
  );
  const nodes: Node[] =
    detail.state.status === "ready" && Array.isArray(detail.state.data?.nodes)
      ? detail.state.data.nodes
      : [];

  const patch = useCallback(
    (fn: (out: URLSearchParams) => void) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          fn(out);
          return out;
        },
        { replace: true },
      ),
    [setParams],
  );

  const flag = (name: string) => params.get(name) === "1";
  const setFlag = (name: string, on: boolean) =>
    patch((out) => {
      if (on) out.set(name, "1");
      else out.delete(name);
    });
  const setCanvas = (id: string) =>
    patch((out) => {
      out.set("canvas", id);
      out.delete("node");
    });

  return { params, canvases, list, retryCanvases, canvasId, nodes, flag, setFlag, setCanvas, patch };
}
