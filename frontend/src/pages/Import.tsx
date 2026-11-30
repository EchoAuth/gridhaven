import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { Canvas, ImportReport } from "../api/types";
import ImportOptions, { type Options } from "../imports/ImportOptions";
import ImportSource, { type SourceValue } from "../imports/ImportSource";
import PreviewTable from "../imports/PreviewTable";
import { MAX_BYTES, byteSize } from "../imports/samples";
import "../canvas/editor.css";
import "./pages.css";
import "../discovery/discovery.css";
import "../checks/checks.css";
import "../imports/imports.css";

type Canvases =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; list: Canvas[] };
type Action = "preview" | "commit";

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

export default function Import() {
  const [params] = useSearchParams();
  const [canvases, setCanvases] = useState<Canvases>({ status: "loading" });
  const [source, setSource] = useState<SourceValue>({
    content: "",
    format: "csv",
    fileName: null,
  });
  const [opts, setOpts] = useState<Options>({
    canvasId: null,
    mode: "skip",
    createZones: false,
  });
  const [report, setReport] = useState<ImportReport | null>(null);
  const [reportKey, setReportKey] = useState("");
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<{
    message: string;
    action: Action;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((list) => {
        if (!live) return;
        setCanvases({ status: "ready", list });
        const wanted = Number(params.get("canvas"));
        const pick = list.find((c) => c.id === wanted) ?? list[0];
        setOpts((o) => ({ ...o, canvasId: pick ? pick.id : null }));
      })
      .catch(
        (e: unknown) =>
          live && setCanvases({ status: "error", message: messageOf(e) }),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const key = JSON.stringify([
    source.content,
    source.format,
    opts.canvasId,
    opts.mode,
    opts.createZones,
  ]);
  const fresh = report !== null && reportKey === key;
  const stale = report !== null && !fresh && !report.committed;
  const hasContent =
    source.content.trim() !== "" && byteSize(source.content) <= MAX_BYTES;

  async function run(action: Action) {
    if (opts.canvasId === null) return;
    setBusy(action);
    setError(null);
    const sentKey = key;
    try {
      const r = await api.imports.run({
        canvas_id: opts.canvasId,
        format: source.format,
        content: source.content,
        mode: opts.mode,
        create_zones: opts.createZones,
        dry_run: action === "preview",
      });
      setReport(r);
      setReportKey(sentKey);
    } catch (e) {
      setError({ message: messageOf(e), action });
    } finally {
      setBusy(null);
    }
  }

  if (canvases.status === "loading") {
    return (
      <div className="imp">
        <div
          className="skeleton-list imp__side"
          aria-label="Loading canvases"
          role="status"
        >
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      </div>
    );
  }

  if (canvases.status === "error") {
    return (
      <div className="imp">
        <div className="panel notice" role="alert">
          <p>{canvases.message}</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (canvases.list.length === 0) {
    return (
      <div className="imp">
        <div className="empty">
          <h2 className="empty__title">No canvas to import into</h2>
          <p>
            Devices are imported onto a canvas. Create one first, then come
            back.
          </p>
          <Link className="btn btn--primary" to="/canvas">
            Go to canvases
          </Link>
        </div>
      </div>
    );
  }

  const target = canvases.list.find((c) => c.id === opts.canvasId);
  const n = report ? report.summary.create + report.summary.update : 0;
  const errors = report?.summary.error ?? 0;
  const canCommit =
    fresh &&
    !!report &&
    !report.committed &&
    errors === 0 &&
    n > 0 &&
    busy === null;
  const commitLabel =
    fresh && errors > 0
      ? `Fix ${errors} ${errors === 1 ? "row" : "rows"} with errors before importing`
      : `Import ${n} ${n === 1 ? "device" : "devices"}`;

  return (
    <div className="imp">
      <h2 className="sr-only">Import</h2>
      <div className="imp__side">
        <ImportSource value={source} onChange={setSource} />
        <ImportOptions
          canvases={canvases.list}
          value={opts}
          onChange={setOpts}
        />
      </div>
      <div className="imp__main">
        <div className="imp-actions">
          <button
            type="button"
            className="btn btn--secondary"
            disabled={!hasContent || busy !== null}
            onClick={() => void run("preview")}
          >
            {busy === "preview" ? "Previewing" : "Preview"}
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!canCommit}
            onClick={() => void run("commit")}
          >
            {busy === "commit" ? "Importing" : commitLabel}
          </button>
          {stale && <span className="imp-stale">Preview is out of date</span>}
        </div>

        {error && (
          <div className="panel notice" role="alert">
            <p>{error.message}</p>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => void run(error.action)}
            >
              Retry
            </button>
          </div>
        )}

        {report?.committed && (
          <div className="imp-banner" role="status">
            <p>
              Imported <span className="num">{report.summary.create}</span> new
              and <span className="num">{report.summary.update}</span> updated
              devices, <span className="num">{report.summary.links}</span>{" "}
              links, <span className="num">{report.summary.zones}</span> zones
              {target ? ` into ${target.name}` : ""}.
            </p>
            <Link
              className="btn btn--secondary btn--sm"
              to={`/canvas/${opts.canvasId}`}
            >
              Open canvas
            </Link>
          </div>
        )}

        {report && !report.committed && !report.dry_run && (
          <div className="imp-banner imp-banner--err" role="alert">
            <p>
              Nothing was imported. Fix the rows with errors and preview again.
            </p>
          </div>
        )}

        {busy === "preview" && !report && (
          <div
            className="skeleton-row imp-skeleton"
            aria-label="Loading preview"
          />
        )}

        {report ? (
          <PreviewTable report={report} />
        ) : (
          !busy && (
            <div className="empty">
              <h2 className="empty__title">No preview yet</h2>
              <p>
                Add a file or paste rows, then run Preview. Nothing is written
                until you import.
              </p>
            </div>
          )
        )}
      </div>
    </div>
  );
}
