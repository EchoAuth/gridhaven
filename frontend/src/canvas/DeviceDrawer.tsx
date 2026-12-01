import { useId, useMemo, useState, type FormEvent } from "react";
import { Link as RouterLink, useInRouterContext } from "react-router";
import { ApiError, api } from "../api/client";
import type { CheckState, Link, LinkKind, Node, PortRow } from "../api/types";
import ChecksSection from "../checks/ChecksSection";
import NodeDocsButton from "../docs/NodeDocsButton";
import { nodeIcons } from "../icons/nodes";
import FrontPanel, { type PortState as PanelPortState } from "../models/FrontPanel";
import { useModel } from "../models/useModel";
import PortEditForm from "../ports/PortEditForm";
import PortTable from "../ports/PortTable";
import { usePorts } from "../ports/usePorts";
import { KIND_LABELS, LINK_KINDS } from "./LinkForm";
import { formatSpeed } from "./LinkEdge";
import { mgmtUrl } from "./mgmtUrl";
import { formatAgo, useNow } from "./relativeTime";
import { TYPE_LABELS } from "./NodeForm";
import "./drawer.css";

const STATE_WORD: Record<CheckState, string> = { up: "Up", down: "Down", unknown: "Unknown" };

export function StateDot({ state }: { state: CheckState }) {
  return <span className={`drawer-dot drawer-dot--${state}`} aria-hidden="true" />;
}

interface DeviceDrawerProps {
  node: Node;
  canvasId: number;
  /** Every device on the canvas, for peer names and the Add cable picker. */
  nodes: Node[];
  /** Every link on the canvas; the drawer keeps those touching `node`. */
  links: Link[];
  statuses: Map<number, CheckState>;
  lastSeen: Map<number, string | null>;
  readOnly: boolean;
  checksTick?: number;
  onChecksChanged?: () => void;
  onEdit: () => void;
  onSelectPeer: (id: number) => void;
  onLinkCreated: (link: Link) => void;
}

const seenBy = (n: Node): string => {
  const meta = n.meta ?? {};
  const d = meta.discovery;
  const src = d && typeof d === "object" ? (d as Record<string, unknown>).source : undefined;
  if (typeof src === "string" && src) return src;
  if (meta.proxmox) return "proxmox";
  if (meta.source === "import" || meta.imported) return "import";
  return "manual";
};

const metaText = (n: Node, k: string): string => {
  const v = n.meta?.[k];
  return typeof v === "string" ? v.trim() : "";
};

const formatDate = (iso: string): string => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

