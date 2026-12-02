import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type {
  Canvas,
  IpConflict,
  IpLease,
  Subnet,
  SubnetAddress,
  Vlan,
} from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { ServerIcon, nodeIcons } from "../icons/nodes";
import LeaseImport from "../ip/LeaseImport";
import UtilBar from "../ip/UtilBar";
import { compareIp, conflictLabel, relativeExpiry } from "../ip/ipFormat";
import Dialog from "../models/Dialog";
import SubnetForm from "./SubnetForm";
import VlanForm from "./VlanForm";
import "./pages.css";
import "../racks/racks.css";
import "../ip/ip.css";

const SKELETON_ROWS = 4;

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string; notFound?: boolean }
  | { status: "ready"; data: T };

/** Loads `fn` whenever `key` changes or `reload` is called. A null `fn` stays idle (loading). */
function useLoad<T>(fn: (() => Promise<T>) | null, key: string) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
    notFound?: boolean;
  } | null>(null);
  const [version, setVersion] = useState(0);
  const fnRef = useRef(fn);
  const full = `${key}|${version}`;
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    if (!fnRef.current) return;
    let live = true;
    Promise.resolve(fnRef.current())
      .then((data) => live && setResult({ key: full, data }))
      .catch(
        (e: unknown) =>
          live &&
          setResult({
            key: full,
            error: messageOf(e),
            notFound: e instanceof ApiError && e.status === 404,
          }),
      );
    return () => {
      live = false;
    };
  }, [full]);
  const state: Load<T> =
    !fn || !result || result.key !== full
      ? { status: "loading" }
      : result.error !== undefined
        ? { status: "error", message: result.error, notFound: result.notFound }
        : { status: "ready", data: result.data as T };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { state, reload };
}

function Skeleton({ label }: { label: string }) {
  return (
    <>
      <div className="rk-skeletons" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <span key={i} className="rk-skel" />
        ))}
      </div>
      <div role="status" className="sr-only">
        {label}
      </div>
    </>
  );
}

function ErrorNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="notice">
      <p>{message}</p>
      <button type="button" className="btn btn--secondary" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

function Confirm({
  title,
  children,
  action,
  onCancel,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p className="page__lede">{children}</p>
      <div className="mdialog__actions">
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Dialog>
  );
}

function Scroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ip-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

function Banner({ message }: { message: string | null }) {
  return message ? (
    <div role="alert" className="notice">
      <p>{message}</p>
    </div>
  ) : null;
}

function useCanvases() {
  const { state, reload } = useLoad(
    () => Promise.resolve(api.canvases.list()),
    "canvases",
  );
  const list: Canvas[] =
    state.status === "ready" && Array.isArray(state.data) ? state.data : [];
  return { state, list, retry: reload };
}

