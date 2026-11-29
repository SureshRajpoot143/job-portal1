import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { request } from "./api";
import type { Role, User } from "./types";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  authError: string;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string, role: Role) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeUser(value: unknown): User {
  const wrapper = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const data = wrapper.data && typeof wrapper.data === "object" ? wrapper.data as Record<string, unknown> : wrapper;
  const nested = data.user && typeof data.user === "object" ? data.user as Record<string, unknown> : data;
  const raw = nested;
  const inputRole = String(raw.role ?? "candidate").toLowerCase();
  const role: Role = ["employer", "recruiter"].includes(inputRole)
    ? "recruiter"
    : inputRole === "admin"
      ? "admin"
      : ["hr_manager", "hr-manager", "hr"].includes(inputRole)
        ? "hr_manager"
        : "seeker";
  return {
    id: String(raw.id ?? raw.userId ?? ""),
    name: String(raw.name ?? raw.full_name ?? raw.fullName ?? raw.company_name ?? raw.email ?? "Account"),
    email: String(raw.email ?? ""),
    role,
  };
}

function saveAuthResult(value: unknown) {
  const wrapper = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const data = wrapper.data && typeof wrapper.data === "object" ? wrapper.data as Record<string, unknown> : wrapper;
  const session = data.session && typeof data.session === "object" ? data.session as Record<string, unknown> : data;
  const token = session.access_token ?? session.accessToken ?? session.token;
  window.localStorage.removeItem("northstar_token");
  window.localStorage.removeItem("hiresmart_token");
  if (typeof token === "string" && token) window.localStorage.setItem("hiresmart_token", token);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setUser(normalizeUser(await request<unknown>("/auth/me")));
      setAuthError("");
    } catch (error) {
      setUser(null);
      if (error instanceof Error && "status" in error && (error as { status: number }).status === 401) {
        window.localStorage.removeItem("northstar_token");
        window.localStorage.removeItem("hiresmart_token");
        setAuthError("");
      } else {
        setAuthError(error instanceof Error ? error.message : "We couldn’t restore your session.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await request<unknown>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    saveAuthResult(result);
    setUser(normalizeUser(result));
    setAuthError("");
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string, role: Role) => {
    const result = await request<unknown>("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        [role === "seeker" ? "full_name" : "company_name"]: name,
        email,
        password,
        role,
      }),
    });
    saveAuthResult(result);
    setUser(normalizeUser(result));
    setAuthError("");
  }, []);

  const signOut = useCallback(async () => {
    window.localStorage.removeItem("northstar_token");
    window.localStorage.removeItem("hiresmart_token");
    setUser(null);
    setAuthError("");
  }, []);

  const value = useMemo(() => ({ user, loading, authError, signIn, signUp, signOut }), [
    user,
    loading,
    authError,
    signIn,
    signUp,
    signOut,
  ]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
