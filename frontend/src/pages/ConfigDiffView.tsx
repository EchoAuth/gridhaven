import { useEffect, useState } from "react";
import { api } from "../api/client";
import { ErrorNotice, Skeleton, useLoad } from "../domains/common";
import Dialog from "../models/Dialog";
import { parseUnifiedDiff, sideBySide, type DiffRow } from "../ops/logFormat";

export type DiffMode = "line" | "side";
export const DIFF_MODE_KEY = "gridhaven.configs.diffMode";

function readMode(): DiffMode {
  try {
    return localStorage.getItem(DIFF_MODE_KEY) === "side" ? "side" : "line";
  } catch {
    return "line";
  }
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.innerWidth < 720);
  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 720);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return narrow;
}

const GLYPH: Record<string, string> = { add: "+", del: "-", context: "", hunk: "" };

function Cell({ row, num }: { row: DiffRow | null; num: "old" | "new" }) {
  if (!row) return <td className="half" data-kind="empty" colSpan={3} />;
  return (
    <>
      <td className="no">{(num === "old" ? row.oldNo : row.newNo) ?? ""}</td>
      <td className="gut" data-kind={row.kind}>
        {GLYPH[row.kind]}
        {row.kind === "add" && <span className="sr-only">added</span>}
        {row.kind === "del" && <span className="sr-only">removed</span>}
      </td>
      <td className="half" data-kind={row.kind}>
        {row.text}
      </td>
    </>
  );
}

export default function ConfigDiffView({ a, b, onClose }: { a: number; b: number; onClose: () => void }) {
  const diff = useLoad(() => api.diffConfigs(a, b), `diff${a}|${b}`);
  const [mode, setMode] = useState<DiffMode>(readMode);
  const narrow = useNarrow();
  const choose = (m: DiffMode) => {
    setMode(m);
    try {
      localStorage.setItem(DIFF_MODE_KEY, m);
    } catch {
      /* storage unavailable */
    }
  };
  const side = mode === "side" && !narrow;
  const s = diff.state;

  return (
    <Dialog title="Compare snapshots" onClose={onClose} wide>
      {s.status === "loading" && <Skeleton label="Loading diff" />}
      {s.status === "error" && <ErrorNotice message={s.message} onRetry={diff.reload} />}
      {s.status === "ready" && (
        <>
          <p className="ops-summary">
            <span className="ops-mono">
              {s.data.a.name} #{s.data.a.id}
            </span>{" "}
            to{" "}
            <span className="ops-mono">
              {s.data.b.name} #{s.data.b.id}
            </span>
          </p>
          {s.data.identical ? (
            <p className="page__lede">These snapshots are identical</p>
          ) : (
            <>
              <div className="ops-bar">
                <p className="ops-summary" aria-label="Changes">
                  +{s.data.added} -{s.data.removed}
                </p>
                {!narrow && (
                  <div className="cfg-tabs" role="group" aria-label="Diff layout">
                    <button type="button" className="ops-toggle" aria-pressed={!side} onClick={() => choose("line")}>
                      Line
                    </button>
                    <button type="button" className="ops-toggle" aria-pressed={side} onClick={() => choose("side")}>
                      Side by side
                    </button>
                  </div>
                )}
              </div>
              <DiffBody text={s.data.diff} side={side} />
            </>
          )}
        </>
      )}
      <div className="mdialog__actions">
        <button type="button" className="btn btn--secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Dialog>
  );
}

function DiffBody({ text, side }: { text: string; side: boolean }) {
  const rows = parseUnifiedDiff(text);
  return (
    <div className="cfg-diff" role="region" aria-label="Diff" tabIndex={0}>
      <table className={side ? "cfg-side" : undefined}>
        <tbody>
          {side
            ? sideBySide(rows).map((p, i) => (
                p.left?.kind === "hunk" ? (
                  <tr key={i} data-kind="hunk">
                    <td colSpan={6}>{p.left.text}</td>
                  </tr>
                ) : (
                  <tr key={i}>
                    <Cell row={p.left} num="old" />
                    <Cell row={p.right} num="new" />
                  </tr>
                )
              ))
            : rows.map((r, i) =>
                r.kind === "hunk" ? (
                  <tr key={i} data-kind="hunk">
                    <td colSpan={4}>{r.text}</td>
                  </tr>
                ) : (
                  <tr key={i} data-kind={r.kind}>
                    <td className="no">{r.oldNo ?? ""}</td>
                    <td className="no">{r.newNo ?? ""}</td>
                    <td className="gut">
                      {GLYPH[r.kind]}
                      {r.kind === "add" && <span className="sr-only">added</span>}
                      {r.kind === "del" && <span className="sr-only">removed</span>}
                    </td>
                    <td>{r.text}</td>
                  </tr>
                ),
              )}
        </tbody>
      </table>
    </div>
  );
}
