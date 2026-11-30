import { useState } from "react";
import type { ImportAction, ImportReport, ImportRow } from "../api/types";

type Filter = "all" | ImportAction;
const FILTERS: Filter[] = ["all", "create", "update", "skip", "error"];
const LABEL: Record<Filter, string> = {
  all: "All",
  create: "Create",
  update: "Update",
  skip: "Skip",
  error: "Error",
};

const show = (v: unknown) =>
  v === null || v === undefined || v === "" ? "empty" : String(v);

function Details({ row }: { row: ImportRow }) {
  const changes = Object.entries(row.changes ?? {});
  if (!row.errors.length && !changes.length)
    return <span className="dim">No changes</span>;
  return (
    <ul className="imp-details">
      {row.errors.map((e, i) => (
        <li key={`e${i}`} className="imp-err">
          {e}
        </li>
      ))}
      {changes.map(([field, [from, to]]) => (
        <li key={field} className="mono">
          {field}: {show(from)} {"->"} {show(to)}
        </li>
      ))}
    </ul>
  );
}

export default function PreviewTable({ report }: { report: ImportReport }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [linksOpen, setLinksOpen] = useState(false);
  const { summary } = report;
  const rows =
    filter === "all"
      ? report.rows
      : report.rows.filter((r) => r.action === filter);
  const count = (f: Filter) =>
    f === "all"
      ? report.rows.length
      : report.rows.filter((r) => r.action === f).length;

  const stats: [string, number][] = [
    ["Create", summary.create],
    ["Update", summary.update],
    ["Skip", summary.skip],
    ["Error", summary.error],
    ["Links", summary.links],
    ["Zones", summary.zones],
  ];

  return (
    <section className="imp-preview" aria-label="Import preview">
      <dl className="imp-summary">
        {stats.map(([k, n]) => (
          <div
            key={k}
            className={
              k === "Error" && n > 0 ? "imp-stat imp-stat--err" : "imp-stat"
            }
          >
            <dt>{k}</dt>
            <dd className="num">{n}</dd>
          </div>
        ))}
      </dl>

      {report.warnings.length > 0 && (
        <ul className="imp-warnings" aria-label="Warnings">
          {report.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <div className="tabs" role="group" aria-label="Filter rows">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className="tabs__tab"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {LABEL[f]} <span className="num">{count(f)}</span>
          </button>
        ))}
      </div>

      <div className="imp-scroll">
        <table className="imp-table">
          <thead>
            <tr>
              <th scope="col" className="imp-col-row">
                Row
              </th>
              <th scope="col">Label</th>
              <th scope="col">Action</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="dim">
                  No rows with this action.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.row}>
                  <td className="num imp-col-row">{r.row}</td>
                  <td className="mono">{r.label || "(no label)"}</td>
                  <td>
                    <span className={`imp-badge imp-badge--${r.action}`}>
                      {LABEL[r.action]}
                    </span>
                  </td>
                  <td>
                    <Details row={r} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {report.links.length > 0 && (
        <div className="imp-links">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            aria-expanded={linksOpen}
            onClick={() => setLinksOpen((o) => !o)}
          >
            {linksOpen ? "Hide" : "Show"} links ({report.links.length})
          </button>
          {linksOpen && (
            <div className="imp-scroll">
              <table className="imp-table">
                <thead>
                  <tr>
                    <th scope="col">Source</th>
                    <th scope="col">Target</th>
                    <th scope="col">Action</th>
                    <th scope="col">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {report.links.map((l, i) => (
                    <tr key={i}>
                      <td className="mono">{l.source}</td>
                      <td className="mono">{l.target}</td>
                      <td>
                        <span className={`imp-badge imp-badge--${l.action}`}>
                          {LABEL[l.action]}
                        </span>
                      </td>
                      <td>
                        {l.errors.length ? (
                          <ul className="imp-details">
                            {l.errors.map((e, j) => (
                              <li key={j} className="imp-err">
                                {e}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="dim">No problems</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
