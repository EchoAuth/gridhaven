import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { CheckState, CheckStateEvent } from "../api/types";

export type Connection = "connecting" | "live" | "reconnecting";

const DEBOUNCE_MS = 250;

/**
 * Live per-node status for a canvas: fetched on mount and on every (re)connect,
 * refetched (debounced) when a check_state event arrives over SSE.
 * `ownsNode` narrows which events trigger a refetch; omitted means all.
 */
export function useLiveStatus(canvasId: number, ownsNode?: (nodeId: number) => boolean) {
  const [statuses, setStatuses] = useState<Map<number, CheckState>>(() => new Map());
  const [connection, setConnection] = useState<Connection>("connecting");
  const ownsRef = useRef(ownsNode);
  const knownRef = useRef<Map<number, CheckState>>(statuses);

  useEffect(() => {
    ownsRef.current = ownsNode;
  });

  useEffect(() => {
    let closed = false;
    let open = false;
    let timer: number | undefined;
    knownRef.current = new Map();

    const refresh = () => {
      api.canvases
        .status(canvasId)
        .then((rows) => {
          if (closed || !Array.isArray(rows)) return;
          const next = new Map(rows.map((r) => [r.node_id, r.state]));
          knownRef.current = next;
          setStatuses(next);
          if (open) setConnection("live");
        })
        .catch(() => {
          if (!closed) setConnection("reconnecting");
        });
    };

    refresh();

    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/events");
    source.onopen = () => {
      open = true;
      setConnection("live");
      refresh();
    };
    source.onerror = () => {
      open = false;
      setConnection("reconnecting");
    };
    source.addEventListener("check_state", (e) => {
      let ev: CheckStateEvent;
      try {
        ev = JSON.parse((e as MessageEvent<string>).data) as CheckStateEvent;
      } catch {
        return;
      }
      if (!knownRef.current.has(ev.node_id) && ownsRef.current && !ownsRef.current(ev.node_id)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, DEBOUNCE_MS);
    });

    return () => {
      closed = true;
      window.clearTimeout(timer);
      source.close();
    };
  }, [canvasId]);

  return { statuses, connection };
}
