import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { PortRow } from "../api/types";
import { formatAgo } from "../canvas/relativeTime";
import TracePath from "../cables/TracePath";
import { speedText } from "../models/FrontPanel";
import "./ports.css";

type Filter = "all" | "up" | "down" | "unidentified";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "up", label: "Up" },
  { id: "down", label: "Down" },
  { id: "unidentified", label: "Unidentified" },
];

const STATE_LABEL: Record<PortRow["state"], string> = {
  up: "Up",
  down: "Down",
  disabled: "Disabled",
  unknown: "Unknown",
};

const matches = (r: PortRow, f: Filter): boolean =>
  f === "all" ? true : f === "unidentified" ? r.panel_state === "unidentified" : r.state === f;

/** "10", "20+30" or "10, 20+30": untagged first, then the tagged set. */
export const vlanText = (r: Pick<PortRow, "vlan_id" | "tagged_vlans">): string => {
  const parts: string[] = [];
  if (r.vlan_id != null) parts.push(String(r.vlan_id));
  if (r.tagged_vlans.length) parts.push(r.tagged_vlans.join("+"));
  return parts.join(", ");
};

const DASH = "—";

interface PortTableProps {
  rows: PortRow[];
  selectedKey?: string;
  onSelect: (key: string) => void;
  onEdit: (row: PortRow) => void;
  readOnly: boolean;
  /** Enables the Trace button on rows with a cable source. */
  nodeId?: number;
}

export default function PortTable({ rows, selectedKey, onSelect, onEdit, readOnly, nodeId }: PortTableProps) {
  const [picked, setFilter] = useState<Filter>("all");
  const [tracing, setTracing] = useState<string | null>(null);
  const selectedRef = useRef<HTMLTableRowElement | null>(null);
  // A panel click on a row the chosen filter hides widens the view instead of losing the target.
  const hidden =
    !!selectedKey &&
    rows.some((r) => r.key === selectedKey) &&
    !rows.some((r) => r.key === selectedKey && matches(r, picked));
  const filter: Filter = hidden ? "all" : picked;
  const visible = useMemo(() => rows.filter((r) => matches(r, filter)), [rows, filter]);
  const noData = rows.every((r) => r.sources.length === 0);

  useEffect(() => {
    const el = selectedRef.current;
    if (!selectedKey || !el) return;
    el.scrollIntoView?.({ block: "nearest" });
    el.focus({ preventScroll: true });
  }, [selectedKey, filter]);

  return (
    <div className="ports">
      <div className="ports__chips" role="group" aria-label="Filter ports">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className="ports__chip"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {noData && !readOnly && (
        <p className="ports__hint">No port data yet. Edit a port to record cabling manually.</p>
      )}
      <div className="ports__scroll" tabIndex={0} role="group" aria-label="Port table, scrolls sideways">
        <table className="ports__table">
          <thead>
            <tr>
              <th scope="col">Port</th>
              <th scope="col">State</th>
              <th scope="col">Speed</th>
              <th scope="col">PoE W</th>
              <th scope="col">VLAN</th>
              <th scope="col">Connected to</th>
              <th scope="col">Sources</th>
              {!readOnly && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const selected = r.key === selectedKey;
              const canTrace = nodeId !== undefined && r.sources.some((s) => s.source === "cable");
              const traceOpen = canTrace && selected && tracing === r.key;
              return (
                <Fragment key={r.key}>
                <tr
                  ref={selected ? selectedRef : undefined}
                  tabIndex={-1}
                  aria-selected={selected}
                  className={`ports__row${selected ? " ports__row--selected" : ""}`}
                  onClick={() => onSelect(r.key)}
                >
                  <th scope="row" className="ports__port">
                    <span className="num">{r.label}</span>
                    <span className="ports__group">{r.group}</span>
                  </th>
                  <td>
                    <span className={`ports__state ports__state--${r.state}`}>
                      <span className="ports__dot" aria-hidden="true" />
                      {STATE_LABEL[r.state]}
                    </span>
                  </td>
                  <td className="ports__num num">{speedText(r.speed_mbps) || DASH}</td>
                  <td className="ports__num num">{r.poe_watts != null ? r.poe_watts : DASH}</td>
                  <td className="ports__num num">{vlanText(r) || DASH}</td>
                  <td>
                    {r.connected ? (
                      <span className="ports__peer">
                        {r.connected.label}
                        {r.connected.port_key && <span className="ports__peer-port num">{r.connected.port_key}</span>}
                      </span>
                    ) : (
                      DASH
                    )}
                    {canTrace && (
                      <button
                        type="button"
                        className="btn btn--secondary ports__trace"
                        aria-label={`Trace port ${r.label} (${r.group})`}
                        aria-expanded={traceOpen}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(r.key);
                          setTracing(traceOpen ? null : r.key);
                        }}
                      >
                        Trace
                      </button>
                    )}
                  </td>
                  <td>
                    {r.sources.length === 0 ? (
                      DASH
                    ) : (
                      <span className="ports__sources">
                        {r.sources.map((s) => (
                          <span
                            key={s.source}
                            className={`ports__src ports__src--${s.source}`}
                            title={formatAgo(s.observed_at)}
                          >
                            {s.source}
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  {!readOnly && (
                    <td>
                      <button
                        type="button"
                        className="btn btn--secondary ports__edit"
                        aria-label={`Edit port ${r.label} (${r.group})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(r);
                        }}
                      >
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
                {traceOpen && nodeId !== undefined && (
                  <tr className="ports__trace-row">
                    <td colSpan={readOnly ? 7 : 8}>
                      <TracePath nodeId={nodeId} portKey={r.key} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && <p className="ports__none">No ports match this filter.</p>}
      </div>
    </div>
  );
}
