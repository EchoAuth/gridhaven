import { useCallback, useId, useState } from "react";
import type { NodeEvent, NodeEventKind } from "../api/types";
import { Icon } from "../icons/Icon";
import { formatAgo, useNow } from "./relativeTime";
import type { Loadable } from "./useCanvasActivity";
import "./recentChanges.css";

export const CHANGES_OPEN_KEY = "gridhaven.changes.open";

function readOpen(): boolean {
  try {
    return localStorage.getItem(CHANGES_OPEN_KEY) === "1";
  } catch {
    return false;
  }
}

/** The sentence a feed row reads as. */
export function describeEvent(e: Pick<NodeEvent, "kind" | "node_label" | "detail">): string {
  switch (e.kind) {
    case "created":
      return `New device ${e.node_label}`;
    case "down":
      return `${e.node_label} went down`;
    case "up":
      return `${e.node_label} came back up`;
    case "ip_changed":
      return `${e.node_label} IP changed${e.detail ? ` ${e.detail}` : ""}`;
    case "deleted":
      return `${e.node_label} was removed`;
    default:
      return e.node_label;
  }
}

const TONE: Record<NodeEventKind, "down" | "ok" | "plain"> = {
  created: "plain",
  down: "down",
  up: "ok",
  ip_changed: "plain",
  deleted: "plain",
};

/** One distinct shape per kind, so a row never relies on colour alone. */
function KindIcon({ kind }: { kind: NodeEventKind }) {
  return (
    <Icon className="changes__icon" width={16} height={16}>
      {kind === "created" && <path d="M10 4.5v11M4.5 10h11" />}
      {kind === "down" && <path d="M10 4.5v10M5.5 10.5l4.5 4.5 4.5-4.5" />}
      {kind === "up" && <path d="M10 15.5v-10M5.5 9.5 10 5l4.5 4.5" />}
      {kind === "ip_changed" && <path d="M4.5 7.5h11M12.5 4.5l3 3-3 3M15.5 12.5h-11M7.5 9.5l-3 3 3 3" />}
      {kind === "deleted" && <path d="M5 5l10 10M15 5 5 15" />}
    </Icon>
  );
}

interface Props {
  state: Loadable<NodeEvent[]>;
  onRetry: () => void;
  /** A row with a live device was chosen. */
  onPick: (nodeId: number) => void;
}

function Row({ event, now, onPick }: { event: NodeEvent; now: number; onPick: (id: number) => void }) {
  const body = (
    <>
      <span className={`changes__kind changes__kind--${TONE[event.kind]}`}>
        <KindIcon kind={event.kind} />
      </span>
      <span className="changes__text">{describeEvent(event)}</span>
      <time className="changes__time" dateTime={event.at} title={new Date(event.at).toLocaleString()}>
        {formatAgo(event.at, now)}
      </time>
    </>
  );
  const id = event.node_id;
  return (
    <li className="changes__item">
      {id === null ? (
        <div className="changes__row">{body}</div>
      ) : (
        <button type="button" className="changes__row changes__row--action" onClick={() => onPick(id)}>
          {body}
        </button>
      )}
    </li>
  );
}

export default function RecentChanges({ state, onRetry, onPick }: Props) {
  const [open, setOpen] = useState(readOpen);
  const now = useNow(30_000);
  const bodyId = useId();
  const toggle = useCallback(() => {
    setOpen((v) => {
      const next = !v;
      try {
        localStorage.setItem(CHANGES_OPEN_KEY, next ? "1" : "0");
      } catch {
        /* storage unavailable: the toggle still works for this session */
      }
      return next;
    });
  }, []);

  const count = state.status === "ready" ? state.data.length : null;
  return (
    <section className="changes" data-open={open} aria-label="Recent changes">
      <button
        type="button"
        className="changes__head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={toggle}
      >
        <span>{count === null ? "Recent changes" : `Recent changes (${count})`}</span>
        <Icon className="changes__chevron" width={16} height={16}>
          <path d="M5 8l5 5 5-5" />
        </Icon>
      </button>
      <div id={bodyId} className="changes__body" hidden={!open}>
        {state.status === "loading" && (
          <ul className="changes__list" aria-busy="true" aria-label="Loading changes">
            {[0, 1, 2].map((i) => (
              <li key={i} className="changes__item changes__skeleton" aria-hidden="true">
                <span className="changes__bar changes__bar--icon" />
                <span className="changes__bar changes__bar--text" />
                <span className="changes__bar changes__bar--time" />
              </li>
            ))}
          </ul>
        )}
        {state.status === "error" && (
          <div className="changes__message" role="alert">
            <span>Could not load recent changes.</span>
            <button type="button" className="changes__retry" onClick={onRetry}>
              Retry
            </button>
          </div>
        )}
        {state.status === "ready" && state.data.length === 0 && (
          <p className="changes__message">
            No changes yet. New devices, outages and IP changes appear here.
          </p>
        )}
        {state.status === "ready" && state.data.length > 0 && (
          <ul className="changes__list">
            {state.data.map((e) => (
              <Row key={e.id} event={e} now={now} onPick={onPick} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
