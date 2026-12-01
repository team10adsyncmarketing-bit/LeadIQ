const DEFAULT_PROD_API_URL = "https://leadflow-crm-api.team10-adsyncmarketing.workers.dev";
const TOKEN_KEY = "leadiq_access_token";
const REFRESH_KEY = "leadiq_refresh_token";

function getDefaultApiUrl() {
  const configured = (import.meta.env.VITE_API_URL || "").trim();
  if (configured) return configured.replace(/\/$/, "");

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1") {
      return "";
    }
  }
  return DEFAULT_PROD_API_URL;
}

export const API_BASE_URL = getDefaultApiUrl();

export function getAuthToken() {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(TOKEN_KEY) || "";
}

export function getRefreshToken() {
  if (typeof window === "undefined") return "";
  return sessionStorage.getItem(REFRESH_KEY) || "";
}

export function setAuthTokens({ accessToken, refreshToken }) {
  if (typeof window === "undefined") return;
  if (accessToken) {
    sessionStorage.setItem(TOKEN_KEY, accessToken);
  }
  if (refreshToken) {
    sessionStorage.setItem(REFRESH_KEY, refreshToken);
  }
}

export function clearAuthTokens() {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

export function apiUrl(path) {
  if (!path) return API_BASE_URL;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export function getWebSocketUrl() {
  const configuredWs = (import.meta.env.VITE_WS_URL || "").trim();
  if (configuredWs) return configuredWs.replace(/\/$/, "");
  if (API_BASE_URL) {
    return `${API_BASE_URL.replace(/^http/i, "ws")}/ws`;
  }
  return null;
}

let fetchPatched = false;
let refreshInFlight = null;

async function tryRefreshAccessToken(originalFetch) {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const target = API_BASE_URL ? `${API_BASE_URL}/api/refresh-token` : "/api/refresh-token";
      const res = await originalFetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken })
      });
      if (!res.ok) return null;
      const json = await res.json();
      const nextToken = json.accessToken || json.token;
      if (json.success && nextToken) {
        setAuthTokens({ accessToken: nextToken, refreshToken: json.refreshToken });
        return nextToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export function installApiFetchInterceptor() {
  if (fetchPatched || typeof window === "undefined") return;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init = {}) => {
    const mergeAuthHeaders = (headersInit, overrideToken = null) => {
      const h = new Headers(headersInit || {});
      const token = overrideToken || getAuthToken();
      if (token && !h.has("Authorization")) {
        h.set("Authorization", `Bearer ${token}`);
      }
      return h;
    };

    const resolveApiPath = () => {
      if (typeof input === "string" && input.startsWith("/api/")) {
        return {
          pathname: input.split("?")[0],
          target: API_BASE_URL ? `${API_BASE_URL}${input}` : input,
          requestObj: null
        };
      }
      if (input instanceof Request) {
        const reqUrl = new URL(input.url, window.location.origin);
        if (reqUrl.origin === window.location.origin && reqUrl.pathname.startsWith("/api/")) {
          const targetUrl = API_BASE_URL
            ? `${API_BASE_URL}${reqUrl.pathname}${reqUrl.search}`
            : `${reqUrl.pathname}${reqUrl.search}`;
          return {
            pathname: reqUrl.pathname,
            target: targetUrl,
            requestObj: input
          };
        }
      }
      return null;
    };

    const resolved = resolveApiPath();
    if (!resolved) {
      return originalFetch(input, init);
    }

    const { pathname, target, requestObj } = resolved;
    const isAuthEndpoint = [
      "/api/login",
      "/api/register",
      "/api/refresh-token",
      "/api/forgot-password",
      "/api/logout"
    ].includes(pathname);

    const exec = (tok = null) => {
      const hdrs = mergeAuthHeaders(init.headers || (requestObj ? requestObj.headers : undefined), tok);
      if (requestObj) {
        return originalFetch(new Request(target, requestObj), { ...init, headers: hdrs });
      }
      return originalFetch(target, { ...init, headers: hdrs });
    };

    const response = await exec();
    if (response.status === 401 && !isAuthEndpoint && getRefreshToken()) {
      const freshToken = await tryRefreshAccessToken(originalFetch);
      if (freshToken) {
        return exec(freshToken);
      }
      clearAuthTokens();
      window.dispatchEvent(new Event("leadiq:unauthorized"));
    }

    return response;
  };

  fetchPatched = true;
}