export default function DeviceDrawer({
  node,
  canvasId,
  nodes,
  links,
  statuses,
  lastSeen,
  readOnly,
  checksTick,
  onChecksChanged,
  onEdit,
  onSelectPeer,
  onLinkCreated,
}: DeviceDrawerProps) {
  const now = useNow();
  const Glyph = nodeIcons[node.type] ?? nodeIcons.server;
  const state = statuses.get(node.id);
  const catalog = useModel(node.model_slug);
  const catalogModel = catalog.state?.status === "ready" ? catalog.state.model : null;
  const model = catalogModel ? `${catalogModel.vendor} ${catalogModel.name}` : metaText(node, "model");
  const manage = mgmtUrl(node);
  const seen = lastSeen.get(node.id) ?? null;
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const [cabling, setCabling] = useState(false);
  const [pick, setPick] = useState<{ nodeId: number; key?: string; editing?: string }>({ nodeId: node.id });
  const ports = usePorts(node.id, !!node.model_slug);
  const portRows = ports.state.status === "ready" ? ports.state.data.ports : null;
  const selectedKey = pick.nodeId === node.id ? pick.key : undefined;
  const editingRow =
    !readOnly && pick.nodeId === node.id && pick.editing
      ? (portRows?.find((r) => r.key === pick.editing) ?? null)
      : null;
  const stateByKey = useMemo(
    () =>
      portRows
        ? (Object.fromEntries(portRows.map((r) => [r.key, r.panel_state])) as Record<string, PanelPortState>)
        : undefined,
    [portRows],
  );
  const selectPort = (key: string) => setPick({ nodeId: node.id, key });

  const mine = links.filter((l) => l.source_id === node.id || l.target_id === node.id);
  const connected = new Set(mine.map((l) => (l.source_id === node.id ? l.target_id : l.source_id)));

  const details: [string, string, boolean?][] = [
    ["Kind", TYPE_LABELS[node.type] ?? node.type],
    ["Mgmt IP", node.ip, true],
    ["Hostname", node.hostname],
    ["OS", metaText(node, "os")],
    ["Serial", metaText(node, "serial"), true],
    ["MAC", node.mac, true],
    ["Seen by", seenBy(node)],
    ["First seen", formatDate(node.created_at)],
    ["Last seen", seen ? formatAgo(seen, now) : ""],
  ];

  return (
    <div className="drawer">
      <header className="drawer__head">
        <span className={`drawer__icon drawer__icon--${node.type}`}>
          <Glyph width={24} height={24} />
        </span>
        <div className="drawer__id">
          <h3 className="drawer__name">
            {node.label}
            {model && <span className="drawer__model">{model}</span>}
          </h3>
          {node.ip && <p className="drawer__ip">{node.ip}</p>}
          <p className="drawer__status">
            <StateDot state={state ?? "unknown"} />
            <span className="drawer__word">{STATE_WORD[state ?? "unknown"]}</span>
            <span className="drawer__seen num">
              {state === undefined ? "not checked yet" : seen ? `seen ${formatAgo(seen, now)}` : "never seen"}
            </span>
          </p>
        </div>
      </header>

      {node.model_slug && (
        <section className="drawer__section" aria-labelledby={`panel-${node.id}`}>
          <h4 className="drawer__h" id={`panel-${node.id}`}>
            Front panel
            {catalogModel && <span className="drawer__panel-model">{model}</span>}
          </h4>
          {catalog.state?.status === "ready" && (
            <FrontPanel
              model={catalog.state.model}
              compact
              stateByKey={stateByKey}
              selectedKey={selectedKey}
              onPortClick={(_label, key) => selectPort(key)}
            />
          )}
          {catalog.state?.status === "loading" && (
            <div className="drawer__panel-skeleton" role="status" aria-label="Loading front panel" />
          )}
          {catalog.state?.status === "error" && (
            <p className="drawer__panel-error" role="alert">
              <span>Model unavailable</span>
              <button type="button" className="btn btn--secondary" onClick={catalog.retry}>
                Retry
              </button>
            </p>
          )}
        </section>
      )}

      {node.model_slug && (
        <section className="drawer__section" aria-labelledby={`ports-${node.id}`}>
          <h4 className="drawer__h" id={`ports-${node.id}`}>
            Ports
            {portRows && <span className="num drawer__count">{portRows.length}</span>}
          </h4>
          {ports.state.status === "loading" && (
            <div className="ports__skeleton" role="status" aria-label="Loading ports">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="ports__skeleton-row" />
              ))}
            </div>
          )}
          {ports.state.status === "error" && (
            <p className="ports__error" role="alert">
              <span>Ports unavailable</span>
              <button type="button" className="btn btn--secondary" onClick={ports.retry}>
                Retry
              </button>
            </p>
          )}
          {portRows && portRows.length === 0 && (
            <p className="drawer__empty">
              No ports in this model <ModelLink slug={node.model_slug} />
            </p>
          )}
          {portRows && portRows.length > 0 && editingRow && (
            <PortEditForm
              key={editingRow.key}
              nodeId={node.id}
              row={editingRow}
              nodes={nodes}
              onSaved={() => {
                setPick({ nodeId: node.id, key: editingRow.key });
                ports.reload();
              }}
              onCancel={() => setPick({ nodeId: node.id, key: editingRow.key })}
            />
          )}
          {portRows && portRows.length > 0 && !editingRow && (
            <PortTable
              rows={portRows}
              selectedKey={selectedKey}
              onSelect={selectPort}
              onEdit={(r: PortRow) => setPick({ nodeId: node.id, key: r.key, editing: r.key })}
              readOnly={readOnly}
            />
          )}
        </section>
      )}

      <div className="drawer__actions">
        {!readOnly && (
          <button type="button" className="btn btn--primary" onClick={onEdit}>
            Edit
          </button>
        )}
        <NodeDocsButton key={`docs-${node.id}`} nodeId={node.id} nodeName={node.label} />
        {!readOnly && (
          <button
            type="button"
            className="btn btn--secondary"
            aria-expanded={cabling}
            onClick={() => setCabling((v) => !v)}
          >
            Add cable
          </button>
        )}
        {manage && (
          <a className="btn btn--secondary" href={manage} target="_blank" rel="noopener noreferrer">
            Manage
          </a>
        )}
      </div>

      {!readOnly && cabling && (
        <AddCable
          key={node.id}
          node={node}
          canvasId={canvasId}
          nodes={nodes}
          connected={connected}
          onCreated={(l) => {
            onLinkCreated(l);
            setCabling(false);
          }}
          onCancel={() => setCabling(false)}
        />
      )}

      <section className="drawer__section" aria-label="Details">
        <dl className="drawer__grid">
          {details
            .filter(([, v]) => v !== "")
            .map(([k, v, mono]) => (
              <div key={k} className="drawer__cell">
                <dt>{k}</dt>
                <dd className={mono ? "drawer__mono" : k === "Last seen" ? "num" : undefined}>{v}</dd>
              </div>
            ))}
        </dl>
      </section>

      <section className="drawer__section" aria-labelledby={`conn-${node.id}`}>
        <h4 className="drawer__h" id={`conn-${node.id}`}>
          Connections <span className="num drawer__count">{mine.length}</span>
        </h4>
        {mine.length === 0 ? (
          <p className="drawer__empty">No connections yet. Drag from a handle or use Add cable.</p>
        ) : (
          <ul className="drawer__conns">
            {mine.map((l) => {
              const peerId = l.source_id === node.id ? l.target_id : l.source_id;
              const peer = byId.get(peerId);
              if (!peer) return null;
              const PeerGlyph = nodeIcons[peer.type] ?? nodeIcons.server;
              const ps = statuses.get(peerId) ?? "unknown";
              const extra = [
                l.label,
                l.vlan_id != null ? `VLAN ${l.vlan_id}` : "",
                l.speed_mbps ? formatSpeed(l.speed_mbps) : "",
              ].filter(Boolean);
              return (
                <li key={l.id}>
                  <button type="button" className="drawer__conn" onClick={() => onSelectPeer(peerId)}>
                    <span className="drawer__conn-icon">
                      <PeerGlyph width={16} height={16} />
                    </span>
                    <span className="drawer__conn-main">
                      <span className="drawer__conn-name">{peer.label}</span>
                      <span className="drawer__conn-meta num">
                        {[KIND_LABELS[l.kind], ...extra].join(" · ")}
                      </span>
                    </span>
                    <span className="drawer__conn-state">
                      <StateDot state={ps} />
                      <span className="sr-only">{STATE_WORD[ps]}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ChecksSection
        key={`checks-${node.id}`}
        nodeId={node.id}
        defaultTarget={node.ip || node.hostname || ""}
        refreshToken={checksTick}
        onChanged={onChecksChanged}
      />
    </div>
  );
}

function ModelLink({ slug }: { slug: string }) {
  const inRouter = useInRouterContext();
  const to = `/models/${encodeURIComponent(slug)}`;
  return inRouter ? <RouterLink to={to}>Open the model</RouterLink> : <a href={to}>Open the model</a>;
}

function AddCable({
  node,
  canvasId,
  nodes,
  connected,
  onCreated,
  onCancel,
}: {
  node: Node;
  canvasId: number;
  nodes: Node[];
  connected: Set<number>;
  onCreated: (l: Link) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [kind, setKind] = useState<LinkKind>("ethernet");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes
      .filter((n) => n.id !== node.id)
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.ip.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [nodes, node.id, query]);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    if (!target) {
      setError("Pick a device to connect to");
      return;
    }
    const id = Number(target);
    if (connected.has(id)) {
      setError("Already connected");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const link = await api.links.create(canvasId, { source_id: node.id, target_id: id, kind });
      onCreated(link);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? "Already connected" : e instanceof Error ? e.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="drawer__cable" onSubmit={(e) => void submit(e)} noValidate>
      <label className="field__label" htmlFor={`${uid}-q`}>
        Find device
      </label>
      <input
        id={`${uid}-q`}
        className="input"
        value={query}
        placeholder="Name or IP"
        onChange={(e) => setQuery(e.target.value)}
      />
      <label className="field__label" htmlFor={`${uid}-t`}>
        Connect to
      </label>
      <select
        id={`${uid}-t`}
        className="select"
        value={target}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${uid}-err` : undefined}
        onChange={(e) => {
          setTarget(e.target.value);
          setError(null);
        }}
      >
        <option value="">{options.length ? "Choose a device" : "No matching devices"}</option>
        {options.map((n) => (
          <option key={n.id} value={n.id}>
            {n.ip ? `${n.label} (${n.ip})` : n.label}
          </option>
        ))}
      </select>
      <label className="field__label" htmlFor={`${uid}-k`}>
        Cable kind
      </label>
      <select id={`${uid}-k`} className="select" value={kind} onChange={(e) => setKind(e.target.value as LinkKind)}>
        {LINK_KINDS.map((k) => (
          <option key={k} value={k}>
            {KIND_LABELS[k]}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${uid}-err`} role="alert" className="field__error">
          {error}
        </p>
      )}
      <div className="drawer__cable-actions">
        <button type="submit" className="btn btn--secondary" disabled={busy}>
          {busy ? "Creating..." : "Create"}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
