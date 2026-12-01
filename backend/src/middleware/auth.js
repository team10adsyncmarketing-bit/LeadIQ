import { verifySessionToken, sha256 } from "../utils/crypto.js";
import { store } from "../store/index.js";
import { dbIsTokenRevoked } from "../db/repository.js";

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
 * Rejects revoked tokens and sessions issued before user.sessionInvalidatedAt.
 */
export async function requireAuth(req, res, next) {
  const authHeader = req.headers?.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      error: "Authentication required.",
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

  const tokenHash = await sha256(token);
  if (store.isTokenHashRevoked(tokenHash) || (await dbIsTokenRevoked(tokenHash))) {
    return res.status(401).json({
      success: false,
      error: "Session has been logged out.",
      requestId: req.requestId
    });
  }

  const memUser = store.getUserById(String(payload.sub), String(payload.org));
  if (memUser) {
    if (memUser.status !== "active") {
      return res.status(401).json({
        success: false,
        error: "User account is inactive.",
        requestId: req.requestId
      });
    }
    if (memUser.sessionInvalidatedAt && payload.iat) {
      const invalidatedMs = new Date(memUser.sessionInvalidatedAt).getTime();
      if (payload.iat * 1000 < invalidatedMs - 1000) {
        return res.status(401).json({
          success: false,
          error: "Session invalidated. Please sign in again.",
          requestId: req.requestId
        });
      }
    }
  }

  const role = normalizeRole(payload.role);
  req.auth = {
    userId: String(payload.sub),
    userName: payload.name || "User",
    email: payload.email || "",
    role,
    rawRole: payload.role || "Sales Executive",
    isAdmin: isAdminRole(role),
    organizationId: String(payload.org),
    tokenHash,
    tokenExp: payload.exp ? new Date(payload.exp * 1000).toISOString() : null
  };

  next();
}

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
      error: "Forbidden: insufficient permissions.",
      requestId: req.requestId
    });
  }
  next();
}

/**
 * Sliding-window rate limiter for auth endpoints (5 attempts per 15 minutes per IP + email).
 */
export function rateLimitAuth(req, res, next) {
  const ip = req.headers?.["cf-connecting-ip"] || req.headers?.["x-forwarded-for"] || req.socket?.remoteAddress || "unknown";
  const email = String(req.body?.email || "").toLowerCase().trim();
  const key = `${ip}:${email}`;
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const recent = (loginAttempts.get(key) || []).filter(ts => now - ts < windowMs);
  if (recent.length >= 5) {
    return res.status(429).json({
      success: false,
      error: "Too many authentication attempts. Please wait 15 minutes and try again.",
      requestId: req.requestId
    });
  }
  recent.push(now);
  loginAttempts.set(key, recent);
  next();
}

export function resetAuthRateLimiter() {
  loginAttempts.clear();
}
