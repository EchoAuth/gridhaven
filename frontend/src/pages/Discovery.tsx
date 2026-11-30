import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { ApiError, api } from "../api/client";
import type { ScanJob } from "../api/types";
import ReviewQueue from "../discovery/ReviewQueue";
import ScanForm from "../discovery/ScanForm";
import ScanList, { type JobsLoad } from "../discovery/ScanList";
import { useScanEvents } from "../discovery/useScanEvents";
import "../canvas/editor.css";
import "./pages.css";
import "../discovery/discovery.css";

const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

const isActive = (j: ScanJob) => j.status === "running" || j.status === "queued";

export default function Discovery() {
  const [jobs, setJobs] = useState<JobsLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [reviewId, setReviewId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [jobError, setJobError] = useState<string | null>(null);
  const cidrRef = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const focusToken = (location.state as { focusScan?: number } | null)?.focusScan;

  useEffect(() => {
    if (focusToken) cidrRef.current?.focus();
  }, [focusToken]);

  const fetchJobs = useCallback(() => {
    return api.discovery.scans
      .list()
      .then((list) => setJobs({ status: "ready", jobs: list }))
      .catch((e: unknown) => setJobs({ status: "error", message: messageOf(e) }));
  }, []);

  useEffect(() => {
    let live = true;
    api.discovery.scans
      .list()
      .then((list) => live && setJobs({ status: "ready", jobs: list }))
      .catch((e: unknown) => live && setJobs({ status: "error", message: messageOf(e) }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const patchJob = useCallback((id: number, patch: Partial<ScanJob>) => {
    setJobs((s) =>
      s.status === "ready" ? { status: "ready", jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) } : s,
    );
  }, []);

  const runningIds = jobs.status === "ready" ? jobs.jobs.filter(isActive).map((j) => j.id) : [];

  useScanEvents({
    runningIds,
    onProgress: (ev) => patchJob(ev.job_id, { progress: ev.progress, hosts_found: ev.hosts_found }),
    onFinished: () => {
      void fetchJobs();
      setRefreshKey((n) => n + 1);
    },
    onPoll: (job) => patchJob(job.id, job),
  });

  function retryJobs() {
    setJobs({ status: "loading" });
    setAttempt((n) => n + 1);
  }

  async function act(work: () => Promise<unknown>) {
    setJobError(null);
    try {
      await work();
    } catch (e) {
      setJobError(messageOf(e));
    }
    await fetchJobs();
  }

  return (
    <div className="discovery">
      <h2 className="sr-only">Discovery</h2>
      <div className="discovery__side">
        <section className="panel" aria-labelledby="scan-title">
          <h2 id="scan-title" className="dq__title">
            New scan
          </h2>
          <ScanForm
            cidrRef={cidrRef}
            onCreated={(job) => {
              setJobError(null);
              setJobs((s) => (s.status === "ready" ? { status: "ready", jobs: [job, ...s.jobs] } : s));
              void fetchJobs();
            }}
          />
        </section>
        <ScanList
          load={jobs}
          error={jobError}
          onRetry={retryJobs}
          reviewId={reviewId}
          onReview={(id) => setReviewId((cur) => (cur === id ? null : id))}
          onCancel={(id) => void act(() => api.discovery.scans.cancel(id))}
          onDelete={(id) =>
            void act(async () => {
              await api.discovery.scans.remove(id);
              setReviewId((cur) => (cur === id ? null : cur));
            })
          }
        />
      </div>
      <div className="discovery__main">
        <ReviewQueue jobId={reviewId} onClearJob={() => setReviewId(null)} refreshKey={refreshKey} />
      </div>
    </div>
  );
}
