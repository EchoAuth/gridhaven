import { useState } from "react";
import type { ScanJob, ScanStatus } from "../api/types";

const STATUS_TEXT: Record<ScanStatus, string> = {
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

export type JobsLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; jobs: ScanJob[] };

function started(job: ScanJob): string {
  const at = job.started_at ?? job.created_at;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { dateStyle: "short", timeStyle: "short" });
}

export default function ScanList({
  load,
  onRetry,
  onCancel,
  onDelete,
  reviewId,
  onReview,
  error,
}: {
  load: JobsLoad;
  onRetry: () => void;
  onCancel: (id: number) => void;
  onDelete: (id: number) => void;
  reviewId: number | null;
  onReview: (id: number) => void;
  error?: string | null;
}) {
  const [confirming, setConfirming] = useState<number | null>(null);

  return (
    <section className="jobs" aria-labelledby="jobs-title">
      <h2 id="jobs-title" className="dq__title">
        Recent scans
      </h2>

      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}

      {load.status === "loading" && (
        <div role="status" aria-label="Loading scans" className="skeleton-list">
          <span className="sr-only">Loading scans</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton-row skeleton-row--sm" aria-hidden="true" />
          ))}
        </div>
      )}

      {load.status === "error" && (
        <div role="alert" className="notice">
          <p>{load.message}</p>
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}

      {load.status === "ready" && load.jobs.length === 0 && (
        <div className="empty">
          <p className="page__lede">
            No scans yet. Enter a subnet like 192.168.1.0/24 to find devices on your network.
          </p>
        </div>
      )}

      {load.status === "ready" && load.jobs.length > 0 && (
        <ul className="joblist">
          {load.jobs.map((j) => {
            const active = j.status === "running" || j.status === "queued";
            const pct = Math.round(j.progress * 100);
            return (
              <li key={j.id} className="job" data-active={reviewId === j.id || undefined}>
                <div className="job__top">
                  <span className="job__cidr mono">{j.cidr}</span>
                  <span className="job__method">{j.method}</span>
                  <span className="job__status">
                    <span className={`dot dot--${j.status}`} aria-hidden="true" />
                    {STATUS_TEXT[j.status]}
                  </span>
                </div>
                {j.status === "running" && (
                  <div className="progress">
                    <div
                      className="progress__track"
                      role="progressbar"
                      aria-label={`Progress for ${j.cidr}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div className="progress__fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="num progress__pct">{pct}%</span>
                  </div>
                )}
                <p className="job__meta">
                  <span className="num">{j.hosts_found}</span> {j.hosts_found === 1 ? "host" : "hosts"}{" "}
                  {active ? "found so far" : "found"}
                  {started(j) && (
                    <>
                      {" "}
                      <span aria-hidden="true">/</span> <span className="num">{started(j)}</span>
                    </>
                  )}
                </p>
                {j.status === "failed" && j.error && <p className="field__error">{j.error}</p>}
                <div className="job__actions">
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    aria-label={`Review hosts from ${j.cidr}`}
                    aria-pressed={reviewId === j.id}
                    onClick={() => onReview(j.id)}
                  >
                    Review
                  </button>
                  {j.status === "running" || j.status === "queued" ? (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      aria-label={`Cancel scan of ${j.cidr}`}
                      onClick={() => onCancel(j.id)}
                    >
                      Cancel
                    </button>
                  ) : confirming === j.id ? (
                    <>
                      <span className="job__confirm">Delete this scan?</span>
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        aria-label={`Confirm delete of scan ${j.cidr}`}
                        onClick={() => {
                          setConfirming(null);
                          onDelete(j.id);
                        }}
                      >
                        Delete
                      </button>
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setConfirming(null)}>
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      aria-label={`Delete scan ${j.cidr}`}
                      onClick={() => setConfirming(j.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
