const DEFAULT_PROD_API_URL = "https://leadflow-crm-api.team10-adsyncmarketing.workers.dev";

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

let activeAuthHeaders = {};

export function setActiveAuthHeaders(user) {
  if (!user) {
    activeAuthHeaders = {};
    return;
  }
  activeAuthHeaders = {
    "X-User-Id": user.id || "",
    "X-User-Role": user.role || "",
    "X-Org-Id": user.org_id || user.organizationId || "default_tenant"
  };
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

export function installApiFetchInterceptor() {
  if (fetchPatched || typeof window === "undefined") return;
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const mergeAuthHeaders = (headersInit) => {
      const h = new Headers(headersInit || {});
      for (const [k, v] of Object.entries(activeAuthHeaders)) {
        if (v && !h.has(k)) h.set(k, v);
      }
      return h;
    };

    if (typeof input === "string" && input.startsWith("/api/")) {
      const target = API_BASE_URL ? `${API_BASE_URL}${input}` : input;
      return originalFetch(target, { ...init, headers: mergeAuthHeaders(init.headers) });
    }
    if (input instanceof Request) {
      const reqUrl = new URL(input.url, window.location.origin);
      if (reqUrl.origin === window.location.origin && reqUrl.pathname.startsWith("/api/")) {
        const targetUrl = API_BASE_URL
          ? `${API_BASE_URL}${reqUrl.pathname}${reqUrl.search}`
          : `${reqUrl.pathname}${reqUrl.search}`;
        return originalFetch(new Request(targetUrl, input), {
          ...init,
          headers: mergeAuthHeaders(init.headers || input.headers)
        });
      }
    }
    return originalFetch(input, init);
  };
  fetchPatched = true;
}
