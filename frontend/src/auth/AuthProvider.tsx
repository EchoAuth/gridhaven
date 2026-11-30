import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { api, getShareKey, onUnauthorized } from "../api/client";
import type { AuthStatus, LoginBody, SetupBody } from "../api/types";
import { AuthContext, type AuthValue } from "./context";
import { loginUrl } from "./paths";

const ANONYMOUS: AuthStatus = { setup_required: false, authenticated: false, username: null, share: false };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const whereRef = useRef(location);
  const navRef = useRef(navigate);
  useEffect(() => {
    whereRef.current = location;
    navRef.current = navigate;
  });

  const fetchStatus = useCallback(async () => {
    try {
      setStatus(await api.auth.status());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    await fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    let live = true;
    api.auth
      .status()
      .then((s) => {
        if (live) setStatus(s);
      })
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : "Could not reach the server");
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(
    () =>
      onUnauthorized(() => {
        if (getShareKey()) return;
        setStatus((s) => ({ ...(s ?? ANONYMOUS), authenticated: false, username: null }));
        const { pathname, search } = whereRef.current;
        if (pathname === "/login" || pathname === "/setup") return;
        void navRef.current(loginUrl(pathname + search), { replace: true });
      }),
    [],
  );

  const login = useCallback(async (b: LoginBody) => {
    const r = await api.auth.login(b);
    setLoggedOut(false);
    setStatus({ setup_required: false, authenticated: true, username: r.username, share: false });
  }, []);

  const setup = useCallback(async (b: SetupBody) => {
    const r = await api.auth.setup(b);
    setLoggedOut(false);
    setStatus({ setup_required: false, authenticated: true, username: r.username, share: false });
  }, []);

  const logout = useCallback(async () => {
    await api.auth.logout();
    setLoggedOut(true);
    setStatus({ ...ANONYMOUS });
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ status, loading, error, loggedOut, refresh, login, setup, logout }),
    [status, loading, error, loggedOut, refresh, login, setup, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** Root route element: puts the auth context above every page, shell or not. */
export function AuthLayout() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}
