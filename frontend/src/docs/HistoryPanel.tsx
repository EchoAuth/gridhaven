import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../api/client";
import type { PageRead, RevisionRead, RevisionSummary } from "../api/types";
import { lineDiff } from "./diff";
import { relativeTime } from "./PageList";

interface Props {
  page: PageRead;
  dirty: boolean;
  onRestored: (p: PageRead) => void;
  /** Called when the server reports a stale base_rev (409). */
  /** Reports the revision currently selected in the list. */
  onSelect?: (rev: number) => void;
  onConflict?: (currentRev: number) => void;
}

const MARK = { same: " ", add: "+", del: "-" } as const;

export default function HistoryPanel({
  page,
  dirty,
  onRestored,
  onConflict,
  onSelect,
}: Props) {
  type Res<T> = { key: string; data?: T; error?: string };
  const [listRes, setListRes] = useState<Res<RevisionSummary[]> | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [detailRes, setDetailRes] = useState<Res<RevisionRead> | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [listTry, setListTry] = useState(0);
  const [detailTry, setDetailTry] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const listKey = `${page.id}:${page.rev}:${listTry}`;
  const listCur = listRes?.key === listKey ? listRes : null;
  const revs = listCur?.data ?? null;
  const listError = listCur?.error ?? null;
  const selected =
    revs === null
      ? null
      : picked !== null && revs.some((x) => x.rev === picked)
        ? picked
        : ((revs.find((x) => x.rev !== page.rev) ?? revs[0])?.rev ?? null);

  useEffect(() => {
    let live = true;
    api.pages
      .revisions(page.id)
      .then((data) => live && setListRes({ key: listKey, data }))
      .catch(
        (e: unknown) =>
          live &&
          setListRes({ key: listKey, error: e instanceof Error ? e.message : "Could not load revisions" }),
      );
    return () => {
      live = false;
    };
  }, [page.id, listKey]);

  const needDetail = selected !== null && selected !== page.rev;
  const detailKey = `${page.id}:${selected}:${detailTry}`;
  const detailCur = detailRes?.key === detailKey ? detailRes : null;
  const detail = needDetail ? (detailCur?.data ?? null) : null;
  const detailError = needDetail ? (detailCur?.error ?? null) : null;

  useEffect(() => {
    if (!needDetail || selected === null) return;
    let live = true;
    api.pages
      .revision(page.id, selected)
      .then((data) => live && setDetailRes({ key: detailKey, data }))
      .catch(
        (e: unknown) =>
          live &&
          setDetailRes({ key: detailKey, error: e instanceof Error ? e.message : "Could not load revision" }),
      );
    return () => {
      live = false;
    };
  }, [page.id, selected, needDetail, detailKey]);

  useEffect(() => {
    if (selected !== null) onSelect?.(selected);
  }, [selected, onSelect]);

  const diff = useMemo(
    () => (detail ? lineDiff(detail.body_md, page.body_md) : []),
    [detail, page.body_md],
  );
  const changed = diff.some((l) => l.kind !== "same");

  const onKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (!revs || revs.length === 0) return;
      const i = revs.findIndex((r) => r.rev === selected);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = Math.min(
          revs.length - 1,
          Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)),
        );
        setPicked(revs[n].rev);
      } else if (e.key === "Enter" && i >= 0) {
        e.preventDefault();
        setPicked(revs[i].rev);
      }
    },
    [revs, selected],
  );

  async function restore() {
    if (selected === null || selected === page.rev) return;
    if (
      dirty &&
      !window.confirm(`Discard unsaved changes and restore rev ${selected}?`)
    )
      return;
    setRestoring(true);
    setRestoreError(null);
    try {
      const next = await api.pages.restore(page.id, selected, page.rev);
      onRestored(next);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const cur = (e.body as { current_rev?: unknown } | null)?.current_rev;
        onConflict?.(typeof cur === "number" ? cur : -1);
      } else {
        setRestoreError(e instanceof Error ? e.message : "Restore failed");
      }
    } finally {
      setRestoring(false);
    }
  }

  const isCurrent = selected === page.rev;
  const onlyOne = revs !== null && revs.length <= 1;
  const titleChanged = detail !== null && detail.title !== page.title;

  return (
    <div className="docs-history">
      <div className="docs-history__list">
        {listError ? (
          <div role="alert" className="notice">
            <p>{listError}</p>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setListTry((n) => n + 1)}
            >
              Retry
            </button>
          </div>
        ) : revs === null ? (
          <div
            className="docs-history__skeleton"
            aria-busy="true"
            aria-label="Loading revisions"
          >
            <div className="skeleton-row skeleton-row--sm" />
            <div className="skeleton-row skeleton-row--sm" />
            <div className="skeleton-row skeleton-row--sm" />
          </div>
        ) : (
          <ul
            ref={listRef}
            role="listbox"
            tabIndex={0}
            aria-label="Revisions"
            aria-activedescendant={
              selected !== null ? `rev-opt-${selected}` : undefined
            }
            className="docs-revs"
            onKeyDown={onKey}
          >
            {revs.map((r) => (
              <li
                key={r.rev}
                id={`rev-opt-${r.rev}`}
                role="option"
                aria-selected={r.rev === selected}
                className="docs-rev"
                onClick={() => {
                  setPicked(r.rev);
                  listRef.current?.focus();
                }}
              >
                <span className="docs-rev__head">
                  <span className="num docs-rev__n">rev {r.rev}</span>
                  {r.rev === page.rev && (
                    <span className="docs-rev__tag">current</span>
                  )}
                  <span className="num docs-muted docs-rev__time">
                    {relativeTime(r.created_at)}
                  </span>
                </span>
                <span className="docs-rev__title">{r.title}</span>
                <span className="num docs-muted">{r.size} bytes</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="docs-history__main">
        <div className="docs-history__bar">
          <span className="docs-muted">
            {selected !== null && !isCurrent
              ? `rev ${selected} against saved text`
              : "Diff"}
          </span>
          <span className="docs-editor__spacer" />
          <button
            type="button"
            className="btn btn--primary"
            disabled={selected === null || isCurrent || restoring}
            onClick={() => void restore()}
          >
            {restoring
              ? "Restoring…"
              : selected === null
                ? "Restore"
                : `Restore rev ${selected}`}
          </button>
        </div>
        {restoreError && (
          <p role="alert" className="form-error">
            {restoreError}
          </p>
        )}
        {detailError ? (
          <div role="alert" className="notice">
            <p>{detailError}</p>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setDetailTry((n) => n + 1)}
            >
              Retry
            </button>
          </div>
        ) : onlyOne ? (
          <p className="docs-muted">
            No earlier revisions. Each save adds one.
          </p>
        ) : isCurrent ? (
          <p className="docs-muted">
            This is the current revision. Pick an earlier one to compare.
          </p>
        ) : selected !== null && detail === null ? (
          <div
            className="docs-history__skeleton"
            aria-busy="true"
            aria-label="Loading diff"
          >
            <div className="skeleton-row skeleton-row--sm" />
            <div className="skeleton-row skeleton-row--sm" />
          </div>
        ) : detail ? (
          <>
            {titleChanged && (
              <p className="docs-diff__title">
                <span className="docs-muted">Title</span>{" "}
                <del>{detail.title}</del> <ins>{page.title}</ins>
              </p>
            )}
            {!changed && !titleChanged ? (
              <p className="docs-muted">Same text as the saved page.</p>
            ) : (
              <div
                className="docs-diff"
                role="table"
                aria-label={`Diff of rev ${detail.rev} against saved text`}
              >
                {diff.map((l, i) => (
                  <div
                    key={i}
                    role="row"
                    className={`docs-diff__row docs-diff__row--${l.kind}`}
                    data-kind={l.kind}
                  >
                    <span
                      role="cell"
                      className="docs-diff__no num"
                      aria-hidden="true"
                    >
                      {l.aLine ?? ""}
                    </span>
                    <span
                      role="cell"
                      className="docs-diff__no num"
                      aria-hidden="true"
                    >
                      {l.bLine ?? ""}
                    </span>
                    <span
                      role="cell"
                      className="docs-diff__mark"
                      aria-label={l.kind}
                    >
                      {MARK[l.kind]}
                    </span>
                    <span role="cell" className="docs-diff__text">
                      {l.text}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
