import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ApiError, api } from "../api/client";
import type { CanvasSummary } from "../api/types";
import { useBasePath } from "../auth/readOnly";
import { formatAgo, useNow } from "./relativeTime";
import type { Loadable } from "./useCanvasActivity";
import "./mapHeader.css";

export const SCAN_POLL_MS = 2000;
export const SCAN_MAX_MS = 5 * 60 * 1000;

type ScanPhase = "idle" | "scanning" | "failed";

interface Props {
  state: Loadable<CanvasSummary>;
  /** Hides Scan now (share view and read-only mode). */
  readOnly?: boolean;
  onRetry: () => void;
  /** Called when a scan this strip started has finished. */
  onScanned: () => void;
}

function Pill({ tone, children }: { tone?: "ok" | "down" | "muted"; children: React.ReactNode }) {
  return <span className={tone ? `map-header__pill map-header__pill--${tone}` : "map-header__pill"}>{children}</span>;
}

export default function MapHeader({ state, readOnly = false, onRetry, onScanned }: Props) {
  const base = useBasePath();
  const now = useNow(30_000);
  const [phase, setPhase] = useState<ScanPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const aliveRef = useRef(true);
  const timerRef = useRef<number | undefined>(undefined);
  const onScannedRef = useRef(onScanned);
  useEffect(() => {
    onScannedRef.current = onScanned;
  });
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      window.clearTimeout(timerRef.current);
    };
  }, []);

  const finish = useCallback((next: ScanPhase) => {
    if (!aliveRef.current) return;
    setPhase(next);
    if (next === "idle") onScannedRef.current();
  }, []);

  const follow = useCallback(
    async (jobId: number) => {
      const startedAt = Date.now();
      while (aliveRef.current && Date.now() - startedAt < SCAN_MAX_MS) {
        await new Promise<void>((resolve) => {
          timerRef.current = window.setTimeout(resolve, SCAN_POLL_MS);
        });
        if (!aliveRef.current) return;
        try {
          const job = await api.discovery.scans.get(jobId);
          if (job.status !== "queued" && job.status !== "running") {
            finish(job.status === "failed" ? "failed" : "idle");
            return;
          }
        } catch {
          /* a missed poll is retried until the time is up */
        }
      }
      finish("idle");
    },
    [finish],
  );

  const scan = useCallback(
    (cidr: string) => {
      setPhase("scanning");
      setError(null);
      api.discovery.scans
        .create({ cidr })
        .then((job) => {
          if (aliveRef.current) void follow(job.id);
        })
        .catch((e: unknown) => {
          if (!aliveRef.current) return;
          setPhase("failed");
          setError(e instanceof ApiError || e instanceof Error ? e.message : "Scan did not start");
        });
    },
    [follow],
  );

  if (state.status === "loading") {
    return (
      <div className="map-header" role="region" aria-label="Map status" aria-busy="true">
        <span className="map-header__skeleton" style={{ width: 128 }} aria-hidden="true" />
        <span className="map-header__skeleton" style={{ width: 64 }} aria-hidden="true" />
        <span className="map-header__skeleton" style={{ width: 72 }} aria-hidden="true" />
        <span className="map-header__skeleton" style={{ width: 64 }} aria-hidden="true" />
        <span className="sr-only" role="status">
          Loading map status
        </span>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="map-header" role="region" aria-label="Map status">
        <span className="map-header__muted" role="status">
          Status unavailable
        </span>
        <button type="button" className="map-header__btn" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  const s = state.data;
  const scanned = s.last_scan_at ? `Scanned ${formatAgo(s.last_scan_at, now)}` : "Never scanned";
  const absolute = s.last_scan_at ? new Date(s.last_scan_at).toLocaleString() : undefined;

  return (
    <div className="map-header" role="region" aria-label="Map status">
      <span className="map-header__scanned" title={absolute}>
        {scanned}
      </span>
      <Pill tone="ok">
        <span className="map-header__dot map-header__dot--ok" aria-hidden="true" />
        {s.up} up
      </Pill>
      <Pill tone={s.down > 0 ? "down" : "muted"}>
        <span
          className={`map-header__dot ${s.down > 0 ? "map-header__dot--down" : "map-header__dot--none"}`}
          aria-hidden="true"
        />
        {s.down} down
      </Pill>
      <Pill>
        {s.links} {s.links === 1 ? "link" : "links"}
      </Pill>
      <span className="map-header__spacer" />
      {error && (
        <span className="map-header__error" role="alert">
          {error}
        </span>
      )}
      {phase === "failed" && !error && (
        <span className="map-header__error" role="alert">
          Scan failed
        </span>
      )}
      {!readOnly &&
        (s.last_scan_cidr ? (
          <button
            type="button"
            className="map-header__btn"
            disabled={phase === "scanning"}
            onClick={() => scan(s.last_scan_cidr!)}
          >
            {phase === "scanning" ? "Scanning…" : "Scan now"}
          </button>
        ) : (
          <Link to={`${base}/discovery`} className="map-header__btn">
            Scan now
          </Link>
        ))}
      {phase === "scanning" && (
        <span className="sr-only" role="status">
          Scan running
        </span>
      )}
    </div>
  );
}
