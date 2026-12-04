import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ApiError, hardwareCsvUrl, listHardware } from "../api/client";
import type {
  HardwareListParams,
  HardwareOut,
  HardwareRow,
} from "../api/types";
import { useBasePath } from "../auth/readOnly";
import "./pages.css";
import "./hardware.css";

const DASH = "—";
const SKELETON_ROWS = 6;
const TAG_DEBOUNCE_MS = 300;

type SortKey = "name" | "cores" | "ram" | "storage";
type Dir = "asc" | "desc";
const SORT_KEYS: SortKey[] = ["name", "cores", "ram", "storage"];

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

const fmtInt = (n: number) => n.toLocaleString("en-US");
const fmtRam = (gb: number) => `${fmtInt(gb)} GB`;
const fmtStorage = (gb: number) =>
  gb < 1000 ? `${fmtInt(gb)} GB` : `${(gb / 1000).toFixed(1)} TB`;

function Dash() {
  return (
    <span className="hw-null">
      {DASH}
      <span className="sr-only">none recorded</span>
    </span>
  );
}

function useHardwareParams() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const tag = sp.get("tag") ?? "";
  const sortRaw = sp.get("sort") ?? "";
  const sort: SortKey | "" = (SORT_KEYS as string[]).includes(sortRaw)
    ? (sortRaw as SortKey)
    : "";
  const dir: Dir = sp.get("dir") === "desc" ? "desc" : "asc";
  const patch = useCallback(
    (next: Record<string, string | null>) => {
      setSp(
        (prev) => {
          const out = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(next)) {
            if (v) out.set(k, v);
            else out.delete(k);
          }
          return out;
        },
        { replace: true },
      );
    },
    [setSp],
  );
  return { q, tag, sort, dir, patch };
}

type Column = { key: SortKey | null; label: string; num?: boolean };
const COLUMNS: Column[] = [
  { key: "name", label: "Name" },
  { key: null, label: "Model" },
  { key: null, label: "CPU" },
  { key: "cores", label: "Cores/Threads", num: true },
  { key: "ram", label: "RAM", num: true },
  { key: "storage", label: "Storage", num: true },
  { key: null, label: "NICs", num: true },
];

type Result =
  | { key: string; out: HardwareOut; error?: undefined }
  | { key: string; error: string; out?: undefined };

