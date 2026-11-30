import { useCallback, useEffect, useState } from "react";

interface Meta {
  app_name: string;
  version: string;
}

type State = { status: "loading" } | { status: "error" } | { status: "ready"; meta: Meta };

export default function App() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/meta")
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<Meta>;
      })
      .then((meta) => {
        if (cancelled) return;
        document.title = meta.app_name;
        setState({ status: "ready", meta });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  if (state.status === "loading") {
    return (
      <main>
        <p role="status">Connecting...</p>
      </main>
    );
  }

  if (state.status === "error") {
    return (
      <main>
        <p role="alert">Backend unreachable</p>
        <button type="button" onClick={retry}>
          Retry
        </button>
      </main>
    );
  }

  return (
    <main>
      <h1>{state.meta.app_name}</h1>
      <span>{state.meta.version}</span>
    </main>
  );
}
