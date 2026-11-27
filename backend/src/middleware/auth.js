import { store } from "../store/index.js";

const ADMIN_ROLES = new Set(["admin", "super_admin"]);

export function normalizeRole(role) {
  return String(role || "sales_executive").trim().toLowerCase().replace(/\s+/g, "_");
}

export function isAdminRole(role) {
  return ADMIN_ROLES.has(normalizeRole(role));
}

/**
 * Resolve organization and actor context from headers, query, or store defaults.
 */
export function resolveAuthContext(req, _res, next) {
  const headerUserId = req.headers["x-user-id"];
  const headerOrgId = req.headers["x-org-id"] || req.headers["x-organization-id"];
  const headerRole = req.headers["x-user-role"];

  let user = headerUserId ? store.getUserById(headerUserId) : null;
  if (!user && !headerUserId) {
    // Fallback to default org admin only when no explicit user header is passed (backward-compatible)
    user = store.getUsers().find(u => isAdminRole(u.role)) || store.getUsers()[0] || null;
  }

  const organizationId = String(headerOrgId || user?.org_id || user?.organizationId || "default_tenant");
  const role = normalizeRole(headerRole || user?.role || "admin");

  req.auth = {
    userId: String(headerUserId || user?.id || "usr_admin"),
    userName: user?.name || "Admin",
    role,
    isAdmin: isAdminRole(role),
    organizationId
  };

  next();
}

/**
 * Enforce organization admin / super_admin permission.
 */
export function requireOrgAdmin(req, res, next) {
  if (!req.auth) {
    resolveAuthContext(req, res, () => {});
  }
  if (!req.auth?.isAdmin) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: Only organization admins or super_admins can manage integrations."
    });
  }
  next();
}