export default function Hardware() {
  const base = useBasePath();
  const navigate = useNavigate();
  const { q, tag, sort, dir, patch } = useHardwareParams();

  const [tagInput, setTagInput] = useState(tag);
  const [version, setVersion] = useState(0);
  const [last, setLast] = useState<HardwareOut | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (tagInput === tag) return;
    const id = window.setTimeout(
      () => patch({ tag: tagInput.trim() || null }),
      TAG_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(id);
  }, [tagInput, tag, patch]);

  const params = useMemo(() => {
    const p: HardwareListParams = {};
    if (tag) p.tag = tag;
    if (sort) {
      p.sort = sort;
      p.dir = dir;
    }
    return p;
  }, [tag, sort, dir]);
  const key = JSON.stringify(params);

  useEffect(() => {
    let live = true;
    Promise.resolve(listHardware(params))
      .then((out) => {
        if (!live) return;
        const safe: HardwareOut = {
          totals: out.totals,
          rows: Array.isArray(out.rows) ? out.rows : [],
        };
        setLast(safe);
        setResult({ key, out: safe });
      })
      .catch((e: unknown) => live && setResult({ key, error: messageOf(e) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  const refetch = useCallback(() => {
    setResult(null);
    setVersion((v) => v + 1);
  }, []);

  const failed = result && result.key === key ? result.error : undefined;
  const out = last;
  const loading = !out && !failed;

  const rows = useMemo(() => {
    if (!out) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return out.rows;
    return out.rows.filter((r) =>
      [r.name, r.cpu_model, r.model_slug].some((v) =>
        (v ?? "").toLowerCase().includes(needle),
      ),
    );
  }, [out, q]);

  const anyFilter = !!q || !!tag;
  const clear = () => {
    setTagInput("");
    patch({ q: null, tag: null });
  };

  function onSort(k: SortKey) {
    if (sort === k) patch({ sort: k, dir: dir === "asc" ? "desc" : "asc" });
    else patch({ sort: k, dir: k === "name" ? "asc" : "desc" });
  }
  const ariaSort = (k: SortKey | null) =>
    k && sort === k ? (dir === "asc" ? "ascending" : "descending") : undefined;

  function open(r: HardwareRow) {
    navigate(`${base}/canvas/${r.canvas_id}?node=${r.node_id}`);
  }

  const totals = out?.totals;
  const noDevices = !!totals && totals.devices === 0 && !tag;
  const noSpecs =
    !!totals && totals.devices > 0 && totals.with_specs === 0 && !tag;
  const filteredEmpty = !!out && !noDevices && rows.length === 0;
  const showTable = !!out && !noDevices && !filteredEmpty;

  const stats: { label: string; value: string | undefined }[] = [
    { label: "Devices", value: totals && fmtInt(totals.devices) },
    { label: "With specs", value: totals && fmtInt(totals.with_specs) },
    { label: "Cores", value: totals && fmtInt(totals.cores) },
    { label: "Threads", value: totals && fmtInt(totals.threads) },
    { label: "RAM", value: totals && fmtRam(totals.ram_gb) },
    { label: "Storage", value: totals && fmtStorage(totals.storage_gb) },
  ];

  const csvParams: HardwareListParams = {};
  if (tag) csvParams.tag = tag;
  if (sort) {
    csvParams.sort = sort;
    csvParams.dir = dir;
  }

  return (
    <section className="hw" aria-labelledby="hw-title">
      <header className="hw__head">
        <div className="hw__titles">
          <h2 id="hw-title">Hardware</h2>
          <p className="hw__lede">
            Installed CPU, memory, storage and network ports for every device.
          </p>
        </div>
        <a
          className="btn btn--secondary"
          href={hardwareCsvUrl(csvParams)}
          download
        >
          Export CSV
        </a>
      </header>

      {loading ? (
        <>
          <div className="hw-stats" aria-hidden="true">
            {stats.map((s) => (
              <span key={s.label} className="hw-skel hw-skel--stat" />
            ))}
          </div>
          <div className="hw-skeletons" aria-hidden="true">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <span key={i} className="hw-skel" />
            ))}
          </div>
          <div role="status" className="sr-only">
            Loading hardware
          </div>
        </>
      ) : failed && !out ? (
        <div role="alert" className="notice">
          <p>{failed}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={refetch}
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {failed && (
            <div role="alert" className="notice">
              <p>{failed}</p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={refetch}
              >
                Retry
              </button>
            </div>
          )}
          <dl className="hw-stats" aria-label="Fleet totals">
            {stats.map((s) => (
              <div key={s.label} className="hw-stat">
                <dt>{s.label}</dt>
                <dd>{s.value ?? DASH}</dd>
              </div>
            ))}
          </dl>

          {!noDevices && (
            <div className="hw-filters" role="group" aria-label="Filter devices">
              <label className="hw-field">
                <span className="sr-only">Search devices</span>
                <input
                  type="search"
                  placeholder="Search name, CPU or model"
                  value={q}
                  onChange={(e) => patch({ q: e.target.value })}
                />
              </label>
              <label className="hw-field">
                <span className="sr-only">Tag</span>
                <input
                  type="text"
                  placeholder="Tag"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                />
              </label>
              {anyFilter && (
                <button type="button" className="hw-clear" onClick={clear}>
                  Clear filters
                </button>
              )}
            </div>
          )}

          {noDevices && (
            <div className="empty">
              <h3 className="empty__title">No devices yet</h3>
              <p className="page__lede">
                Hardware specs hang off devices. Place some on the map or bring
                them in from a file.
              </p>
              <div className="hw-actions">
                <Link className="btn btn--primary" to="/">
                  Open the map
                </Link>
                <Link className="btn btn--secondary" to="/import">
                  Import devices
                </Link>
              </div>
            </div>
          )}

          {noSpecs && (
            <p className="hw-note" role="note">
              No installed specs recorded yet. Open a device and add its
              hardware, or let the node agent fill it in.
            </p>
          )}

          {filteredEmpty && (
            <div className="empty">
              <h3 className="empty__title">No devices match</h3>
              <p className="page__lede">
                Nothing fits the current search or tag.
              </p>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={clear}
              >
                Clear filters
              </button>
            </div>
          )}

          {showTable && (
            <div
              className="hw-scroll"
              tabIndex={0}
              role="region"
              aria-label="Hardware table"
            >
              <table className="hw-table">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th
                        key={c.label}
                        scope="col"
                        aria-sort={ariaSort(c.key)}
                        className={c.num ? "hw-num" : undefined}
                      >
                        {c.key ? (
                          <button
                            type="button"
                            className="hw-sort"
                            onClick={() => onSort(c.key as SortKey)}
                          >
                            {c.label}
                            <span className="hw-sort__mark" aria-hidden="true">
                              {ariaSort(c.key) === "ascending"
                                ? "▲"
                                : ariaSort(c.key) === "descending"
                                  ? "▼"
                                  : ""}
                            </span>
                          </button>
                        ) : (
                          <span className="hw-th">{c.label}</span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.node_id}
                      className="hw-row"
                      tabIndex={0}
                      onClick={() => open(r)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.target === e.currentTarget)
                          open(r);
                      }}
                    >
                      <th scope="row" className="hw-name">
                        {r.name}
                      </th>
                      <td>
                        {r.model_slug ? (
                          <Link
                            className="hw-model"
                            to={`${base}/models/${r.model_slug}`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {r.model_slug}
                          </Link>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td>{r.cpu_model ?? <Dash />}</td>
                      <td className="hw-num">
                        {r.cpu_cores === null && r.cpu_threads === null ? (
                          <Dash />
                        ) : (
                          `${r.cpu_cores ?? DASH} / ${r.cpu_threads ?? DASH}`
                        )}
                      </td>
                      <td className="hw-num">
                        {r.ram_installed_gb === null ? (
                          <Dash />
                        ) : (
                          <>
                            {fmtRam(r.ram_installed_gb)}
                            {r.ram_slots_free !== null && (
                              <span className="hw-sub">
                                {r.ram_slots_free} free
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="hw-num">
                        {r.storage_count === 0 ? (
                          <Dash />
                        ) : (
                          <>
                            {fmtStorage(r.storage_gb)}
                            <span className="hw-sub">
                              {r.storage_count}{" "}
                              {r.storage_count === 1 ? "disk" : "disks"}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="hw-num">
                        {r.nic_count === 0 ? <Dash /> : r.nic_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
