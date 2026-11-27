import { store } from "../store/index.js";
import { broadcastEvent } from "./socketService.js";

export function logActivity({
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
  const activity = store.addActivity({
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

  // Broadcast to all connected clients immediately
  broadcastEvent("activity:new", activity);
  broadcastEvent("stats:updated", { timestamp: new Date().toISOString() });

  return activity;
}
