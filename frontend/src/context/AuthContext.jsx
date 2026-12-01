import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import {
  getAuthToken,
  getRefreshToken,
  setAuthTokens,
  clearAuthTokens,
  apiUrl
} from "../lib/api.js";

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [users, setUsers] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const fetchUsers = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const res = await fetch("/api/users");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setUsers(json.data);
      }
    } catch (err) {
      console.error("Failed to fetch users:", err);
    }
  }, []);

  const hydrateSession = useCallback(async () => {
    // Handle Google OAuth callback tokens/errors in URL hash (#auth_token=...&refresh_token=... or #auth_error=...)
    if (typeof window !== "undefined") {
      if (window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = hashParams.get("auth_token");
        const refreshToken = hashParams.get("refresh_token");
        const hashErr = hashParams.get("auth_error");
        if (accessToken) {
          setAuthTokens({ accessToken, refreshToken });
        }
        if (hashErr) {
          setAuthError(hashErr);
        }
        if (accessToken || hashErr) {
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }
      const queryParams = new URLSearchParams(window.location.search);
      const oauthErr = queryParams.get("auth_error");
      if (oauthErr) {
        setAuthError(oauthErr);
        queryParams.delete("auth_error");
        const nextSearch = queryParams.toString();
        window.history.replaceState(null, "", window.location.pathname + (nextSearch ? `?${nextSearch}` : ""));
      }
    }

    const token = getAuthToken();
    if (!token) {
      setCurrentUser(null);
      setOrganization(null);
      setUsers([]);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch("/api/auth/me");
      const json = await res.json();
      if (res.ok && json.success && json.user) {
        setCurrentUser(json.user);
        setOrganization(json.organization || null);
        await fetchUsers();
      } else {
        clearAuthTokens();
        setCurrentUser(null);
        setOrganization(null);
      }
    } catch {
      setCurrentUser(null);
    } finally {
      setLoading(false);
    }
  }, [fetchUsers]);

  useEffect(() => {
    hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearAuthTokens();
      setCurrentUser(null);
      setOrganization(null);
      setUsers([]);
    };
    window.addEventListener("leadiq:unauthorized", onUnauthorized);
    return () => window.removeEventListener("leadiq:unauthorized", onUnauthorized);
  }, []);

  const login = async (email, password) => {
    setAuthError("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const json = await res.json();
    const accessToken = json.accessToken || json.token;
    if (!res.ok || !json.success || !accessToken) {
      const msg = json.error || "Sign in failed";
      setAuthError(msg);
      throw new Error(msg);
    }
    setAuthTokens({ accessToken, refreshToken: json.refreshToken });
    setCurrentUser(json.user);
    setOrganization(json.organization || null);
    await fetchUsers();
    return json.user;
  };

  const register = async ({ name, organizationName, email, password, confirmPassword }) => {
    setAuthError("");
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, organizationName, email, password, confirmPassword })
    });
    const json = await res.json();
    const accessToken = json.accessToken || json.token;
    if (!res.ok || !json.success || !accessToken) {
      const msg = json.error || "Registration failed";
      setAuthError(msg);
      throw new Error(msg);
    }
    setAuthTokens({ accessToken, refreshToken: json.refreshToken });
    setCurrentUser(json.user);
    setOrganization(json.organization || null);
    await fetchUsers();
    return json.user;
  };

  const loginWithGoogle = async () => {
    setAuthError("");
    const apiTarget = apiUrl("/api/auth/google/start");
    const res = await fetch(apiTarget);
    const json = await res.json();
    if (!res.ok || !json.success || !json.authUrl) {
      const msg = json.error || "Google Sign-In is not configured on this environment.";
      setAuthError(msg);
      throw new Error(msg);
    }
    window.location.href = json.authUrl;
    return json.authUrl;
  };

  const logout = async () => {
    const refreshToken = getRefreshToken();
    try {
      await fetch("/api/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });
    } catch {
      // ignore network error during signout
    }
    clearAuthTokens();
    setCurrentUser(null);
    setOrganization(null);
    setUsers([]);
  };

  return (
    <AuthContext.Provider
      value={{
        users,
        currentUser,
        organization,
        loading,
        authError,
        setAuthError,
        login,
        register,
        loginWithGoogle,
        logout,
        refreshUsers: fetchUsers
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
