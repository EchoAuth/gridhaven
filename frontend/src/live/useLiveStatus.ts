import { useCallback, useEffect, useRef, useState } from "react";
import { api, eventsUrl } from "../api/client";
import type { CheckState, CheckStateEvent } from "../api/types";

export type Connection = "connecting" | "live" | "reconnecting";

const DEBOUNCE_MS = 250;

/**
 * Live per-node status for a canvas: fetched on mount and on every (re)connect,
 * refetched (debounced) when a check_state event arrives over SSE.
 * `ownsNode` narrows which events trigger a refetch; omitted means all.
 */
export function useLiveStatus(
  canvasId: number,
  ownsNode?: (nodeId: number) => boolean,
  onCheckState?: (ev: CheckStateEvent) => void,
  onActivity?: () => void,
) {
  const [statuses, setStatuses] = useState<Map<number, CheckState>>(() => new Map());
  const [lastSeen, setLastSeen] = useState<Map<number, string | null>>(() => new Map());
  const [connection, setConnection] = useState<Connection>("connecting");
  const ownsRef = useRef(ownsNode);
  const onEventRef = useRef(onCheckState);
  const onActivityRef = useRef(onActivity);
  const refreshRef = useRef<() => void>(() => {});
  const knownRef = useRef<Map<number, CheckState>>(statuses);

  useEffect(() => {
    ownsRef.current = ownsNode;
    onEventRef.current = onCheckState;
    onActivityRef.current = onActivity;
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
          setLastSeen(new Map(rows.map((r) => [r.node_id, r.last_seen ?? null])));
          if (open) setConnection("live");
        })
        .catch(() => {
          if (!closed) setConnection("reconnecting");
        });
    };

    refreshRef.current = refresh;
    refresh();

    if (typeof EventSource === "undefined") return;
    const source = new EventSource(eventsUrl());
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
      onEventRef.current?.(ev);
      if (ev.state === "up") {
        setLastSeen((prev) => {
          const cur = prev.get(ev.node_id);
          if (cur && Date.parse(cur) >= Date.parse(ev.at)) return prev;
          return new Map(prev).set(ev.node_id, ev.at);
        });
      }
      if (!knownRef.current.has(ev.node_id) && ownsRef.current && !ownsRef.current(ev.node_id)) return;
      onActivityRef.current?.();
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, DEBOUNCE_MS);
    });
    source.addEventListener("node_event", (e) => {
      try {
        const ev = JSON.parse((e as MessageEvent<string>).data) as { canvas_id?: number };
        if (ev.canvas_id === canvasId) onActivityRef.current?.();
      } catch {
        /* a malformed frame is ignored */
      }
    });

    return () => {
      closed = true;
      window.clearTimeout(timer);
      source.close();
    };
  }, [canvasId]);

  const refreshStatus = useCallback(() => refreshRef.current(), []);

  return { statuses, lastSeen, connection, refreshStatus };
}
