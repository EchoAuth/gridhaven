import type { CheckKind } from "../api/types";

export interface CheckDraft {
  kind: CheckKind;
  target: string;
  port: string;
  expect_status: string;
  keyword: string;
  interval_s: string;
  timeout_s: string;
}

export type CheckField = keyof CheckDraft;
export type CheckErrors = Partial<Record<CheckField, string>>;

const isInt = (v: string) => /^\d+$/.test(v.trim());

/** Mirrors the server rules; returns a field -> message map (empty when valid). */
export function validateCheck(d: CheckDraft): CheckErrors {
  const e: CheckErrors = {};
  const target = d.target.trim();
  if (!target) e.target = "Target is required.";
  else if (d.kind === "http" && !/^https?:\/\/\S+/i.test(target))
    e.target = "HTTP target must start with http:// or https://.";

  if (d.kind === "tcp") {
    if (!d.port.trim()) e.port = "Port is required for TCP checks.";
    else if (!isInt(d.port) || +d.port < 1 || +d.port > 65535)
      e.port = "Port must be between 1 and 65535.";
  } else if (d.port.trim()) {
    e.port = "Port only applies to TCP checks.";
  }

  if (d.kind === "http") {
    if (
      d.expect_status.trim() &&
      (!isInt(d.expect_status) ||
        +d.expect_status < 100 ||
        +d.expect_status > 599)
    )
      e.expect_status = "Expected status must be between 100 and 599.";
  } else {
    if (d.expect_status.trim())
      e.expect_status = "Expected status only applies to HTTP checks.";
    if (d.keyword.trim()) e.keyword = "Keyword only applies to HTTP checks.";
  }

  let interval: number | null = null;
  if (!isInt(d.interval_s) || +d.interval_s < 10 || +d.interval_s > 86400)
    e.interval_s = "Interval must be 10 to 86400 seconds.";
  else interval = +d.interval_s;

  if (!isInt(d.timeout_s) || +d.timeout_s < 1 || +d.timeout_s > 60)
    e.timeout_s = "Timeout must be 1 to 60 seconds.";
  else if (interval !== null && +d.timeout_s >= interval)
    e.timeout_s = "Timeout must be shorter than the interval.";
  return e;
}
