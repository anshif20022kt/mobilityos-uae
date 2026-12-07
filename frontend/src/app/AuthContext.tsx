import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ApiError, apiRequest } from "../lib/api";
import type { CurrentUser, TokenResponse } from "../types/api";

interface AuthContextValue {
  user: CurrentUser | null;
  accessToken: string | null;
  companyId: string | null;
  branchId: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  demoLogin: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  switchCompany: (nextCompanyId: string) => void;
  switchBranch: (nextBranchId: string | null) => void;
  hasPermission: (perm: string) => boolean;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STORAGE_KEYS = {
  ACCESS: "mobilityos_access_token",
  REFRESH: "mobilityos_refresh_token",
  COMPANY: "mobilityos_company_id",
  BRANCH: "mobilityos_branch_id",
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.ACCESS)
  );
  const [refreshToken, setRefreshToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.REFRESH)
  );
  const [companyId, setCompanyId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.COMPANY)
  );
  const [branchId, setBranchId] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.BRANCH)
  );
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(accessToken));
  const fetchSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const clearSession = useCallback(() => {
    fetchSeqRef.current += 1;
    fetchAbortRef.current?.abort();
    localStorage.removeItem(STORAGE_KEYS.ACCESS);
    localStorage.removeItem(STORAGE_KEYS.REFRESH);
    localStorage.removeItem(STORAGE_KEYS.COMPANY);
    localStorage.removeItem(STORAGE_KEYS.BRANCH);
    setAccessToken(null);
    setRefreshToken(null);
    setCompanyId(null);
    setBranchId(null);
    setUser(null);
  }, []);

  const fetchMe = useCallback(
    async (token: string, targetCompanyId: string | null, targetBranchId: string | null) => {
      const seq = ++fetchSeqRef.current;
      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      try {
        const me = await apiRequest<CurrentUser>("/auth/me", {
          signal: controller.signal,
          tenant: {
            accessToken: token,
            companyId: targetCompanyId,
            branchId: targetBranchId,
          },
        });
        if (seq !== fetchSeqRef.current) return;
        setUser(me);
        if (me.active_company_id !== targetCompanyId) {
          setCompanyId(me.active_company_id);
        }
        localStorage.setItem(STORAGE_KEYS.COMPANY, me.active_company_id);
        const nextBranch = me.active_branch_id ?? null;
        if (nextBranch !== (targetBranchId ?? null)) {
          setBranchId(nextBranch);
        }
        if (nextBranch) {
          localStorage.setItem(STORAGE_KEYS.BRANCH, nextBranch);
        } else {
          localStorage.removeItem(STORAGE_KEYS.BRANCH);
        }
      } catch (err) {
        if (seq !== fetchSeqRef.current) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearSession();
        }
      } finally {
        if (seq === fetchSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    [clearSession]
  );

  useEffect(() => {
    if (accessToken) {
      fetchMe(accessToken, companyId, branchId);
    } else {
      setIsLoading(false);
    }
  }, [accessToken, companyId, branchId, fetchMe]);

  const applyTokens = (tokens: TokenResponse) => {
    localStorage.setItem(STORAGE_KEYS.ACCESS, tokens.access_token);
    localStorage.setItem(STORAGE_KEYS.REFRESH, tokens.refresh_token);
    localStorage.removeItem(STORAGE_KEYS.COMPANY);
    localStorage.removeItem(STORAGE_KEYS.BRANCH);
    setCompanyId(null);
    setBranchId(null);
    setRefreshToken(tokens.refresh_token);
    setAccessToken(tokens.access_token);
    setIsLoading(true);
  };

  const login = async (email: string, password: string) => {
    const tokens = await apiRequest<TokenResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    applyTokens(tokens);
  };

  const demoLogin = async (email: string) => {
    const tokens = await apiRequest<TokenResponse>("/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
    applyTokens(tokens);
  };

  const logout = async () => {
    if (accessToken) {
      try {
        await apiRequest("/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refresh_token: refreshToken }),
          tenant: { accessToken, companyId, branchId },
        });
      } catch {
        // Proceed with local cleanup even if token already expired
      }
    }
    clearSession();
  };

  const switchCompany = (nextCompanyId: string) => {
    localStorage.setItem(STORAGE_KEYS.COMPANY, nextCompanyId);
    localStorage.removeItem(STORAGE_KEYS.BRANCH);
    setBranchId(null);
    setCompanyId(nextCompanyId);
  };

  const switchBranch = (nextBranchId: string | null) => {
    if (nextBranchId) {
      localStorage.setItem(STORAGE_KEYS.BRANCH, nextBranchId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.BRANCH);
    }
    setBranchId(nextBranchId);
  };

  const hasPermission = (perm: string) => {
    if (!user) return false;
    return user.is_superadmin || user.permissions.includes(perm);
  };

  const refreshUser = async () => {
    if (accessToken) {
      await fetchMe(accessToken, companyId, branchId);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        companyId,
        branchId,
        isLoading,
        login,
        demoLogin,
        logout,
        switchCompany,
        switchBranch,
        hasPermission,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return ctx;
}
