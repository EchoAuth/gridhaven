import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { MediaFile, MediaKind } from "../api/types";
import { useReadOnly } from "../auth/readOnly";
import { formatAgo } from "../canvas/relativeTime";
import { ErrorNotice, useLoad } from "../domains/common";
import MediaActions from "../media/MediaActions";
import { mediaErrorMessage } from "../media/mediaErrors";
import MediaUpload from "../media/MediaUpload";
import PdfGlyph from "../media/PdfGlyph";
import OpsEmpty from "../ops/OpsEmpty";
import { bytesLabel } from "../ops/opsFormat";
import { useOps } from "../ops/useOps";
import "./pages.css";
import "../racks/racks.css";
import "../ops/ops.css";
import "../media/media.css";

const MEDIA_DOCS_URL = "https://github.com/gridhaven/gridhaven/blob/main/docs/api.md#media";

const KINDS: { value: "" | MediaKind; label: string }[] = [
  { value: "", label: "All" },
  { value: "photo", label: "Photos" },
  { value: "manual", label: "Manuals" },
];

type Phase = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function SkeletonGrid() {
  return (
    <>
      <div className="media-grid" aria-hidden="true">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="media-skel-tile">
            <span className="media-skel-tile__img" />
            <span className="media-skel-tile__cap" />
          </div>
        ))}
      </div>
      <div role="status" className="sr-only">
        Loading media
      </div>
    </>
  );
}

