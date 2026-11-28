import { store } from "../store/index.js";
import { broadcastEvent } from "./socketService.js";

export function logActivity({
  organizationId,
  orgId,
  leadId,
  leadName,
  userId,
  userName,
  userRole = "Sales Executive",
  actionType,
  title,
  description,
  badgeColor = "primary",
  metadata = {}
}) {
  const resolvedOrgId = String(organizationId || orgId || "default_tenant");
  const activity = store.addActivity({
    organization_id: resolvedOrgId,
    org_id: resolvedOrgId,
    leadId,
    leadName,
    userId,
    userName,
    userRole,
    actionType,
    title,
    description,
    badgeColor,
    metadata
  });

  broadcastEvent("activity:new", activity);
  broadcastEvent("stats:updated", { timestamp: new Date().toISOString() });

  return activity;
}
