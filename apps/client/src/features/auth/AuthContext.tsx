import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import * as authApi from "./authApi";
import type { AuthUser, UserRole } from "./types";

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: (role: UserRole) => Promise<void>;
  register: (payload: authApi.RegisterPayload) => Promise<{ message: string; user: AuthUser }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const queryClient = useQueryClient();
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Restores the session on page load/reload via the httpOnly refresh cookie —
    // the access token itself only ever lives in memory, so this is the only
    // way a reload doesn't force a re-login.
    authApi.refreshRequest().then((restoredUser) => {
      setUser(restoredUser);
      setIsLoading(false);
    });
  }, []);

  // Cached API data belongs to the previous account, so drop it whenever the user changes.
  function startSession(nextUser: AuthUser | null): void {
    queryClient.clear();
    setUser(nextUser);
  }

  async function login(email: string, password: string): Promise<void> {
    startSession(await authApi.loginRequest({ email, password }));
  }

  async function demoLogin(role: UserRole): Promise<void> {
    startSession(await authApi.demoLoginRequest(role));
  }

  async function register(
    payload: authApi.RegisterPayload,
  ): Promise<{ message: string; user: AuthUser }> {
    const result = await authApi.registerRequest(payload);
    return { message: result.message, user: result.user };
  }

  async function logout(): Promise<void> {
    await authApi.logoutRequest();
    startSession(null);
  }

  return (
    <AuthContext.Provider value={{ user, isLoading, login, demoLogin, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
