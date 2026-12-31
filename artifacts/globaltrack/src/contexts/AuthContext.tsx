import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetAdminMe, getGetAdminMeQueryKey } from "@workspace/api-client-react";

interface AdminUserInfo {
  id: number;
  email: string;
  name: string;
}

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  admin: AdminUserInfo | null;
  login: (token: string, adminUser?: AdminUserInfo) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredToken(): string | null {
  try {
    return localStorage.getItem("admin_token");
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => readStoredToken());

  const {
    data: adminData,
    isLoading: isQueryLoading,
    isFetching: isQueryFetching,
    isError,
  } = useGetAdminMe({
    query: {
      queryKey: getGetAdminMeQueryKey(),
      enabled: !!token,
      retry: false,
      staleTime: 60000,
    },
  });

  // If the stored token is rejected (e.g. backend restart or expiration), clear it cleanly.
  useEffect(() => {
    if (isError && token) {
      try {
        localStorage.removeItem("admin_token");
      } catch {
        // ignore
      }
      setToken(null);
      queryClient.removeQueries({ queryKey: getGetAdminMeQueryKey() });
    }
  }, [isError, token, queryClient]);

  const admin = (adminData as AdminUserInfo | undefined) ?? null;
  const isAuthenticated = !!token && !!admin;
  // Wait while verifying an existing token so ProtectedAdminRoute never bounces early.
  const isLoading = Boolean(token) && !admin && !isError && (isQueryLoading || isQueryFetching);

  const login = (newToken: string, adminUser?: AdminUserInfo) => {
    // Persist synchronously BEFORE updating state or navigating so the very first API call has the token.
    try {
      localStorage.setItem("admin_token", newToken);
    } catch {
      // ignore
    }
    if (adminUser) {
      queryClient.setQueryData(getGetAdminMeQueryKey(), adminUser);
    }
    setToken(newToken);
  };

  const logout = () => {
    try {
      localStorage.removeItem("admin_token");
    } catch {
      // ignore
    }
    queryClient.removeQueries({ queryKey: getGetAdminMeQueryKey() });
    setToken(null);
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, admin, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
