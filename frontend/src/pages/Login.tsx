import { useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { ApiError } from "../api/client";
import { AuthField, AuthPanel } from "../auth/AuthPanel";
import { useAuth } from "../auth/context";
import { SessionLine } from "../auth/RequireAuth";
import { safeNext } from "../auth/paths";
import "./auth.css";

export default function Login() {
  const { status, loading, error: statusError, login, refresh } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (loading && !status) return <SessionLine>Checking session</SessionLine>;
  if (!status) {
    return (
      <AuthPanel title="Sign in" lede="Sign in to this instance">
        <div className="auth-notice" role="alert">
          <p>{statusError ?? "Could not reach the server"}</p>
          <button type="button" className="btn btn--secondary" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      </AuthPanel>
    );
  }
  if (status.setup_required) return <Navigate to="/setup" replace />;
  if (status.authenticated) return <Navigate to={next} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await login({ username: username.trim(), password });
      void navigate(next, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        void navigate("/setup", { replace: true });
        return;
      }
      setPassword("");
      setBusy(false);
      setError(
        err instanceof ApiError && err.status === 401
          ? "Invalid username or password"
          : err instanceof Error
            ? err.message
            : "Sign in failed",
      );
      passwordRef.current?.focus();
    }
  }

  return (
    <AuthPanel title="Sign in" lede="Sign in to this instance">
      <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
        <AuthField
          id="login-username"
          label="Username"
          autoComplete="username"
          autoFocus
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <AuthField
          id="login-password"
          ref={passwordRef}
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          error={error}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit" className="btn btn--primary" disabled={busy || !username || !password}>
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthPanel>
  );
}
