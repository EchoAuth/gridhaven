import type { ReactNode } from "react";
import type { Node } from "../api/types";

/** A labelled control with its own inline error and optional hint. */
export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="mdialog__field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="ops-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} role="alert" className="ops-field-error">
          {error}
        </p>
      )}
    </div>
  );
}

export const describedBy = (id: string, error?: string, hint?: string) =>
  [error ? `${id}-err` : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined;

export function DeviceSelect({
  id,
  nodes,
  value,
  onChange,
  disabled,
  error,
}: {
  id: string;
  nodes: Node[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const hint = nodes.length === 0 ? "This canvas has no devices yet. Add one on the canvas first." : undefined;
  return (
    <Field id={id} label="Device" error={error} hint={hint}>
      <select
        id={id}
        className="mdialog__input"
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Select a device</option>
        {nodes.map((n) => (
          <option key={n.id} value={String(n.id)}>
            {n.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Reads a required integer-or-blank field with a minimum and optional maximum. */
export function rangeError(
  label: string,
  value: number | null | "invalid",
  min: number,
  max?: number,
  required = false,
): string | undefined {
  if (value === "invalid") return `${label} must be a number`;
  if (value === null) return required ? `${label} is required` : undefined;
  if (value < min || (max !== undefined && value > max))
    return max !== undefined ? `${label} must be between ${min} and ${max}` : `${label} must be ${min} or more`;
  return undefined;
}
