import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ApiError, api } from "../api/client";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { slugify } from "./slug";
import "./docs.css";

type State =
  | { status: "loading" }
  | { status: "found"; slug: string }
  | { status: "missing" }
  | { status: "error"; message: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Request failed");

export default function NodeDocsButton({ nodeId, nodeName }: { nodeId: number; nodeName: string }) {
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const prefix = useBasePath();
  const [state, setState] = useState<State>({ status: "loading" });
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.pages
      .forNode(nodeId)
      .then((p) => live && setState({ status: "found", slug: p.slug }))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setState({ status: "missing" });
        else setState({ status: "error", message: messageOf(e) });
      });
    return () => {
      live = false;
    };
  }, [nodeId, tries]);

  const create = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      const base = { title: nodeName, node_id: nodeId, body_md: "" };
      let page;
      try {
        page = await api.pages.create(base);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        const detail = String(e.message || e.detail || "").toLowerCase();
        if (detail.includes("slug")) {
          page = await api.pages.create({
            ...base,
            slug: `${slugify(nodeName) || "device"}-${nodeId}`,
          });
        } else if (detail.includes("node")) {
          page = await api.pages.forNode(nodeId);
        } else throw e;
      }
      void navigate(`${prefix}/docs/${page.slug}`);
    } catch (e) {
      setProblem(messageOf(e));
      setBusy(false);
    }
  }, [navigate, prefix, nodeId, nodeName]);

  if (state.status === "error") {
    return (
      <div className="node-docs">
        <p className="docs-muted" role="alert">
          Docs unavailable: {state.message}
        </p>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => {
            setState({ status: "loading" });
            setTries((n) => n + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (readOnly && state.status !== "found") return null;
  const label =
    state.status === "found" ? "Open docs" : state.status === "missing" ? "Create docs page" : "Docs";
  return (
    <div className="node-docs">
      <button
        type="button"
        className="btn btn--secondary"
        disabled={state.status === "loading" || busy}
        onClick={() => (state.status === "found" ? void navigate(`${prefix}/docs/${state.slug}`) : void create())}
      >
        {label}
      </button>
      {problem && (
        <p className="docs-muted" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
