const WINDOW = 5;
const WARN_MS = 30_000;

/** Parse a server timestamp; a value without a zone is taken as UTC. */
export function parseServerTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = /(Z|[+-]\d\d:?\d\d)$/i.test(value) || /GMT|UTC/i.test(value) ? value : `${value}Z`;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** Tracks server minus local clock offset (median of the last 5 observations). */
export class ClockSkew {
  private samples: number[] = [];

  constructor(private nowFn: () => number = Date.now) {}

  get offsetMs(): number {
    if (this.samples.length === 0) return 0;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  }

  /** Record a server timestamp (enrol `server_time` or a `Date` header). Bad values are ignored. */
  observe(serverTime: string | null | undefined, localMs: number = this.nowFn()): void {
    const ms = parseServerTime(serverTime);
    if (ms === null) return;
    this.samples.push(ms - localMs);
    if (this.samples.length > WINDOW) this.samples.shift();
  }

  now(): Date {
    return new Date(this.nowFn() + this.offsetMs);
  }

  skewWarning(): string | null {
    const off = this.offsetMs;
    if (Math.abs(off) <= WARN_MS) return null;
    const s = Math.round(Math.abs(off) / 1000);
    return `local clock is ${s}s ${off > 0 ? "behind" : "ahead of"} the server; timestamps are corrected`;
  }
}
