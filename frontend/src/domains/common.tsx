import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ApiError, api } from "../api/client";
import type { Canvas } from "../api/types";
import Dialog from "../models/Dialog";

export const messageOf = (e: unknown) =>
  e instanceof ApiError || e instanceof Error ? e.message : "Request failed";

export type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string; notFound?: boolean }
  | { status: "ready"; data: T };

/** Loads `fn` whenever `key` changes or `reload` is called. A null `fn` stays idle (loading). */
export function useLoad<T>(fn: (() => Promise<T>) | null, key: string) {
  const [result, setResult] = useState<{
    key: string;
    data?: T;
    error?: string;
    notFound?: boolean;
  } | null>(null);
  const [version, setVersion] = useState(0);
  const fnRef = useRef(fn);
  const full = `${key}|${version}`;
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    if (!fnRef.current) return;
    let live = true;
    Promise.resolve(fnRef.current())
      .then((data) => live && setResult({ key: full, data }))
      .catch(
        (e: unknown) =>
          live &&
          setResult({
            key: full,
            error: messageOf(e),
            notFound: e instanceof ApiError && e.status === 404,
          }),
      );
    return () => {
      live = false;
    };
  }, [full]);
  const state: Load<T> =
    !fn || !result || result.key !== full
      ? { status: "loading" }
      : result.error !== undefined
        ? { status: "error", message: result.error, notFound: result.notFound }
        : { status: "ready", data: result.data as T };
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { state, reload };
}

export function useCanvases() {
  const { state, reload } = useLoad(
    () => Promise.resolve(api.canvases.list()),
    "canvases",
  );
  const list: Canvas[] =
    state.status === "ready" && Array.isArray(state.data) ? state.data : [];
  return { state, list, retry: reload };
}

export function Skeleton({ label }: { label: string }) {
  return (
    <>
      <div className="rk-skeletons" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} className="rk-skel dm-skel" />
        ))}
      </div>
      <div role="status" className="sr-only">
        {label}
      </div>
    </>
  );
}

export function ErrorNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="notice">
      <p>{message}</p>
      <button type="button" className="btn btn--secondary" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

export function Banner({ message }: { message: string | null }) {
  return message ? (
    <div role="alert" className="notice">
      <p>{message}</p>
    </div>
  ) : null;
}

export function Confirm({
  title,
  children,
  action,
  onCancel,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  action: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog title={title} onClose={onCancel}>
      <p className="page__lede">{children}</p>
      <div className="mdialog__actions">
        <button type="button" className="btn btn--secondary" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary" onClick={onConfirm}>
          {action}
        </button>
      </div>
    </Dialog>
  );
}

export function Scroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="dm-scroll" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export function CanvasSelect({
  list,
  value,
  onChange,
}: {
  list: Canvas[];
  value: number | null;
  onChange: (id: string) => void;
}) {
  if (list.length === 0) return null;
  return (
    <label className="rk-field">
      <span className="sr-only">Canvas</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {list.map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
