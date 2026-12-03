export interface BackoffOptions {
  baseMs?: number;
  maxMs?: number;
  rand?: () => number;
}

const MIN_DELAY_MS = 1000;
const MAX_RETRY_AFTER_S = 3600;

/** Full jitter: rand() * min(max, base * 2^attempt), never below 1 s. */
export function nextDelayMs(attempt: number, opts: BackoffOptions = {}): number {
  const { baseMs = 5000, maxMs = 300_000, rand = Math.random } = opts;
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.max(MIN_DELAY_MS, Math.round(rand() * ceiling));
}

/** Parse a Retry-After header (seconds or HTTP-date) into milliseconds, capped at 3600 s. */
export function retryAfterMs(header: string | null | undefined, nowMs: number): number | null {
  if (!header) return null;
  const text = header.trim();
  if (!text) return null;
  let seconds: number;
  if (/^\d+(\.\d+)?$/.test(text)) {
    seconds = Number(text);
  } else {
    const at = Date.parse(text);
    if (Number.isNaN(at)) return null;
    seconds = (at - nowMs) / 1000;
  }
  if (!Number.isFinite(seconds)) return null;
  return Math.round(Math.min(MAX_RETRY_AFTER_S, Math.max(0, seconds)) * 1000);
}
