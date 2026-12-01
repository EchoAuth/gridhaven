import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "../api/client";
import type { NodeCreate, UnresolvedNeighbour } from "../api/types";
import { Icon } from "../icons/Icon";
import SourceChip from "../ports/SourceChip";
import { formatAgo, useNow } from "./relativeTime";
import type { Loadable } from "./useCanvasActivity";
import "./unresolved.css";

export const UNRESOLVED_OPEN_KEY = "gridhaven.unresolved.open";

function readOpen(): boolean {
  try {
    return localStorage.getItem(UNRESOLVED_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** What the create-device form starts with for one unresolved neighbour. */
export function prefillFor(n: UnresolvedNeighbour): Partial<NodeCreate> {
  const mac = n.macs[0] ?? "";
  return {
    label: n.name || n.ip || mac || n.chassis_id,
    hostname: n.name,
    ip: n.ip,
    mac,
  };
}

/** The unresolved list for one canvas; a failed refetch keeps what is already shown. */
export function useUnresolved(canvasId: number, enabled = true) {
  const [state, setState] = useState<Loadable<UnresolvedNeighbour[]>>({ status: "loading" });
  const live = useRef(true);
  const load = useCallback(() => {
    api
      .unresolvedNeighbours(canvasId)
      .then((data) => {
        if (!live.current) return;
        if (Array.isArray(data)) setState({ status: "ready", data });
        else setState((s) => (s.status === "ready" ? s : { status: "error" }));
      })
      .catch(() => {
        if (live.current) setState((s) => (s.status === "ready" ? s : { status: "error" }));
      });
  }, [canvasId]);
  useEffect(() => {
    live.current = true;
    if (enabled) load();
    return () => {
      live.current = false;
    };
  }, [load, enabled]);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    load();
  }, [load]);
  return { state, reload: load, retry };
}

interface Props {
  canvasId: number;
  /** Opens that device's drawer. */
  onPick: (nodeId: number) => void;
  /** Opens the create-device form with these values. */
  onAdd: (prefill: Partial<NodeCreate>) => void;
  /** Bump after anything that may change the list (an SNMP poll, an ingest): refetches it. */
  refreshToken?: number;
  /** Bump after a device was created: re-resolves every row, then refetches. */
  createdToken?: number;
  /** Fired when re-resolving linked something, so the canvas can refetch its links. */
  onResolved?: () => void;
}

function Row({ n, now, onPick, onAdd }: { n: UnresolvedNeighbour; now: number; onPick: Props["onPick"]; onAdd: Props["onAdd"] }) {
  const fields: [string, string][] = [
    ["Name", n.name],
    ["IP", n.ip],
    ["MAC", n.macs[0] ?? ""],
    ["Chassis", n.chassis_id],
  ];
  const shown = fields.filter(([, v]) => v);
  return (
    <li className="unresolved__item">
      <div className="unresolved__top">
        <button
          type="button"
          className="unresolved__device"
          onClick={() => onPick(n.node_id)}
          aria-label={`Open ${n.node_label}, port ${n.port_key}`}
        >
          <span className="unresolved__name">{n.node_label}</span>
          <span className="unresolved__port">{n.port_key}</span>
        </button>
        <SourceChip source={n.source} observedAt={n.observed_at} />
        <time className="unresolved__time" dateTime={n.observed_at} title={new Date(n.observed_at).toLocaleString()}>
          {formatAgo(n.observed_at, now)}
        </time>
      </div>
      <dl className="unresolved__remote">
        {shown.map(([k, v]) => (
          <div key={k} className="unresolved__field">
            <dt className="sr-only">{k}</dt>
            <dd className={k === "Name" ? undefined : "unresolved__mono"}>{v}</dd>
          </div>
        ))}
      </dl>
      <button
        type="button"
        className="btn btn--secondary unresolved__add"
        onClick={() => onAdd(prefillFor(n))}
        aria-label={`Add as device: ${n.name || n.ip || n.macs[0] || n.chassis_id}`}
      >
        Add as device
      </button>
    </li>
  );
}

export default function UnresolvedNeighbours({
  canvasId,
  onPick,
  onAdd,
  refreshToken = 0,
  createdToken = 0,
  onResolved,
}: Props) {
  const { state, reload, retry } = useUnresolved(canvasId);
  const [open, setOpen] = useState(readOpen);
  const now = useNow(30_000);
  const bodyId = useId();
  const seenRefresh = useRef(refreshToken);
  const seenCreated = useRef(createdToken);

  useEffect(() => {
    if (seenRefresh.current !== refreshToken) {
      seenRefresh.current = refreshToken;
      reload();
    }
  }, [refreshToken, reload]);

  useEffect(() => {
    if (seenCreated.current === createdToken) return;
    seenCreated.current = createdToken;
    let live = true;
    api
      .resolveNeighbours(canvasId)
      .then((r) => {
        if (live && r && r.resolved > 0) onResolved?.();
      })
      .catch(() => {})
      .finally(() => {
        if (live) reload();
      });
    return () => {
      live = false;
    };
  }, [createdToken, canvasId, reload, onResolved]);

  const toggle = useCallback(() => {
    setOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem(UNRESOLVED_OPEN_KEY, next ? "1" : "0");
      } catch {
        /* storage unavailable: the toggle still works for this session */
      }
      return next;
    });
  }, []);

  const count = state.status === "ready" ? state.data.length : null;
  return (
    <section className="unresolved" data-open={open} aria-label="Unresolved neighbours">
      <button type="button" className="unresolved__head" aria-expanded={open} aria-controls={bodyId} onClick={toggle}>
        <span>{count === null ? "Unresolved neighbours" : `Unresolved neighbours (${count})`}</span>
        <Icon className="unresolved__chevron" width={16} height={16}>
          <path d="M5 8l5 5 5-5" />
        </Icon>
      </button>
      <div id={bodyId} className="unresolved__body" hidden={!open}>
        {state.status === "loading" && (
          <ul className="unresolved__list" aria-busy="true" aria-label="Loading neighbours">
            {[0, 1].map((i) => (
              <li key={i} className="unresolved__item unresolved__skeleton" aria-hidden="true">
                <span className="unresolved__bar unresolved__bar--wide" />
                <span className="unresolved__bar" />
              </li>
            ))}
          </ul>
        )}
        {state.status === "error" && (
          <div className="unresolved__message" role="alert">
            <span>Could not load unresolved neighbours.</span>
            <button type="button" className="unresolved__retry" onClick={retry}>
              Retry
            </button>
          </div>
        )}
        {state.status === "ready" && state.data.length === 0 && (
          <p className="unresolved__message">Every observed neighbour matches a device.</p>
        )}
        {state.status === "ready" && state.data.length > 0 && (
          <ul className="unresolved__list">
            {state.data.map((n) => (
              <Row key={`${n.node_id}-${n.port_key}-${n.source}`} n={n} now={now} onPick={onPick} onAdd={onAdd} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
