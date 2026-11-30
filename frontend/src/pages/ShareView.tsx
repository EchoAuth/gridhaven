import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router";
import { api, setShareKey } from "../api/client";
import AppShell from "../app/AppShell";
import { ReadOnlyContext } from "../auth/readOnly";
import { SessionLine } from "../auth/RequireAuth";
import "./auth.css";

type State = { kind: "loading" } | { kind: "invalid" } | { kind: "error"; message: string } | { kind: "ready" };

export default function ShareView() {
  const { key = "" } = useParams();
  const [result, setResult] = useState<{ key: string; attempt: number; state: State } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setShareKey(key);
    api.auth
      .status()
      .then((s) => {
        if (live) setResult({ key, attempt, state: s.share ? { kind: "ready" } : { kind: "invalid" } });
      })
      .catch((e: unknown) => {
        if (live)
          setResult({
            key,
            attempt,
            state: { kind: "error", message: e instanceof Error ? e.message : "Could not reach the server" },
          });
      });
    return () => {
      live = false;
      setShareKey(null);
    };
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const ctx = useMemo(() => ({ readOnly: true, base: `/share/${encodeURIComponent(key)}` }), [key]);

  const state: State =
    result && result.key === key && result.attempt === attempt ? result.state : { kind: "loading" };

  if (state.kind === "loading") return <SessionLine>Opening shared view</SessionLine>;
  if (state.kind === "invalid") {
    return (
      <div className="auth-screen">
        <section className="auth-panel" aria-labelledby="share-title">
          <p className="auth-brand">Gridhaven</p>
          <h1 id="share-title">Share link unavailable</h1>
          <div className="auth-notice" role="alert">
            <p>This share link is invalid or was disabled</p>
          </div>
        </section>
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="auth-screen">
        <section className="auth-panel" aria-labelledby="share-title">
          <p className="auth-brand">Gridhaven</p>
          <h1 id="share-title">Could not open the shared view</h1>
          <div className="auth-notice" role="alert">
            <p>{state.message}</p>
            <button type="button" className="btn btn--secondary" onClick={retry}>
              Retry
            </button>
          </div>
        </section>
      </div>
    );
  }
  return (
    <ReadOnlyContext.Provider value={ctx}>
      <AppShell />
    </ReadOnlyContext.Provider>
  );
}
