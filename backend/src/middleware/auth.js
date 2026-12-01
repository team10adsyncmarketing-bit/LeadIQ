import { verifySessionToken } from "../utils/crypto.js";

const ADMIN_ROLES = new Set(["admin", "super_admin"]);
const loginAttempts = new Map();

export function normalizeRole(role) {
  return String(role || "sales_executive").trim().toLowerCase().replace(/\s+/g, "_");
}

export function isAdminRole(role) {
  return ADMIN_ROLES.has(normalizeRole(role));
}

export function isFieldAgentRole(role) {
  const normalized = normalizeRole(role);
  return normalized === "agent" || normalized === "sales_executive";
}

export function rejectViewerWrites(req, res, next) {
  if (req.auth && normalizeRole(req.auth.role) === "viewer" && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    return res.status(403).json({
      success: false,
      error: "Viewers have read-only access.",
      requestId: req.requestId
    });
  }
  next();
}

/**
 * Verify signed HS256 JWT Bearer token on protected routes.
 * Never trusts client-supplied X-Org-Id / X-User-Role / X-User-Id headers.
 */
export async function requireAuth(req, res, next) {
  const authHeader = req.headers?.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      error: "Authentication required. Provide a valid Bearer token.",
      requestId: req.requestId
    });
  }

  const token = authHeader.slice(7).trim();
  const payload = await verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({
      success: false,
      error: "Invalid or expired session token.",
      requestId: req.requestId
    });
  }

  const role = normalizeRole(payload.role);
  req.auth = {
    userId: String(payload.sub),
    userName: payload.name || "User",
    email: payload.email || "",
    role,
    rawRole: payload.role || "Sales Executive",
    isAdmin: isAdminRole(role),
    organizationId: String(payload.org)
  };

  next();
}

/**
 * Enforce organization admin / super_admin permission.
 */
export function requireOrgAdmin(req, res, next) {
  if (!req.auth) {
    return res.status(401).json({
      success: false,
      error: "Authentication required.",
      requestId: req.requestId
    });
  }
  if (!req.auth.isAdmin) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: Only organization admins or super_admins can perform this action.",
      requestId: req.requestId
    });
  }
  next();
}

/**
 * Sliding-window rate limiter for auth endpoints (15 requests / 60s per key).
 */
export function rateLimitAuth(req, res, next) {
  const ip = req.headers?.["cf-connecting-ip"] || req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown";
  const email = String(req.body?.email || "").toLowerCase().trim();
  const key = `${ip}:${email}`;
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter(ts => now - ts < 60000);
  if (recent.length >= 15) {
    return res.status(429).json({
      success: false,
      error: "Too many authentication attempts. Please wait 60 seconds and try again.",
      requestId: req.requestId
    });
  }
  recent.push(now);
  loginAttempts.set(key, recent);
  next();
}
