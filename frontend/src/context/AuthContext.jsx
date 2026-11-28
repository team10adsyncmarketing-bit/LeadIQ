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
    // Handle Google OAuth callback tokens in URL hash (#auth_token=...&refresh_token=...)
    if (typeof window !== "undefined") {
      if (window.location.hash && window.location.hash.includes("auth_token=")) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const accessToken = hashParams.get("auth_token");
        const refreshToken = hashParams.get("refresh_token");
        if (accessToken) {
          setAuthTokens({ accessToken, refreshToken });
        }
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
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
    if (!res.ok || !json.success) {
      const msg = json.error || "Sign in failed";
      setAuthError(msg);
      throw new Error(msg);
    }
    setAuthTokens({ accessToken: json.accessToken, refreshToken: json.refreshToken });
    setCurrentUser(json.user);
    setOrganization(json.organization || null);
    await fetchUsers();
    return json.user;
  };

  const register = async ({ name, organizationName, email, password }) => {
    setAuthError("");
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, organizationName, email, password })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      const msg = json.error || "Registration failed";
      setAuthError(msg);
      throw new Error(msg);
    }
    setAuthTokens({ accessToken: json.accessToken, refreshToken: json.refreshToken });
    setCurrentUser(json.user);
    setOrganization(json.organization || null);
    await fetchUsers();
    return json.user;
  };

  const loginWithGoogle = async () => {
    setAuthError("");
    const redirectUri = `${window.location.origin}/auth/google/callback`;
    const apiTarget = apiUrl(`/api/auth/google/start?redirect_uri=${encodeURIComponent(window.location.origin)}`);
    const res = await fetch(apiTarget);
    const json = await res.json();
    if (!res.ok || !json.success || !json.authUrl) {
      const msg = json.error || "Google Sign-In is not configured on this environment.";
      setAuthError(msg);
      throw new Error(msg);
    }
    window.location.href = json.authUrl;
    return redirectUri;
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
