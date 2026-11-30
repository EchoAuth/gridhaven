import { useId, useRef, useState, type DragEvent } from "react";
import type { ImportFormat } from "../api/types";
import {
  MAX_BYTES,
  SAMPLE_CSV,
  SAMPLE_JSON,
  byteSize,
  detectFormat,
  formatBytes,
} from "./samples";

export interface SourceValue {
  content: string;
  format: ImportFormat;
  fileName: string | null;
}

const dataUrl = (type: string, body: string) =>
  `data:${type};charset=utf-8,${encodeURIComponent(body)}`;

export default function ImportSource({
  value,
  onChange,
}: {
  value: SourceValue;
  onChange: (v: SourceValue) => void;
}) {
  const id = useId();
  const [tab, setTab] = useState<"file" | "paste">("file");
  const [manual, setManual] = useState(false);
  const [drag, setDrag] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const size = byteSize(value.content);
  const tooLarge = size > MAX_BYTES;

  async function load(file: File) {
    setFileError(null);
    if (file.size > MAX_BYTES) {
      setFileError(
        `${file.name} is ${formatBytes(file.size)}. The limit is 1 MB.`,
      );
      return;
    }
    const text = await file.text();
    const ext = file.name.toLowerCase().split(".").pop();
    const format: ImportFormat =
      !manual && ext === "csv"
        ? "csv"
        : !manual && ext === "json"
          ? "json"
          : manual
            ? value.format
            : detectFormat(text);
    onChange({ content: text, format, fileName: file.name });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) void load(f);
  }

  function paste(text: string) {
    onChange({
      content: text,
      format: manual ? value.format : detectFormat(text),
      fileName: null,
    });
  }

  return (
    <section className="panel imp-source" aria-labelledby={`${id}-t`}>
      <div className="imp-head">
        <h2 id={`${id}-t`} className="dq__title">
          Source
        </h2>
        <div className="tabs" role="group" aria-label="Source type">
          <button
            type="button"
            className="tabs__tab"
            aria-pressed={tab === "file"}
            onClick={() => setTab("file")}
          >
            Upload file
          </button>
          <button
            type="button"
            className="tabs__tab"
            aria-pressed={tab === "paste"}
            onClick={() => setTab("paste")}
          >
            Paste
          </button>
        </div>
      </div>

      {tab === "file" ? (
        <div
          className={`imp-drop${drag ? " is-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
        >
          <p>Drop a .csv or .json file here, or</p>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => fileRef.current?.click()}
          >
            Choose file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json"
            aria-label="Import file"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void load(f);
              e.target.value = "";
            }}
          />
        </div>
      ) : (
        <div className="field">
          <label className="field__label" htmlFor={`${id}-paste`}>
            CSV or JSON content
          </label>
          <textarea
            id={`${id}-paste`}
            className="textarea input--mono imp-paste"
            rows={10}
            spellCheck={false}
            value={value.content}
            onChange={(e) => paste(e.target.value)}
            placeholder="label,type,hostname,ip,mac,zone,parent,notes"
          />
        </div>
      )}

      <div className="imp-meta">
        <div className="seg" role="radiogroup" aria-label="Format">
          {(["csv", "json"] as const).map((f) => (
            <label key={f} className="seg__opt">
              <input
                type="radio"
                name={`${id}-fmt`}
                checked={value.format === f}
                onChange={() => {
                  setManual(true);
                  onChange({ ...value, format: f });
                }}
              />
              <span>{f.toUpperCase()}</span>
            </label>
          ))}
        </div>
        {value.content ? (
          <p className="imp-file">
            <span className="mono">{value.fileName ?? "Pasted text"}</span>
            <span className="num dim">{formatBytes(size)}</span>
          </p>
        ) : (
          <p className="dim imp-file">No content yet</p>
        )}
      </div>

      {(fileError || tooLarge) && (
        <p role="alert" className="field__error">
          {fileError ?? `Content is ${formatBytes(size)}. The limit is 1 MB.`}
        </p>
      )}

      {!value.content && (
        <p className="field__hint">
          CSV header:{" "}
          <span className="mono">
            label,type,hostname,ip,mac,zone,parent,notes
          </span>
        </p>
      )}
      <p className="field__hint">
        Download sample{" "}
        <a href={dataUrl("text/csv", SAMPLE_CSV)} download="import-sample.csv">
          CSV
        </a>{" "}
        /{" "}
        <a
          href={dataUrl("application/json", SAMPLE_JSON)}
          download="import-sample.json"
        >
          JSON
        </a>
      </p>
    </section>
  );
}
