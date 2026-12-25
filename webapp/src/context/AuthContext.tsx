import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { API_URL, backendConfigured } from "../lib/api";

type User = {
  id: string;
  email: string;
  display_name: string | null;
  profile_image_url: string | null;
  last_login_at: string | null;
};

/**
 * `standalone` is the normal state for the published dashboard: no API base URL
 * is configured, so the app runs entirely in the browser against the bundled
 * dataset and never attempts a network call. The remaining states only occur
 * when VITE_API_URL points at a running backend.
 */
type AuthStatus = "standalone" | "loading" | "authenticated" | "unauthenticated" | "unreachable";

type AuthContextValue = {
  user: User | null;
  status: AuthStatus;
  login: () => void;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchCurrentUser(signal: AbortSignal): Promise<User | null> {
  const response = await fetch(`${API_URL}/api/me`, {
    credentials: "include",
    signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Authentication service unavailable");
  return (await response.json()) as User;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(backendConfigured ? "loading" : "standalone");

  useEffect(() => {
    if (!backendConfigured) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 4000);

    fetchCurrentUser(controller.signal)
      .then((currentUser) => {
        setUser(currentUser);
        setStatus(currentUser ? "authenticated" : "unauthenticated");
      })
      .catch(() => setStatus("unreachable"))
      .finally(() => window.clearTimeout(timeout));

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const login = () => {
    if (!backendConfigured) return;
    const returnTo = `${window.location.origin}${window.location.pathname}`;
    window.location.assign(
      `${API_URL}/api/auth/google?return_to=${encodeURIComponent(returnTo)}`,
    );
  };

  const logout = async () => {
    if (!backendConfigured) return;
    try {
      await fetch(`${API_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
    } finally {
      setUser(null);
      setStatus("unauthenticated");
    }
  };

  return (
    <AuthContext.Provider value={{ user, status, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
