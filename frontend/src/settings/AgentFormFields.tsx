import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Canvas } from "../api/types";

export function useCanvases(): Canvas[] {
  const [canvases, setCanvases] = useState<Canvas[]>([]);
  useEffect(() => {
    let live = true;
    api.canvases
      .list()
      .then((c) => {
        if (live && Array.isArray(c)) setCanvases(c);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return canvases;
}

interface Props {
  idPrefix: string;
  name: string;
  canvasId: string;
  tags: string;
  canvases: Canvas[];
  nameError: string | null;
  nameLabel: string;
  onName: (v: string) => void;
  onCanvas: (v: string) => void;
  onTags: (v: string) => void;
}

/** Name, canvas and tags: shared by the Add agent dialog and the enrolment key form. */
export default function AgentFormFields(p: Props) {
  const errId = `${p.idPrefix}-name-err`;
  return (
    <>
      <div className="field">
        <label className="field__label" htmlFor={`${p.idPrefix}-name`}>
          {p.nameLabel}
        </label>
        <input
          id={`${p.idPrefix}-name`}
          className="field__input"
          value={p.name}
          maxLength={80}
          autoComplete="off"
          aria-invalid={p.nameError ? true : undefined}
          aria-describedby={p.nameError ? errId : undefined}
          onChange={(e) => p.onName(e.target.value)}
        />
        {p.nameError && (
          <p id={errId} className="settings__error" role="alert">
            {p.nameError}
          </p>
        )}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${p.idPrefix}-canvas`}>
          Canvas (optional)
        </label>
        <select
          id={`${p.idPrefix}-canvas`}
          className="field__input"
          value={p.canvasId}
          onChange={(e) => p.onCanvas(e.target.value)}
        >
          <option value="">No canvas</option>
          {p.canvases.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${p.idPrefix}-tags`}>
          Tags (comma separated)
        </label>
        <input
          id={`${p.idPrefix}-tags`}
          className="field__input"
          value={p.tags}
          autoComplete="off"
          onChange={(e) => p.onTags(e.target.value)}
        />
      </div>
    </>
  );
}
