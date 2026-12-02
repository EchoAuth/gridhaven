import { useCallback, useEffect, useState } from "react";
import { Link, useInRouterContext } from "react-router";
import { api } from "../api/client";
import type { MediaFile } from "../api/types";
import { formatAgo } from "../canvas/relativeTime";
import { bytesLabel } from "../ops/opsFormat";
import MediaActions from "./MediaActions";
import { mediaErrorMessage } from "./mediaErrors";
import MediaUpload from "./MediaUpload";
import PdfGlyph from "./PdfGlyph";
import "./media.css";

const STRIP = 6;

type Phase = { status: "loading" } | { status: "error"; message: string } | { status: "ready" };

/** The device drawer's Media section: a thumbnail strip, the manuals and an upload form. */
export default function MediaSection({ nodeId, readOnly }: { nodeId: number; readOnly: boolean }) {
  const inRouter = useInRouterContext();
  const [items, setItems] = useState<MediaFile[]>([]);
  const [phase, setPhase] = useState<Phase>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api.listMedia({ node_id: nodeId }))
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
  }, [nodeId, version]);

  const retry = () => {
    setPhase({ status: "loading" });
    setVersion((v) => v + 1);
  };
  const renamed = useCallback((m: MediaFile) => setItems((p) => p.map((i) => (i.id === m.id ? m : i))), []);
  const deleted = useCallback((id: number) => setItems((p) => p.filter((i) => i.id !== id)), []);
  const uploaded = (m: MediaFile): boolean => {
    const dup = items.some((i) => i.id === m.id);
    if (!dup) setItems((p) => [m, ...p]);
    return dup;
  };

  const photos = items.filter((i) => i.kind === "photo");
  const manuals = items.filter((i) => i.kind === "manual");
  const more = photos.length - STRIP;
  const to = `/media?node=${nodeId}`;
  const ready = phase.status === "ready";

  return (
    <section className="drawer__section media-drawer" aria-labelledby={`media-${nodeId}`}>
      <h4 className="drawer__h" id={`media-${nodeId}`}>
        {ready ? `Media (${items.length})` : "Media"}
      </h4>

      {phase.status === "loading" && (
        <>
          <div className="media-strip" aria-hidden="true">
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className="media-strip__skel" />
            ))}
          </div>
          <div role="status" className="sr-only">
            Loading media
          </div>
        </>
      )}

      {phase.status === "error" && (
        <div role="alert" className="media-inline-err">
          <p>{phase.message}</p>
          <button type="button" className="btn btn--secondary" onClick={retry}>
            Retry
          </button>
        </div>
      )}

      {ready && items.length === 0 && <p className="media-hint">No photos or manuals for this device</p>}

      {ready && photos.length > 0 && (
        <div className="media-strip">
          {photos.slice(0, STRIP).map((m) => (
            <a key={m.id} className="media-strip__item" href={api.mediaFileUrl(m)} target="_blank" rel="noopener">
              <img src={api.mediaFileUrl(m)} alt={m.title} loading="lazy" />
            </a>
          ))}
          {more > 0 &&
            (inRouter && !readOnly ? (
              <Link className="media-strip__more" to={to}>
                +{more} more
              </Link>
            ) : (
              <span className="media-strip__more">+{more} more</span>
            ))}
        </div>
      )}

      {ready && !readOnly && photos.length > 0 && (
        <ul className="media-list media-list--compact">
          {photos.slice(0, STRIP).map((m) => (
            <li key={m.id} className="media-row">
              <div className="media-row__main">
                <span className="media-row__title">{m.title}</span>
                <span className="media-row__meta">
                  <span className="media-num">{bytesLabel(m.size_bytes)}</span>
                </span>
              </div>
              <MediaActions item={m} onRenamed={renamed} onDeleted={deleted} />
            </li>
          ))}
        </ul>
      )}

      {ready && manuals.length > 0 && (
        <ul className="media-list media-list--compact">
          {manuals.map((m) => (
            <li key={m.id} className="media-row">
              <PdfGlyph />
              <div className="media-row__main">
                <a className="media-row__title" href={api.mediaFileUrl(m)} target="_blank" rel="noopener">
                  {m.title}
                </a>
                <span className="media-row__meta">
                  <span className="media-num">{bytesLabel(m.size_bytes)}</span>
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

      {!readOnly && <MediaUpload nodeId={nodeId} onUploaded={uploaded} />}
    </section>
  );
}
