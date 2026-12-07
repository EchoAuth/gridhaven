import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { ApiError } from "../api/client";
import { AuthField, AuthPanel } from "../auth/AuthPanel";
import { useAuth } from "../auth/context";
import { SessionLine } from "../auth/RequireAuth";
import "./auth.css";

const LEDE = "Create the admin account for this instance";

function Exists() {
  return (
    <div className="auth-notice" role="alert">
      <p>An admin already exists</p>
      <Link to="/login">Go to sign in</Link>
    </div>
  );
}

export default function Setup() {
  const { status, loading, error: statusError, setup, refresh } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading && !status) return <SessionLine>Checking session</SessionLine>;
  if (!status) {
    return (
      <AuthPanel title="Set up Gridhaven" lede={LEDE}>
        <div className="auth-notice" role="alert">
          <p>{statusError ?? "Could not reach the server"}</p>
          <button type="button" className="btn btn--secondary" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      </AuthPanel>
    );
  }
  if (status.authenticated) return <Navigate to="/canvas" replace />;
  if (!status.setup_required || exists) {
    return (
      <AuthPanel title="Set up Gridhaven" lede={LEDE}>
        <Exists />
      </AuthPanel>
    );
  }

  const passwordError = password.length < 10 ? "Use at least 10 characters" : null;
  const confirmError = confirm !== password ? "Passwords do not match" : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTouched(true);
    const tokenMissing = !!status?.setup_token_required && !setupToken.trim();
    if (!username.trim() || passwordError || confirmError || tokenMissing) return;
    setBusy(true);
    setError(null);
    try {
      await setup({
        username: username.trim(),
        password,
        ...(setupToken.trim() ? { setup_token: setupToken.trim() } : {}),
      });
      void navigate("/canvas", { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) setExists(true);
      else setError(err instanceof Error ? err.message : "Setup failed");
    }
  }

  return (
    <AuthPanel title="Set up Gridhaven" lede={LEDE}>
      <form className="auth-form" onSubmit={(e) => void submit(e)} noValidate>
        <AuthField
          id="setup-username"
          label="Username"
          autoComplete="username"
          autoFocus
          required
          maxLength={80}
          value={username}
          error={touched && !username.trim() ? "Enter a username" : null}
          onChange={(e) => setUsername(e.target.value)}
        />
        <AuthField
          id="setup-password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters"
          error={touched ? passwordError : null}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <AuthField
          id="setup-confirm"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          required
          error={touched || confirm ? confirmError : null}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {status.setup_token_required && (
          <AuthField
            id="setup-token"
            label="Setup token"
            type="password"
            autoComplete="off"
            required
            hint="The value of GRIDHAVEN_SETUP_TOKEN on the server"
            error={touched && !setupToken.trim() ? "Enter the setup token" : null}
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
          />
        )}
        {error && (
          <div className="auth-notice" role="alert">
            <p>{error}</p>
          </div>
        )}
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? "Creating..." : "Create admin"}
        </button>
      </form>
    </AuthPanel>
  );
}