export default function Media() {
  const readOnly = useReadOnly();
  const ops = useOps();
  const { params, patch } = ops;

  const kindParam = params.get("kind");
  const kind: MediaKind | undefined = kindParam === "photo" || kindParam === "manual" ? kindParam : undefined;
  const nodeNum = Number(params.get("node"));
  const nodeId = Number.isInteger(nodeNum) && nodeNum > 0 ? nodeNum : undefined;
  const uploadOpen = !readOnly && ops.flag("upload");

  const [items, setItems] = useState<MediaFile[]>([]);
  const [phase, setPhase] = useState<Phase>({ status: "loading" });
  const [version, setVersion] = useState(0);
  const [summaryKey, setSummaryKey] = useState(0);
  const summary = useLoad(() => Promise.resolve(api.mediaSummary()), `media-summary${summaryKey}`);

  useEffect(() => {
    let live = true;
    const q: { node_id?: number; kind?: MediaKind } = {};
    if (nodeId !== undefined) q.node_id = nodeId;
    if (kind) q.kind = kind;
    Promise.resolve()
      .then(() => api.listMedia(q))
      .then((rows) => {
        if (!live) return;
        setItems(Array.isArray(rows) ? rows : []);
        setPhase({ status: "ready" });
      })
      .catch((e: unknown) => {
        if (live) setPhase({ status: "error", message: mediaErrorMessage(e) });
      });
    return () => {
      live = false;
    };
  }, [kind, nodeId, version]);

  const retry = () => {
    setPhase({ status: "loading" });
    setVersion((v) => v + 1);
  };
  const bumpSummary = () => setSummaryKey((k) => k + 1);

  const setFilter = (name: "kind" | "node", value: string) =>
    patch((out) => {
      if (value) out.set(name, value);
      else out.delete(name);
    });
  const clearFilters = () =>
    patch((out) => {
      out.delete("kind");
      out.delete("node");
    });

  const renamed = useCallback((m: MediaFile) => setItems((p) => p.map((i) => (i.id === m.id ? m : i))), []);
  const deleted = useCallback((id: number) => {
    setItems((p) => p.filter((i) => i.id !== id));
    setSummaryKey((k) => k + 1);
  }, []);
  const uploaded = (m: MediaFile): boolean => {
    const dup = items.some((i) => i.id === m.id);
    if (!dup) {
      if ((!kind || m.kind === kind) && (nodeId === undefined || m.node_id === nodeId)) setItems((p) => [m, ...p]);
      bumpSummary();
    }
    return dup;
  };

  const devices = useMemo(() => {
    const m = new Map<number, string>(ops.nodes.map((n) => [n.id, n.label]));
    for (const i of items) m.set(i.node_id, i.node_name);
    return [...m.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [ops.nodes, items]);

  const groups = useMemo(() => {
    const m = new Map<number, { id: number; name: string; photos: MediaFile[]; manuals: MediaFile[] }>();
    for (const i of items) {
      let g = m.get(i.node_id);
      if (!g) {
        g = { id: i.node_id, name: i.node_name, photos: [], manuals: [] };
        m.set(i.node_id, g);
      }
      (i.kind === "photo" ? g.photos : g.manuals).push(i);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  }, [items]);

  const filtered = kind !== undefined || nodeId !== undefined;
  const ready = phase.status === "ready";
  const noneAtAll = ready && items.length === 0 && !filtered;
  const noneMatching = ready && items.length === 0 && filtered;
  const s = summary.state;

  const toggleUpload = () => ops.setFlag("upload", !uploadOpen);
  const uploadButton = !readOnly && (
    <button type="button" className="btn btn--primary" onClick={toggleUpload} aria-expanded={uploadOpen}>
      Upload
    </button>
  );

  return (
    <section className="racks ops media-page" aria-labelledby="media-title">
      <header className="racks__head">
        <div className="media-head__text">
          <h2 id="media-title">Media</h2>
          <p className="ops-summary media-summary">
            {s.status === "ready" &&
              `${plural(s.data.total_files, "file")}, ${plural(s.data.devices_with_media, "device")}, ${bytesLabel(s.data.total_bytes)}`}
          </p>
        </div>
        <div className="racks__tools">{uploadButton}</div>
      </header>

      {uploadOpen && (
        <div className="media-panel">
          <MediaUpload
            devices={devices}
            defaultDeviceId={nodeId ?? null}
            focusDevice
            onUploaded={uploaded}
          />
        </div>
      )}

      {ops.canvases.status === "error" && <ErrorNotice message={ops.canvases.message} onRetry={ops.retryCanvases} />}

      {phase.status === "error" && <ErrorNotice message={phase.message} onRetry={retry} />}

      {noneAtAll && (
        <OpsEmpty
          title="No media yet"
          tracks="No photos or manuals yet. Upload a rack photo or a PDF manual for a device."
          feed="Uploads can also be sent over the API; see"
          docsUrl={MEDIA_DOCS_URL}
          docsLabel="Media in the API docs"
          action={uploadButton || null}
        />
      )}

      {!noneAtAll && phase.status !== "error" && (
        <>
          <div className="media-bar" role="group" aria-label="Filter media">
            <div className="media-seg" role="group" aria-label="Kind">
              {KINDS.map((k) => (
                <button
                  key={k.label}
                  type="button"
                  aria-pressed={(kind ?? "") === k.value}
                  onClick={() => setFilter("kind", k.value)}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <label className="rk-field">
              <span className="sr-only">Device</span>
              <select value={nodeId === undefined ? "" : String(nodeId)} onChange={(e) => setFilter("node", e.target.value)}>
                <option value="">All devices</option>
                {devices.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {phase.status === "loading" && <SkeletonGrid />}

          {noneMatching && (
            <div className="empty">
              <h3 className="empty__title">No media matches these filters</h3>
              <button type="button" className="btn btn--secondary" onClick={clearFilters}>
                Clear filters
              </button>
            </div>
          )}

          {ready && groups.length > 0 && (
            <div className="media-groups">
              {groups.map((g) => (
                <section key={g.id} className="media-group" aria-labelledby={`media-g-${g.id}`}>
                  <h3 className="media-group__h" id={`media-g-${g.id}`}>
                    {g.name}
                    <span className="media-group__count">{plural(g.photos.length + g.manuals.length, "file")}</span>
                  </h3>
                  {g.photos.length > 0 && (
                    <div className="media-grid">
                      {g.photos.map((m) => (
                        <figure key={m.id} className="media-tile">
                          <a className="media-tile__link" href={api.mediaFileUrl(m)} target="_blank" rel="noopener">
                            <img src={api.mediaFileUrl(m)} alt={m.title} loading="lazy" />
                          </a>
                          <figcaption>
                            <span className="media-tile__title" title={m.title}>
                              {m.title}
                            </span>
                            <span className="media-tile__meta">
                              {bytesLabel(m.size_bytes)}
                              <span aria-hidden="true"> · </span>
                              <time dateTime={m.created_at} title={m.created_at}>
                                {formatAgo(m.created_at)}
                              </time>
                            </span>
                          </figcaption>
                          {!readOnly && <MediaActions item={m} onRenamed={renamed} onDeleted={deleted} />}
                        </figure>
                      ))}
                    </div>
                  )}
                  {g.manuals.length > 0 && (
                    <ul className="media-list">
                      {g.manuals.map((m) => (
                        <li key={m.id} className="media-row">
                          <PdfGlyph />
                          <div className="media-row__main">
                            <a className="media-row__title" href={api.mediaFileUrl(m)} target="_blank" rel="noopener">
                              {m.title}
                            </a>
                            <span className="media-row__meta">
                              {m.original_name}
                              <span aria-hidden="true"> · </span>
                              {bytesLabel(m.size_bytes)}
                              <span aria-hidden="true"> · </span>
                              <time dateTime={m.created_at} title={m.created_at}>
                                {formatAgo(m.created_at)}
                              </time>
                            </span>
                          </div>
                          {!readOnly && <MediaActions item={m} onRenamed={renamed} onDeleted={deleted} />}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
