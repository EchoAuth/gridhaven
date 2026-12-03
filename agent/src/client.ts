import { VERSION } from "./version.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    public detail: string,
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
export interface ReportBody {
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
}

export type FetchFn = typeof fetch;

export class Client {
  constructor(
    private url: string,
    private fetchFn: FetchFn = fetch,
  ) {}

  private async post<T>(path: string, bearer: string, body: unknown): Promise<T> {
    const payload = JSON.stringify(body);
    if (Buffer.byteLength(payload) > 64 * 1024) throw new Error("request body exceeds 64 KiB");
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
      throw new HttpError(res.status, detail);
    }
    return json as T;
  }

  enroll(token: string, body: EnrollBody): Promise<EnrollResult> {
    return this.post("/api/agent/enroll", token, body);
  }
  enrollKey(key: string, body: EnrollBody): Promise<EnrollResult> {
    return this.post("/api/agent/enroll-key", key, body);
  }
  report(token: string, body: ReportBody): Promise<{ next_in_s: number }> {
    return this.post("/api/agent/report", token, body);
  }
}
