import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { api } from "../api/client";
import type { DnsRecord, Domain } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import {
  Banner,
  CanvasSelect,
  Confirm,
  ErrorNotice,
  Scroll,
  Skeleton,
  messageOf,
  useCanvases,
  useLoad,
} from "../domains/common";
import { dateOnly, expiryLabel, expiryTone } from "../domains/domainFormat";
import DnsRecordForm from "./DnsRecordForm";
import DomainForm from "./DomainForm";
import "./pages.css";
import "../racks/racks.css";
import "../domains/domains.css";

function Expiry({ d }: { d: Domain }) {
  const tone = expiryTone(d.expiry_state);
  return (
    <span className="dm-expiry">
      <span className="dm-dot" data-tone={tone} aria-hidden="true" />
      <span className="num">
        {d.expires_at ? `${dateOnly(d.expires_at)}, ` : ""}
        {expiryLabel(d)}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------- list */

function DomainList() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const [params, setParams] = useSearchParams();
  const { state: canvases, list, retry: retryCanvases } = useCanvases();
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const ready = canvases.status === "ready" && canvasId !== null;
  const domains = useLoad(ready ? () => api.listDomains(canvasId) : null, `d${canvasId}`);

  const [form, setForm] = useState<Domain | "new" | null>(null);
  const [del, setDel] = useState<Domain | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [expiringOnly, setExpiringOnly] = useState(false);

  const canWrite = !readOnly && canvasId !== null;
  const formOpen = canWrite && (form !== null || params.get("new") === "1");

  const closeForm = () => {
    setForm(null);
    if (params.get("new"))
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete("new");
          return out;
        },
        { replace: true },
      );
  };

  async function remove(d: Domain) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteDomain(d.id);
    } catch (e) {
      setBanner(`Could not delete ${d.name}: ${messageOf(e)}`);
    }
    domains.reload();
  }

  const status =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? ({ status: "ready", data: [] as Domain[] } as const)
        : domains.state;
  const rows: Domain[] =
    status.status === "ready" && Array.isArray(status.data) ? status.data : [];
  const expiring = rows.filter((d) => d.expiry_state === "warning" || d.expiry_state === "critical").length;
  const expired = rows.filter((d) => d.expiry_state === "expired").length;
  const shown = expiringOnly
    ? rows.filter((d) => ["warning", "critical", "expired"].includes(d.expiry_state))
    : rows;
  const empty = status.status === "ready" && canvasId !== null && rows.length === 0;

  return (
    <section className="racks dm" aria-labelledby="dm-title">
      <header className="racks__head">
        <h2 id="dm-title">Domains</h2>
        <div className="racks__tools">
          <CanvasSelect
            list={list}
            value={canvasId}
            onChange={(v) =>
              setParams(
                (prev) => {
                  const out = new URLSearchParams(prev);
                  out.set("canvas", v);
                  return out;
                },
                { replace: true },
              )
            }
          />
          {canWrite && !empty && (
            <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
              Add domain
            </button>
          )}
        </div>
      </header>

      {status.status === "loading" && <Skeleton label="Loading domains" />}
      {status.status === "error" && (
        <ErrorNotice
          message={status.message}
          onRetry={canvases.status === "error" ? retryCanvases : domains.reload}
        />
      )}
      <Banner message={banner} />

      {status.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">
            Domains belong to a canvas. Create a canvas first, then track its domains here.
          </p>
        </div>
      )}

      {empty && (
        <div className="empty">
          <h3 className="empty__title">No domains on this canvas</h3>
          <p className="page__lede">
            This page tracks the domains you own, when each one expires, and the DNS records that
            point at your devices.
          </p>
          {!readOnly && (
            <div className="racks__tools">
              <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
                Add domain
              </button>
            </div>
          )}
        </div>
      )}

      {status.status === "ready" && rows.length > 0 && (
        <>
          <div className="dm-bar">
            <p className="dm-summary">
              {rows.length} {rows.length === 1 ? "domain" : "domains"}, {expiring} expiring within
              30 days, {expired} expired
            </p>
            <label className="dm-check">
              <input
                type="checkbox"
                checked={expiringOnly}
                onChange={(e) => setExpiringOnly(e.target.checked)}
              />
              Expiring only
            </label>
          </div>
          {shown.length === 0 ? (
            <p className="rk-hint">No domains are expiring or expired</p>
          ) : (
            <Scroll label="Domains">
              <table className="dm-table">
                <thead>
                  <tr>
                    <th scope="col">Domain</th>
                    <th scope="col">Registrar</th>
                    <th scope="col">Expiry</th>
                    <th scope="col">Auto-renew</th>
                    <th scope="col">Records</th>
                    {!readOnly && (
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((d) => (
                    <tr key={d.id} data-tone={expiryTone(d.expiry_state)}>
                      <td className="dm-mono">
                        <Link to={`${base}/domains/${d.id}`}>{d.name}</Link>
                      </td>
                      <td>{d.registrar || "-"}</td>
                      <td>
                        <Expiry d={d} />
                      </td>
                      <td>{d.auto_renew ? "Yes" : "No"}</td>
                      <td className="num">{d.record_count}</td>
                      {!readOnly && (
                        <td className="dm-actions">
                          <button
                            type="button"
                            className="btn btn--secondary"
                            aria-label={`Edit ${d.name}`}
                            onClick={() => setForm(d)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary"
                            aria-label={`Delete ${d.name}`}
                            onClick={() => setDel(d)}
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          )}
        </>
      )}

      {formOpen && canvasId !== null && (
        <DomainForm
          domain={form !== null && form !== "new" ? form : null}
          canvasId={canvasId}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            domains.reload();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete domain"
          action="Delete domain"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete {del.name} and its {del.record_count} DNS{" "}
          {del.record_count === 1 ? "record" : "records"}? This cannot be undone.
        </Confirm>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- detail */

function DomainDetail({ id }: { id: number }) {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const domain = useLoad(() => api.getDomain(id), `dom${id}`);
  const records = useLoad(() => api.listDnsRecords(id), `rec${id}`);
  const d = domain.state.status === "ready" ? domain.state.data : null;
  const canvas = useLoad(
    d ? () => Promise.resolve(api.canvases.get(d.canvas_id)) : null,
    `cv${d?.canvas_id}`,
  );
  const nodes =
    canvas.state.status === "ready" && Array.isArray(canvas.state.data?.nodes)
      ? canvas.state.data.nodes
      : [];

  const [form, setForm] = useState<DnsRecord | "new" | null>(null);
  const [del, setDel] = useState<DnsRecord | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const refetch = () => {
    domain.reload();
    records.reload();
  };

  async function remove(r: DnsRecord) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteDnsRecord(r.id);
    } catch (e) {
      setBanner(`Could not delete ${r.fqdn}: ${messageOf(e)}`);
    }
    refetch();
  }

  const back = (
    <Link className="dm-node" to={`${base}/domains`}>
      Back to domains
    </Link>
  );

  if (domain.state.status === "error" && domain.state.notFound)
    return (
      <section className="racks dm" aria-labelledby="dm-title">
        <header className="racks__head">
          <h2 id="dm-title">Domain not found</h2>
        </header>
        <p className="page__lede">This domain does not exist or was deleted.</p>
        {back}
      </section>
    );

  const recs: DnsRecord[] =
    records.state.status === "ready" && Array.isArray(records.state.data) ? records.state.data : [];
  const failed = domain.state.status === "error" ? domain.state : records.state.status === "error" ? records.state : null;
  const loading = !failed && (domain.state.status === "loading" || records.state.status === "loading");

  return (
    <section className="racks dm" aria-labelledby="dm-title">
      <header className="racks__head">
        <div>
          <h2 id="dm-title" className="dm-mono">
            {d?.name ?? "Domain"}
          </h2>
          {d && (
            <div className="dm-head-meta">
              <Expiry d={d} />
              <span>{d.registrar || "No registrar"}</span>
              <span>Auto-renew {d.auto_renew ? "on" : "off"}</span>
            </div>
          )}
        </div>
        <div className="racks__tools">
          {back}
          {!readOnly && d && (
            <button type="button" className="btn btn--primary" onClick={() => setForm("new")}>
              Add record
            </button>
          )}
        </div>
      </header>

      {loading && <Skeleton label="Loading DNS records" />}
      {failed && <ErrorNotice message={failed.message} onRetry={refetch} />}
      <Banner message={banner} />

      {d && !failed && !loading && recs.length === 0 && (
        <div className="empty">
          <h3 className="empty__title">No DNS records</h3>
          <p className="page__lede">
            Record what this domain resolves to so each name can be traced to a device.
          </p>
        </div>
      )}

      {d && !failed && !loading && recs.length > 0 && (
        <Scroll label="DNS records">
          <table className="dm-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Type</th>
                <th scope="col">Value</th>
                <th scope="col">TTL</th>
                <th scope="col">Proxied</th>
                <th scope="col">Device</th>
                {!readOnly && (
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {recs.map((r) => (
                <tr key={r.id}>
                  <td className="dm-mono">{r.fqdn}</td>
                  <td>{r.type}</td>
                  <td className="dm-mono dm-wrap">{r.value}</td>
                  <td className="num">{r.ttl ?? "-"}</td>
                  <td>{r.proxied ? "Yes" : "No"}</td>
                  <td>
                    {r.node_id !== null || r.node_label ? (
                      <Link
                        className="dm-node"
                        to={`${base}/canvas/${d.canvas_id}${r.node_id !== null ? `?node=${r.node_id}` : ""}`}
                      >
                        {r.node_label ?? `Device ${r.node_id}`}
                      </Link>
                    ) : (
                      <span className="dm-dim">-</span>
                    )}
                  </td>
                  {!readOnly && (
                    <td className="dm-actions">
                      <button
                        type="button"
                        className="btn btn--secondary"
                        aria-label={`Edit record ${r.fqdn}`}
                        onClick={() => setForm(r)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        aria-label={`Delete record ${r.fqdn}`}
                        onClick={() => setDel(r)}
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}

      {!readOnly && form !== null && (
        <DnsRecordForm
          domainId={id}
          record={form === "new" ? null : form}
          nodes={nodes}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            refetch();
          }}
        />
      )}
      {del && (
        <Confirm
          title="Delete DNS record"
          action="Delete record"
          onCancel={() => setDel(null)}
          onConfirm={() => void remove(del)}
        >
          Delete the {del.type} record for {del.fqdn}?
        </Confirm>
      )}
    </section>
  );
}

export default function Domains() {
  const { id } = useParams();
  return id !== undefined ? <DomainDetail id={Number(id)} /> : <DomainList />;
}
