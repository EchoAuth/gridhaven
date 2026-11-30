import { useId } from "react";
import type { Canvas, ImportMode } from "../api/types";

export interface Options {
  canvasId: number | null;
  mode: ImportMode;
  createZones: boolean;
}

export default function ImportOptions({
  canvases,
  value,
  onChange,
}: {
  canvases: Canvas[];
  value: Options;
  onChange: (v: Options) => void;
}) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`} className="dq__title">
        Options
      </h2>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-canvas`}>
          Target canvas
        </label>
        <select
          id={`${id}-canvas`}
          className="select"
          value={value.canvasId ?? ""}
          onChange={(e) =>
            onChange({ ...value, canvasId: Number(e.target.value) })
          }
        >
          {canvases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="imp-radios">
        <legend className="field__label">Existing devices</legend>
        {(
          [
            ["skip", "Skip existing"],
            ["update", "Update existing"],
          ] as const
        ).map(([m, label]) => (
          <label key={m} className="imp-check">
            <input
              type="radio"
              name={`${id}-mode`}
              checked={value.mode === m}
              onChange={() => onChange({ ...value, mode: m })}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="imp-check">
        <input
          type="checkbox"
          checked={value.createZones}
          onChange={(e) =>
            onChange({ ...value, createZones: e.target.checked })
          }
        />
        Create missing zones
      </label>
    </section>
  );
}
