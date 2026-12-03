import { useEffect, useId, useRef, useState } from "react";

interface Props {
  label: string;
  value: string;
  multiline?: boolean;
}

type Feedback = "idle" | "copied" | "manual";

export default function CopyField({ label, value, multiline = false }: Props) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("copied");
      timer.current = setTimeout(() => setFeedback("idle"), 2000);
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setFeedback("manual");
    }
  };

  return (
    <div className="copyfield">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="copyfield__row">
        {multiline ? (
          <textarea
            id={id}
            ref={inputRef}
            className="field__input mono copyfield__multi"
            readOnly
            rows={value.split("\n").filter(Boolean).length || 1}
            wrap="off"
            value={value}
            onFocus={(e) => e.currentTarget.select()}
          />
        ) : (
          <input
            id={id}
            ref={inputRef}
            className="field__input mono"
            readOnly
            value={value}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        <button type="button" className="btn btn--secondary" onClick={copy}>
          {feedback === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="muted small" aria-live="polite">
        {feedback === "manual" ? "Press Ctrl+C to copy" : feedback === "copied" ? "Copied to clipboard" : ""}
      </p>
    </div>
  );
}
