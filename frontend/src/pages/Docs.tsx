import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useBlocker, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiError, api } from "../api/client";
import type { PageRead, PageSummary } from "../api/types";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import PageList from "../docs/PageList";
import NewPageForm from "../docs/NewPageForm";
import PageEditor from "../docs/PageEditor";
import "../docs/docs.css";

type ListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; pages: PageSummary[] };

type PageResult =
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; page: PageRead };
type PageState = PageResult | { status: "loading" };
type Fetched = { slug: string; token: number; result: PageResult };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Request failed");

export default function Docs() {
  const { slug } = useParams();
  const readOnly = useReadOnly();
  const base = useBasePath();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const filter = params.get("q") ?? "";
  const setFilter = useCallback(
    (v: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (v) next.set("q", v);
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const navState = location.state as { focusSearch?: number; newPage?: number } | null;
  const focusToken = navState?.focusSearch;
  const newToken = navState?.newPage;
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [listTry, setListTry] = useState(0);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [pageTry, setPageTry] = useState(0);
  const [creating, setCreating] = useState<{ title: string; slug: string } | null>(null);
  useEffect(() => {
    if (focusToken) searchRef.current?.focus();
  }, [focusToken]);
  const [seenNew, setSeenNew] = useState<number | undefined>(undefined);
  if (newToken !== seenNew) {
    setSeenNew(newToken);
    if (newToken && !readOnly) setCreating({ title: "", slug: "" });
  }
  const dirtyRef = useRef(false);
  const onDirtyChange = useCallback((d: boolean) => {
    dirtyRef.current = d;
  }, []);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      () => {
        api.pages
          .list(filter.trim() || undefined)
          .then((pages) => live && setList({ status: "ready", pages }))
          .catch((e: unknown) => live && setList({ status: "error", message: messageOf(e) }));
      },
      filter ? 200 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [filter, listTry]);

  const reloadList = useCallback(() => setListTry((n) => n + 1), []);

  useEffect(() => {
    if (!slug) return;
    let live = true;
    const put = (result: PageResult) => live && setFetched({ slug, token: pageTry, result });
    api.pages
      .getBySlug(slug)
      .then((page) => put({ status: "ready", page }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) put({ status: "missing" });
        else put({ status: "error", message: messageOf(e) });
      });
    return () => {
      live = false;
    };
  }, [slug, pageTry]);

  const pageState: PageState =
    fetched && fetched.slug === slug && fetched.token === pageTry
      ? fetched.result
      : { status: "loading" };

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  const blocker = useBlocker(() => !readOnly && dirtyRef.current);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Discard unsaved changes to this page?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  const onSaved = useCallback(
    (page: PageRead) => {
      setFetched({ slug: page.slug, token: pageTry, result: { status: "ready", page } });
      reloadList();
    },
    [reloadList, pageTry],
  );
  const onDeleted = useCallback(() => {
    reloadList();
    void navigate(`${base}/docs`);
  }, [navigate, base, reloadList]);
  const onMissing = useCallback(
    (s: string, label: string) => {
      if (!readOnly) setCreating({ title: label, slug: s });
    },
    [readOnly],
  );
  const onCreated = useCallback(
    (page: PageRead) => {
      setCreating(null);
      reloadList();
      void navigate(`${base}/docs/${page.slug}`);
    },
    [navigate, base, reloadList],
  );

  const showRight = !!slug || (!readOnly && creating !== null);

  return (
    <section
      className={`docs${showRight ? " docs--page" : ""}`}
      aria-label="Documentation"
    >
      <aside className="docs__list">
        <PageList
          ref={searchRef}
          state={list}
          filter={filter}
          onFilter={setFilter}
          activeSlug={slug}
          onRetry={reloadList}
          onNew={() => setCreating({ title: "", slug: "" })}
        />
      </aside>
      <div className="docs__main">
        {!readOnly && creating && (
          <div className="docs-newwrap">
            <Link to={slug ? `${base}/docs/${slug}` : `${base}/docs`} className="docs-back" onClick={() => setCreating(null)}>
              {slug ? "Back to page" : "All pages"}
            </Link>
            <NewPageForm
              key={`${creating.title}|${creating.slug}`}
              initialTitle={creating.title}
              initialSlug={creating.slug}
              onCreated={onCreated}
              onCancel={() => setCreating(null)}
            />
          </div>
        )}

        {!slug && (readOnly || !creating) && (
          <div className="docs-prompt">
            <h2>Docs</h2>
            <p className="docs-muted">
              {readOnly
                ? "Pick a page from the list."
                : "Pick a page from the list, or create one. Link pages to each other with [[Page title]]."}
            </p>
          </div>
        )}

        {slug && pageState.status === "loading" && (
          <div role="status" aria-label="Loading page" className="docs-skel docs-skel--page">
            <span className="sr-only">Loading page</span>
            <div className="docs-skel__row" aria-hidden="true" />
            <div className="docs-skel__row docs-skel__row--tall" aria-hidden="true" />
          </div>
        )}
        {slug && pageState.status === "missing" && (
          <div className="docs-prompt">
            <Link to={`${base}/docs`} className="docs-back">
              All pages
            </Link>
            <h2>No page called {slug}</h2>
            {!readOnly && (
              <div className="docs-row">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => setCreating({ title: slug, slug })}
                >
                  Create it
                </button>
              </div>
            )}
          </div>
        )}
        {slug && pageState.status === "error" && (
          <div role="alert" className="notice">
            <p>{pageState.message}</p>
            <button type="button" className="btn btn--secondary" onClick={() => setPageTry((n) => n + 1)}>
              Retry
            </button>
          </div>
        )}
        {slug && pageState.status === "ready" && pageState.page.slug === slug && (
          <PageEditor
            key={`${pageState.page.id}:${pageTry}`}
            page={pageState.page}
            onSaved={onSaved}
            onDeleted={onDeleted}
            onDirtyChange={onDirtyChange}
            onReload={() => setPageTry((n) => n + 1)}
            onMissing={onMissing}
          />
        )}
      </div>
    </section>
  );
}
