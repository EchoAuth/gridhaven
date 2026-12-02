import type { OpsTone } from "./opsFormat";

/** A status as dot plus text, so state never relies on colour alone. */
export default function StateChip({ label, tone }: { label: string; tone: OpsTone }) {
  return (
    <span className="ops-chip" data-tone={tone}>
      <span className="ops-chip__dot" aria-hidden="true" />
      {label}
    </span>
  );
}
