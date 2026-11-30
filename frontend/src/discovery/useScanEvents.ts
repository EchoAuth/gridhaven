import { useEffect, useRef, useState } from "react";
import { api, eventsUrl } from "../api/client";
import type { ScanJob, ScanStatus } from "../api/types";

export interface ScanProgressEvent {
  job_id: number;
  progress: number;
  hosts_found: number;
}
export interface ScanFinishedEvent {
  job_id: number;
  status: ScanStatus;
}

export const POLL_MS = 2000;

interface Options {
  onProgress: (ev: ScanProgressEvent) => void;
  onFinished: (ev: ScanFinishedEvent) => void;
  /** Jobs currently running; polled every 2 s while SSE is not connected. */
  runningIds: number[];
  /** Receives each polled job. */
  onPoll?: (job: ScanJob) => void;
}

function parse<T>(e: Event): T | null {
  try {
    return JSON.parse((e as MessageEvent<string>).data) as T;
  } catch {
    return null;
  }
}

/** Live scan progress over SSE, with a polling fallback while the stream is down. */
export function useScanEvents(opts: Options): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource(eventsUrl());
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    source.addEventListener("scan.progress", (e) => {
      const ev = parse<ScanProgressEvent>(e);
      if (ev) optsRef.current.onProgress(ev);
    });
    source.addEventListener("scan.finished", (e) => {
      const ev = parse<ScanFinishedEvent>(e);
      if (ev) optsRef.current.onFinished(ev);
    });
    return () => source.close();
  }, []);

  const key = opts.runningIds.join(",");
  useEffect(() => {
    if (connected || key === "") return;
    let closed = false;
    const timer = window.setInterval(() => {
      for (const id of key.split(",").map(Number)) {
        api.discovery.scans
          .get(id)
          .then((job) => {
            if (closed) return;
            optsRef.current.onPoll?.(job);
            if (job.status !== "running" && job.status !== "queued") {
              optsRef.current.onFinished({ job_id: job.id, status: job.status });
            }
          })
          .catch(() => {});
      }
    }, POLL_MS);
    return () => {
      closed = true;
      window.clearInterval(timer);
    };
  }, [connected, key]);

  return { connected };
}
