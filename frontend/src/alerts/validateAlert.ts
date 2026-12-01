export interface AlertDraft {
  enabled: boolean;
  threshold: string;
  /** Minutes, as typed. */
  cooldown_min: string;
  quiet_start: string;
  quiet_end: string;
}

export type AlertField = "threshold" | "cooldown" | "quiet";
export type AlertErrors = Partial<Record<AlertField, string>>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validateAlert(d: AlertDraft): AlertErrors {
  const e: AlertErrors = {};
  const t = d.threshold.trim();
  const th = Number(t);
  if (!t || !Number.isInteger(th) || th < 1 || th > 20) e.threshold = "Enter a whole number from 1 to 20.";
  const c = d.cooldown_min.trim();
  const cd = Number(c);
  if (!c || !Number.isFinite(cd) || cd < 0 || cd > 1440 || !Number.isInteger(cd * 60))
    e.cooldown = "Enter 0 to 1440 minutes.";
  const qs = d.quiet_start.trim();
  const qe = d.quiet_end.trim();
  if (Boolean(qs) !== Boolean(qe)) e.quiet = "Set both quiet times, or neither.";
  else if (qs && (!TIME.test(qs) || !TIME.test(qe))) e.quiet = "Use HH:MM for quiet times.";
  return e;
}
