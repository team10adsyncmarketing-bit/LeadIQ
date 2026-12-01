const EXACT_ALLOWED_ORIGINS = new Set([
  "https://leadflow-crm-2vc.pages.dev",
  "https://preview.leadflow-crm-2vc.pages.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://localhost:5000",
  "http://127.0.0.1:5000"
]);

export function isAllowedOrigin(origin) {
  if (!origin) return true; // same-origin / server-to-server requests omit Origin
  const trimmed = String(origin).trim().replace(/\/$/, "");
  if (EXACT_ALLOWED_ORIGINS.has(trimmed)) return true;

  const configured = (process.env.FRONTEND_URL || "").trim().replace(/\/$/, "");
  if (configured && trimmed === configured) return true;

  // Allow Cloudflare Pages preview subdomains for this project
  if (/^https:\/\/[a-z0-9-]+\.leadflow-crm-2vc\.pages\.dev$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export const WORKER_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'"
};

export function securityHeadersMiddleware(req, res, next) {
  for (const [k, v] of Object.entries(WORKER_SECURITY_HEADERS)) {
    res.setHeader(k, v);
  }
  const origin = req.headers?.origin;
  const isStateChanging = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  const isPublicWebhook =
    req.path?.startsWith("/api/webhooks") ||
    req.path?.startsWith("/api/public") ||
    req.path?.startsWith("/api/v1/leads");

  if (origin && !isAllowedOrigin(origin)) {
    if (isStateChanging && !isPublicWebhook) {
      return res.status(403).json({
        success: false,
        error: "Origin not allowed.",
        requestId: req.requestId
      });
    }
  }
  next();
}
