import { createContext, useContext } from "react";
import type { AuthStatus, LoginBody, SetupBody } from "../api/types";

export interface AuthValue {
  status: AuthStatus | null;
  loading: boolean;
  error: string | null;
  /** True after an explicit log out, so the guard sends the user to a bare /login. */
  loggedOut: boolean;
  refresh: () => Promise<void>;
  login: (b: LoginBody) => Promise<void>;
  setup: (b: SetupBody) => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
