import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, configureApi } from "./api";
import type { Tokens, User } from "./types";

/**
 * Token handling:
 * - the access token (15 min JWT) is kept in memory only;
 * - the opaque refresh token is kept in localStorage so a reload keeps you signed in. It is rotated on
 *   every use and the API revokes the whole session family if an old one is replayed. localStorage is
 *   readable by any script on the origin, so the CSP in nginx.conf forbids third-party scripts.
 */
const REFRESH_KEY = "recalldb.refresh";
const USER_KEY = "recalldb.user";

interface AuthContextValue {
  user: User | null;
  ready: boolean;
  signIn: (t: Tokens) => void;
  signOut: (allSessions?: boolean) => Promise<void>;
  setUser: (u: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function storedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUserState] = useState<User | null>(() => (localStorage.getItem(REFRESH_KEY) ? storedUser() : null));
  const [ready, setReady] = useState(() => !localStorage.getItem(REFRESH_KEY));
  const access = useRef<string | null>(null);
  const inflight = useRef<Promise<string | null> | null>(null);

  const clear = useCallback(() => {
    access.current = null;
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
    setUserState(null);
    queryClient.clear();
  }, [queryClient]);

  const accept = useCallback((t: Tokens) => {
    access.current = t.access_token;
    localStorage.setItem(REFRESH_KEY, t.refresh_token);
    localStorage.setItem(USER_KEY, JSON.stringify(t.user));
    setUserState(t.user);
  }, []);

  const refresh = useCallback((): Promise<string | null> => {
    if (inflight.current) return inflight.current;
    const token = localStorage.getItem(REFRESH_KEY);
    if (!token) return Promise.resolve(null);
    inflight.current = api.auth
      .refresh(token)
      .then((t) => {
        accept(t);
        return t.access_token;
      })
      .catch(() => {
        clear();
        return null;
      })
      .finally(() => {
        inflight.current = null;
      });
    return inflight.current;
  }, [accept, clear]);

  // Installed during render so the first queries already have the hooks.
  configureApi({ getToken: () => access.current, refresh, onUnauthorized: clear });

  // On load, trade the stored refresh token for an access token before rendering protected pages.
  useEffect(() => {
    if (ready) return;
    void refresh().finally(() => setReady(true));
  }, [ready, refresh]);

  // Signing out in one tab signs out every tab.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === REFRESH_KEY && e.newValue === null) {
        access.current = null;
        setUserState(null);
        queryClient.clear();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  const signIn = useCallback((t: Tokens) => {
    queryClient.clear();
    accept(t);
    setReady(true);
  }, [accept, queryClient]);

  const signOut = useCallback(async (allSessions = false) => {
    const token = localStorage.getItem(REFRESH_KEY);
    clear();
    if (token) await api.auth.logout(token, allSessions).catch(() => undefined);
  }, [clear]);

  const setUser = useCallback((u: User) => {
    localStorage.setItem(USER_KEY, JSON.stringify(u));
    setUserState(u);
  }, []);

  const value = useMemo(() => ({ user, ready, signIn, signOut, setUser }), [user, ready, signIn, signOut, setUser]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
