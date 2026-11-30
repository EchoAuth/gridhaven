import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useAuth } from "./context";
import { loginUrl } from "./paths";
import "../pages/auth.css";

export function SessionLine({ children }: { children: ReactNode }) {
  return (
    <div className="auth-screen auth-screen--quiet" role="status">
      <p className="auth-quiet">{children}</p>
    </div>
  );
}

export default function RequireAuth({ children }: { children: ReactNode }) {
  const { status, loading, error, loggedOut, refresh } = useAuth();
  const location = useLocation();

  if (loading && !status) return <SessionLine>Checking session</SessionLine>;
  if (!status) {
    return (
      <div className="auth-screen">
        <div className="auth-panel" role="alert">
          <p className="auth-lede">{error ?? "Could not check your session"}</p>
          <button type="button" className="btn btn--secondary" onClick={() => void refresh()}>
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (status.setup_required) return <Navigate to="/setup" replace />;
  if (!status.authenticated) {
    const to = loggedOut ? "/login" : loginUrl(location.pathname + location.search);
    return <Navigate to={to} replace />;
  }
  return <>{children}</>;
}
