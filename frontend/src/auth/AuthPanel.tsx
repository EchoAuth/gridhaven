import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import "../pages/auth.css";

export function AuthPanel({ title, lede, children }: { title: string; lede: string; children: ReactNode }) {
  return (
    <div className="auth-screen">
      <section className="auth-panel" aria-labelledby="auth-title">
        <p className="auth-brand">Gridhaven</p>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-lede">{lede}</p>
        {children}
      </section>
    </div>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | null;
  hint?: string;
}

export const AuthField = forwardRef<HTMLInputElement, FieldProps>(function AuthField(
  { label, error, hint, id, ...rest },
  ref,
) {
  const errId = `${id}-err`;
  const hintId = `${id}-hint`;
  const described = [error ? errId : "", hint ? hintId : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="auth-field">
      <label className="auth-label" htmlFor={id}>
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        className="auth-input"
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        {...rest}
      />
      {hint && !error && (
        <span id={hintId} className="auth-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={errId} className="auth-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
});