function NodeLink({
  canvasId,
  id,
  label,
  type,
}: {
  canvasId: number;
  id: number;
  label: string;
  type: string | null;
}) {
  const base = useBasePath();
  const Icon =
    (type && (nodeIcons as Record<string, typeof ServerIcon>)[type]) ||
    ServerIcon;
  return (
    <Link className="ip-node" to={`${base}/canvas/${canvasId}?node=${id}`}>
      <Icon className="ip-node__icon" aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
}

/* ---------------------------------------------------------------- overview */

function ConflictsPanel({
  canvasId,
  conflicts,
}: {
  canvasId: number;
  conflicts: IpConflict[];
}) {
  return (
    <section
      className="ip-section"
      id="ip-conflicts"
      aria-labelledby="ip-conflicts-h"
    >
      <h3 id="ip-conflicts-h" className="ip-section__h">
        Conflicts
      </h3>
      {conflicts.length === 0 ? (
        <p className="rk-hint">No conflicts found</p>
      ) : (
        <Scroll label="Conflicts">
          <table className="ip-table">
            <thead>
              <tr>
                <th scope="col">IP</th>
                <th scope="col">Finding</th>
                <th scope="col">Detail</th>
                <th scope="col">Devices</th>
                <th scope="col">MACs</th>
              </tr>
            </thead>
            <tbody>
              {conflicts.map((c, i) => (
                <tr key={`${c.ip}-${c.kind}-${i}`}>
                  <td className="ip-mono">{c.ip}</td>
                  <td>{conflictLabel(c.kind)}</td>
                  <td className="ip-wrap">{c.detail}</td>
                  <td>
                    <span className="ip-list">
                      {c.node_ids.map((id) => (
                        <NodeLink
                          key={id}
                          canvasId={canvasId}
                          id={id}
                          label={`Device ${id}`}
                          type={null}
                        />
                      ))}
                    </span>
                  </td>
                  <td className="ip-mono">{c.macs.join(", ") || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </section>
  );
}

function Overview() {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state: canvases, list, retry: retryCanvases } = useCanvases();
  const wanted = Number(params.get("canvas"));
  const canvasId = list.find((c) => c.id === wanted)?.id ?? list[0]?.id ?? null;
  const ready = canvases.status === "ready" && canvasId !== null;

  const subnets = useLoad(
    ready ? () => api.listSubnets(canvasId) : null,
    `s${canvasId}`,
  );
  const vlans = useLoad(
    ready ? () => api.listVlans(canvasId) : null,
    `v${canvasId}`,
  );
  const conflicts = useLoad(
    ready ? () => api.listIpConflicts(canvasId) : null,
    `c${canvasId}`,
  );

  const [subnetForm, setSubnetForm] = useState<Subnet | "new" | null>(null);
  const [vlanForm, setVlanForm] = useState<Vlan | "new" | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [delSubnet, setDelSubnet] = useState<Subnet | null>(null);
  const [delVlan, setDelVlan] = useState<Vlan | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const refetch = useCallback(() => {
    subnets.reload();
    vlans.reload();
    conflicts.reload();
  }, [subnets, vlans, conflicts]);

  const newSubnetParam = params.get("new") === "subnet";
  const importParam = params.get("import") === "1";
  const canWrite = !readOnly && canvasId !== null;
  const subnetOpen = canWrite && (subnetForm !== null || newSubnetParam);
  const importShown = canWrite && (importOpen || importParam);

  function dropParam(name: string) {
    if (!params.get(name)) return;
    setParams(
      (prev) => {
        const out = new URLSearchParams(prev);
        out.delete(name);
        return out;
      },
      { replace: true },
    );
  }
  const closeSubnet = () => {
    setSubnetForm(null);
    dropParam("new");
  };
  const closeImport = () => {
    setImportOpen(false);
    dropParam("import");
  };

  async function remove(action: () => Promise<unknown>, what: string) {
    setBanner(null);
    try {
      await action();
    } catch (e) {
      setBanner(`${what}: ${messageOf(e)}`);
    }
    refetch();
  }

  const combined: Load<{
    subnets: Subnet[];
    vlans: Vlan[];
    conflicts: IpConflict[];
  }> =
    canvases.status !== "ready"
      ? canvases
      : canvasId === null
        ? { status: "ready", data: { subnets: [], vlans: [], conflicts: [] } }
        : [subnets.state, vlans.state, conflicts.state].some(
              (s) => s.status === "error",
            )
          ? {
              status: "error",
              message: [subnets.state, vlans.state, conflicts.state].flatMap(
                (s) => (s.status === "error" ? [s.message] : []),
              )[0],
            }
          : subnets.state.status === "ready" &&
              vlans.state.status === "ready" &&
              conflicts.state.status === "ready"
            ? {
                status: "ready",
                data: {
                  subnets: Array.isArray(subnets.state.data)
                    ? subnets.state.data
                    : [],
                  vlans: Array.isArray(vlans.state.data)
                    ? vlans.state.data
                    : [],
                  conflicts: Array.isArray(conflicts.state.data)
                    ? conflicts.state.data
                    : [],
                },
              }
            : { status: "loading" };

  const retry = () =>
    canvases.status === "error" ? retryCanvases() : refetch();
  const data = combined.status === "ready" ? combined.data : null;
  const empty =
    data !== null &&
    canvasId !== null &&
    data.subnets.length === 0 &&
    data.vlans.length === 0;

  const totalUsed = data ? data.subnets.reduce((n, s) => n + s.used, 0) : 0;
  const totalSize = data ? data.subnets.reduce((n, s) => n + s.size, 0) : 0;

  return (
    <section className="racks ip" aria-labelledby="ip-title">
      <header className="racks__head">
        <h2 id="ip-title">IP addresses</h2>
        <div className="racks__tools">
          {list.length > 0 && (
            <label className="rk-field">
              <span className="sr-only">Canvas</span>
              <select
                value={canvasId ?? ""}
                onChange={(e) =>
                  setParams(
                    (prev) => {
                      const out = new URLSearchParams(prev);
                      out.set("canvas", e.target.value);
                      return out;
                    },
                    { replace: true },
                  )
                }
              >
                {list.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canWrite && !empty && (
            <>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setImportOpen(true)}
              >
                Import DHCP leases
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setSubnetForm("new")}
              >
                New subnet
              </button>
            </>
          )}
        </div>
      </header>

      {combined.status === "loading" && (
        <Skeleton label="Loading IP addresses" />
      )}
      {combined.status === "error" && (
        <ErrorNotice message={combined.message} onRetry={retry} />
      )}
      <Banner message={banner} />

      {combined.status === "ready" && canvasId === null && (
        <div className="empty">
          <h3 className="empty__title">No canvases yet</h3>
          <p className="page__lede">
            Subnets and VLANs belong to a canvas. Create a canvas first, then
            track its addresses here.
          </p>
        </div>
      )}

      {empty && (
        <div className="empty">
          <h3 className="empty__title">No subnets or VLANs on this canvas</h3>
          <p className="page__lede">
            This page tracks the subnets and VLANs of a canvas, which addresses
            devices and DHCP leases use in each, and where two of them clash.
          </p>
          {!readOnly && (
            <div className="racks__tools">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setSubnetForm("new")}
              >
                New subnet
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setImportOpen(true)}
              >
                Import DHCP leases
              </button>
            </div>
          )}
        </div>
      )}

      {data && canvasId !== null && !empty && (
        <>
          <dl className="ip-summary">
            <div>
              <dt>Subnets</dt>
              <dd className="num">{data.subnets.length}</dd>
            </div>
            <div>
              <dt>VLANs</dt>
              <dd className="num">{data.vlans.length}</dd>
            </div>
            <div>
              <dt>Addresses used</dt>
              <dd className="num">
                {totalUsed} / {totalSize}
              </dd>
            </div>
            <div>
              <dt>Conflicts</dt>
              <dd className="num">
                <a href="#ip-conflicts">{data.conflicts.length}</a>
              </dd>
            </div>
          </dl>

          <section className="ip-section" aria-labelledby="ip-subnets-h">
            <h3 id="ip-subnets-h" className="ip-section__h">
              Subnets
            </h3>
            {data.subnets.length === 0 ? (
              <p className="rk-hint">No subnets yet</p>
            ) : (
              <Scroll label="Subnets">
                <table className="ip-table">
                  <thead>
                    <tr>
                      <th scope="col">CIDR</th>
                      <th scope="col">Name</th>
                      <th scope="col">VLAN</th>
                      <th scope="col">Gateway</th>
                      <th scope="col" className="ip-r">
                        Used / free
                      </th>
                      <th scope="col">Utilisation</th>
                      <th scope="col">Conflicts</th>
                      {!readOnly && (
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.subnets.map((s) => (
                      <tr
                        key={s.id}
                        className="ip-row"
                        onClick={(e) => {
                          if (!(e.target as HTMLElement).closest("a,button"))
                            navigate(`${base}/ip/subnets/${s.id}`);
                        }}
                      >
                        <td className="ip-mono">
                          <Link to={`${base}/ip/subnets/${s.id}`}>
                            {s.cidr}
                          </Link>
                        </td>
                        <td>{s.name || "-"}</td>
                        <td className="num">{s.vlan_vid ?? "-"}</td>
                        <td className="ip-mono">{s.gateway || "-"}</td>
                        <td className="num ip-r">
                          {s.used} / {s.free}
                        </td>
                        <td>
                          <UtilBar value={s.utilisation} />
                        </td>
                        <td>
                          {s.conflict_count > 0 ? (
                            <span className="ip-badge num">
                              {s.conflict_count}{" "}
                              {s.conflict_count === 1
                                ? "conflict"
                                : "conflicts"}
                            </span>
                          ) : (
                            <span className="ip-dim">None</span>
                          )}
                        </td>
                        {!readOnly && (
                          <td className="ip-actions">
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit subnet ${s.cidr}`}
                              onClick={() => setSubnetForm(s)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete subnet ${s.cidr}`}
                              onClick={() => setDelSubnet(s)}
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
          </section>

          <section className="ip-section" aria-labelledby="ip-vlans-h">
            <div className="ip-section__head">
              <h3 id="ip-vlans-h" className="ip-section__h">
                VLANs
              </h3>
              {!readOnly && (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setVlanForm("new")}
                >
                  New VLAN
                </button>
              )}
            </div>
            {data.vlans.length === 0 ? (
              <p className="rk-hint">No VLANs yet</p>
            ) : (
              <Scroll label="VLANs">
                <table className="ip-table">
                  <thead>
                    <tr>
                      <th scope="col" className="ip-r">
                        VID
                      </th>
                      <th scope="col">Name</th>
                      <th scope="col" className="ip-r">
                        Subnets
                      </th>
                      <th scope="col">Notes</th>
                      {!readOnly && (
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {data.vlans.map((v) => (
                      <tr key={v.id}>
                        <td className="num ip-r">{v.vid}</td>
                        <td>{v.name || "-"}</td>
                        <td className="num ip-r">{v.subnet_count}</td>
                        <td className="ip-wrap">{v.notes || "-"}</td>
                        {!readOnly && (
                          <td className="ip-actions">
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Edit VLAN ${v.vid}`}
                              onClick={() => setVlanForm(v)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn--secondary"
                              aria-label={`Delete VLAN ${v.vid}`}
                              onClick={() => setDelVlan(v)}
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
          </section>

          <ConflictsPanel canvasId={canvasId} conflicts={data.conflicts} />
        </>
      )}

      {subnetOpen && canvasId !== null && (
        <SubnetForm
          subnet={
            subnetForm !== null && subnetForm !== "new" ? subnetForm : null
          }
          canvasId={canvasId}
          vlans={
            vlans.state.status === "ready" && Array.isArray(vlans.state.data)
              ? vlans.state.data
              : []
          }
          onClose={closeSubnet}
          onSaved={() => {
            closeSubnet();
            refetch();
          }}
        />
      )}
      {!readOnly && vlanForm !== null && canvasId !== null && (
        <VlanForm
          vlan={vlanForm === "new" ? null : vlanForm}
          canvasId={canvasId}
          onClose={() => setVlanForm(null)}
          onSaved={() => {
            setVlanForm(null);
            refetch();
          }}
        />
      )}
      {importShown && canvasId !== null && (
        <LeaseImport
          canvasId={canvasId}
          onClose={closeImport}
          onImported={() => {
            closeImport();
            refetch();
          }}
        />
      )}
      {delSubnet && (
        <Confirm
          title="Delete subnet"
          action="Delete subnet"
          onCancel={() => setDelSubnet(null)}
          onConfirm={() => {
            const s = delSubnet;
            setDelSubnet(null);
            void remove(
              () => api.deleteSubnet(s.id),
              `Could not delete ${s.cidr}`,
            );
          }}
        >
          Delete subnet {delSubnet.cidr}? Devices and leases are not touched.
        </Confirm>
      )}
      {delVlan && (
        <Confirm
          title="Delete VLAN"
          action="Delete VLAN"
          onCancel={() => setDelVlan(null)}
          onConfirm={() => {
            const v = delVlan;
            setDelVlan(null);
            void remove(
              () => api.deleteVlan(v.id),
              `Could not delete VLAN ${v.vid}`,
            );
          }}
        >
          Delete VLAN {delVlan.vid}? Its{" "}
          {delVlan.subnet_count === 1 ? "subnet keeps" : "subnets keep"} their
          addresses and the VLAN is unset on them.
        </Confirm>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ detail */

function AddressTable({
  subnet,
  addresses,
  conflictByIp,
}: {
  subnet: Subnet;
  addresses: SubnetAddress[];
  conflictByIp: Map<string, string>;
}) {
  const [query, setQuery] = useState("");
  const [onlyConflicts, setOnlyConflicts] = useState(false);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...addresses]
      .sort((a, b) => compareIp(a.ip, b.ip))
      .filter((a) => !onlyConflicts || a.conflict)
      .filter(
        (a) =>
          !q ||
          [a.ip, a.node_label, a.lease_hostname, a.mac].some(
            (f) => f != null && f.toLowerCase().includes(q),
          ),
      );
  }, [addresses, query, onlyConflicts]);

  return (
    <section className="ip-section" aria-labelledby="ip-addr-h">
      <h3 id="ip-addr-h" className="ip-section__h">
        Addresses
      </h3>
      {addresses.length === 0 ? (
        <p className="rk-hint">No addresses in use yet</p>
      ) : (
        <>
          <div className="ip-filter">
            <label className="rk-field">
              <span className="sr-only">Filter addresses</span>
              <input
                type="search"
                className="ip-filter__input"
                placeholder="Filter by IP, host or MAC"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label className="ip-check">
              <input
                type="checkbox"
                checked={onlyConflicts}
                onChange={(e) => setOnlyConflicts(e.target.checked)}
              />
              Conflicts only
            </label>
          </div>
          {rows.length === 0 ? (
            <p className="rk-hint">No addresses match</p>
          ) : (
            <Scroll label="Address table">
              <table className="ip-table">
                <thead>
                  <tr>
                    <th scope="col">IP</th>
                    <th scope="col">Device</th>
                    <th scope="col">MAC</th>
                    <th scope="col">Tags</th>
                    <th scope="col">Conflict</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={`${a.ip}-${a.node_id ?? "l"}`}>
                      <td className="ip-mono">{a.ip}</td>
                      <td>
                        {a.node_id !== null ? (
                          <NodeLink
                            canvasId={subnet.canvas_id}
                            id={a.node_id}
                            label={a.node_label ?? `Device ${a.node_id}`}
                            type={a.node_type}
                          />
                        ) : (
                          a.lease_hostname || <span className="ip-dim">-</span>
                        )}
                      </td>
                      <td className="ip-mono">{a.mac ?? "-"}</td>
                      <td>
                        <span className="ip-tags">
                          {a.is_gateway && (
                            <span className="ip-tag">gateway</span>
                          )}
                          {a.in_dhcp_range && (
                            <span className="ip-tag">DHCP range</span>
                          )}
                          {a.lease_source !== null && (
                            <span className="ip-tag">
                              lease {relativeExpiry(a.lease_expires_at)}
                            </span>
                          )}
                        </span>
                      </td>
                      <td>
                        {a.conflict ? (
                          <span className="ip-badge">
                            {conflictByIp.get(a.ip) ?? "Conflict"}
                          </span>
                        ) : (
                          <span className="ip-dim">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          )}
        </>
      )}
    </section>
  );
}

function LeasesSection({
  subnet,
  readOnly,
}: {
  subnet: Subnet;
  readOnly: boolean;
}) {
  const leases = useLoad(
    () => api.listLeases(subnet.canvas_id, subnet.id),
    `l${subnet.id}`,
  );
  const [del, setDel] = useState<IpLease | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const st = leases.state;
  const list = st.status === "ready" && Array.isArray(st.data) ? st.data : [];

  async function confirm(l: IpLease) {
    setDel(null);
    setBanner(null);
    try {
      await api.deleteLease(l.id);
    } catch (e) {
      setBanner(`Could not delete the lease for ${l.ip}: ${messageOf(e)}`);
    }
    leases.reload();
  }

  return (
    <section className="ip-section" aria-labelledby="ip-leases-h">
      <h3 id="ip-leases-h" className="ip-section__h">
        Leases
      </h3>
      {st.status === "loading" && <Skeleton label="Loading leases" />}
      {st.status === "error" && (
        <ErrorNotice message={st.message} onRetry={leases.reload} />
      )}
      <Banner message={banner} />
      {st.status === "ready" &&
        (list.length === 0 ? (
          <p className="rk-hint">No leases for this subnet</p>
        ) : (
          <Scroll label="Leases">
            <table className="ip-table">
              <thead>
                <tr>
                  <th scope="col">IP</th>
                  <th scope="col">MAC</th>
                  <th scope="col">Hostname</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Source</th>
                  {!readOnly && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...list]
                  .sort((a, b) => compareIp(a.ip, b.ip))
                  .map((l) => (
                    <tr key={l.id}>
                      <td className="ip-mono">{l.ip}</td>
                      <td className="ip-mono">{l.mac}</td>
                      <td>{l.hostname || "-"}</td>
                      <td className="num">{relativeExpiry(l.expires_at)}</td>
                      <td>{l.source}</td>
                      {!readOnly && (
                        <td className="ip-actions">
                          <button
                            type="button"
                            className="btn btn--secondary"
                            aria-label={`Delete lease ${l.ip}`}
                            onClick={() => setDel(l)}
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
        ))}
      {del && (
        <Confirm
          title="Delete lease"
          action="Delete lease"
          onCancel={() => setDel(null)}
          onConfirm={() => void confirm(del)}
        >
          Delete the lease for {del.ip}
          {del.hostname ? ` (${del.hostname})` : ""}? The device record is not
          touched.
        </Confirm>
      )}
    </section>
  );
}

function SubnetDetail({ id }: { id: number }) {
  const base = useBasePath();
  const readOnly = useReadOnly();
  const subnet = useLoad(() => api.getSubnet(id), `sub${id}`);
  const addresses = useLoad(() => api.listSubnetAddresses(id), `a${id}`);
  const sub = subnet.state.status === "ready" ? subnet.state.data : null;
  const conflicts = useLoad(
    sub ? () => api.listIpConflicts(sub.canvas_id) : null,
    `c${sub?.canvas_id}`,
  );

  const conflictByIp = useMemo(() => {
    const m = new Map<string, string>();
    if (
      conflicts.state.status === "ready" &&
      Array.isArray(conflicts.state.data)
    ) {
      for (const c of conflicts.state.data) {
        m.set(
          c.ip,
          m.has(c.ip)
            ? `${m.get(c.ip)}; ${conflictLabel(c.kind)}`
            : conflictLabel(c.kind),
        );
      }
    }
    return m;
  }, [conflicts.state]);

  const retry = () => {
    subnet.reload();
    addresses.reload();
  };

  if (subnet.state.status === "error" && subnet.state.notFound) {
    return (
      <section className="racks ip" aria-labelledby="ip-title">
        <h2 id="ip-title">Subnet not found</h2>
        <p className="page__lede">This subnet does not exist or was deleted.</p>
        <Link className="btn btn--secondary rk-back-btn" to={`${base}/ip`}>
          Back to IP addresses
        </Link>
      </section>
    );
  }

  if (!sub) {
    return (
      <section className="racks ip" aria-labelledby="ip-title">
        <h2 id="ip-title">Subnet</h2>
        {subnet.state.status === "error" ? (
          <ErrorNotice message={subnet.state.message} onRetry={retry} />
        ) : (
          <Skeleton label="Loading subnet" />
        )}
      </section>
    );
  }

  const adr = addresses.state;
  return (
    <section className="racks ip" aria-labelledby="ip-title">
      <header className="racks__head">
        <div className="rk-title">
          <Link className="rk-back" to={`${base}/ip?canvas=${sub.canvas_id}`}>
            Back to IP addresses
          </Link>
          <h2 id="ip-title" className="ip-mono">
            {sub.cidr}
          </h2>
          {sub.name && <p className="rk-sub">{sub.name}</p>}
        </div>
      </header>

      <dl className="ip-summary">
        <div>
          <dt>VLAN</dt>
          <dd className="num">{sub.vlan_vid ?? "-"}</dd>
        </div>
        <div>
          <dt>Gateway</dt>
          <dd className="ip-mono">{sub.gateway || "-"}</dd>
        </div>
        <div>
          <dt>DHCP range</dt>
          <dd className="ip-mono">
            {sub.dhcp_start && sub.dhcp_end
              ? `${sub.dhcp_start} - ${sub.dhcp_end}`
              : "-"}
          </dd>
        </div>
        <div>
          <dt>Used / free</dt>
          <dd className="num">
            {sub.used} / {sub.free}
          </dd>
        </div>
        <div>
          <dt>Utilisation</dt>
          <dd>
            <UtilBar value={sub.utilisation} />
          </dd>
        </div>
      </dl>
      {sub.notes && <p className="rk-sub">{sub.notes}</p>}

      {adr.status === "loading" && <Skeleton label="Loading addresses" />}
      {adr.status === "error" && (
        <ErrorNotice message={adr.message} onRetry={addresses.reload} />
      )}
      {adr.status === "ready" && (
        <AddressTable
          subnet={sub}
          addresses={Array.isArray(adr.data) ? adr.data : []}
          conflictByIp={conflictByIp}
        />
      )}

      <LeasesSection subnet={sub} readOnly={readOnly} />
    </section>
  );
}

export default function Ip() {
  const { id } = useParams();
  if (id === undefined) return <Overview />;
  const n = Number(id);
  return <SubnetDetail key={id} id={Number.isInteger(n) ? n : -1} />;
}
