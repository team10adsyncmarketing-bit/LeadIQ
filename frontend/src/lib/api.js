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
  if (fetchPatched || typeof window === "undefined" || !API_BASE_URL) return;
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      return originalFetch(`${API_BASE_URL}${input}`, init);
    }
    if (input instanceof Request) {
      const reqUrl = new URL(input.url, window.location.origin);
      if (reqUrl.origin === window.location.origin && reqUrl.pathname.startsWith("/api/")) {
        const targetUrl = `${API_BASE_URL}${reqUrl.pathname}${reqUrl.search}`;
        return originalFetch(new Request(targetUrl, input), init);
      }
    }
    return originalFetch(input, init);
  };
  fetchPatched = true;
}
