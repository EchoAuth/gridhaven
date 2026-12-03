import type { Metrics } from "./collect.js";
import type { ExtraFields } from "./extras/index.js";
import { VERSION } from "./version.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    public detail: string,
    public retryAfter?: string,
  ) {
    super(`HTTP ${status}: ${detail}`);
  }
}

export interface EnrollBody {
  agent_uid: string;
  name?: string;
  hostname: string;
  os: string;
  kernel: string;
  version: string;
  interval_s: number;
  machine_id?: string;
  tags: string[];
}
export interface EnrollResult {
  agent_id: number | string;
  node_id: number | string;
  interval_s: number;
  server_time: string;
  agent_uid?: string;
  token?: string;
  cloned?: boolean;
}
export interface ReportBody extends ExtraFields {
  agent_uid: string;
  sent_at: string;
  version: string;
  uptime_s: number;
  cpu_pct: number;
  load1: number;
  mem_pct: number;
  swap_pct: number;
  disks: { mount: string; used_bytes: number; total_bytes: number }[];
  net_rx_bps: number;
  net_tx_bps: number;
  public_ip: string | null;
  backlog?: BacklogSample[];
  errors?: string[];
  self_update?: boolean;
}
/** A buffered sample: the metrics plus the time they were taken. */
export type BacklogSample = Metrics & { sent_at: string };

export interface ReportResult {
  next_in_s: number;
  latest_version?: string | null;
  update?: { version: string; url: string; sha256: string } | null;
}

const MAX_DOWNLOAD = 20 * 1024 * 1024;

export type FetchFn = typeof fetch;

export class Client {
  constructor(
    private url: string,
    private fetchFn: FetchFn = fetch,
    private onServerDate?: (date: string) => void,
  ) {}

  private noteDate(res: Response): void {
    const date = res.headers.get("date");
    if (date) this.onServerDate?.(date);
  }

  /** GET /api/health; resolves when the server answers 2xx. */
  async ping(): Promise<void> {
    const res = await this.fetchFn(`${this.url}/api/health`, {
      headers: { "User-Agent": `gridhaven-agent/${VERSION}` },
      signal: AbortSignal.timeout(10_000),
    });
    this.noteDate(res);
    await res.text();
    if (!res.ok) throw new HttpError(res.status, "health check failed");
  }

  private async post<T>(path: string, bearer: string, body: unknown): Promise<T> {
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 64 * 1024) throw new HttpError(413, "request body exceeds 64 KiB");
    const res = await this.fetchFn(`${this.url}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": `gridhaven-agent/${VERSION}`,
      },
      body: payload,
      signal: AbortSignal.timeout(10_000),
    });
    this.noteDate(res);
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!res.ok) {
      let detail = text.slice(0, 200);
      if (json && typeof json === "object" && "detail" in json) {
        const d = (json as { detail: unknown }).detail;
        detail = typeof d === "string" ? d : JSON.stringify(d);
      }
      throw new HttpError(res.status, detail, res.headers.get("retry-after") ?? undefined);
    }
    return json as T;
  }

  enroll(token: string, body: EnrollBody): Promise<EnrollResult> {
    return this.post("/api/agent/enroll", token, body);
  }
  enrollKey(key: string, body: EnrollBody): Promise<EnrollResult> {
    return this.post("/api/agent/enroll-key", key, body);
  }
  report(token: string, body: ReportBody): Promise<ReportResult> {
    return this.post("/api/agent/report", token, body);
  }

  /** GET a bundle (no auth header); `url` may be relative to the base URL. Capped at 20 MB. */
  async download(url: string): Promise<Uint8Array> {
    const target = url.startsWith("/") ? `${this.url}${url}` : new URL(url, `${this.url}/`).toString();
    const res = await this.fetchFn(target, {
      headers: { "User-Agent": `gridhaven-agent/${VERSION}` },
      signal: AbortSignal.timeout(60_000),
    });
    this.noteDate(res);
    if (!res.ok) {
      await res.text();
      throw new HttpError(res.status, "download failed");
    }
    const declared = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > MAX_DOWNLOAD) {
      await res.body?.cancel();
      throw new Error(`download exceeds ${MAX_DOWNLOAD / (1024 * 1024)} MB`);
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_DOWNLOAD) {
          await reader.cancel();
          throw new Error(`download exceeds ${MAX_DOWNLOAD / (1024 * 1024)} MB`);
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks);
  }
}
