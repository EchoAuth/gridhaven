import { utilLevel, utilPercent } from "./ipFormat";

/** Utilisation as a bar plus its percentage in text, so colour is never the only signal. */
export default function UtilBar({ value }: { value: number }) {
  const pct = utilPercent(value);
  return (
    <span className="ip-util" data-level={utilLevel(value)}>
      <span className="ip-util__track" aria-hidden="true">
        <span className="ip-util__fill" style={{ width: pct }} />
      </span>
      <span className="ip-util__text num">{pct}</span>
    </span>
  );
}
