import "./alerts.css";

interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Accessible name, e.g. "Alerts for nas-01 TCP". */
  label: string;
  size?: "small";
  disabled?: boolean;
  busy?: boolean;
  /** Visible text; defaults to On / Off so state never relies on colour alone. */
  text?: string;
}

export default function AlertSwitch({ checked, onChange, label, size, disabled, busy, text }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={`al-switch${size === "small" ? " al-switch--small" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="al-switch__track" aria-hidden="true" />
      <span className="al-switch__text">{text ?? (checked ? "On" : "Off")}</span>
    </button>
  );
}
