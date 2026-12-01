import { z } from "zod";
import {
  POLICY_RULES,
  SAFE_ID_REGEX,
  normalizeStrictText,
  validateFieldByType,
  isDeltaAllowed
} from "../../../shared/inputPolicy.js";

const COMMON_WEAK_PASSWORDS = new Set([
  "password", "password123", "12345678", "123456789", "qwerty123",
  "admin123", "welcome123", "letmein123", "password@123", "admin@123",
  "welcome@123", "qwerty@123", "p@ssword1", "test@1234", "changeme1!"
]);

export function stripCrLf(value) {
  return String(value ?? "").replace(/[\r\n\0]+/g, " ").trim();
}

export function getJsonDepth(obj, depth = 0) {
  if (depth > 15) return depth;
  if (!obj || typeof obj !== "object") return depth;
  let max = depth;
  const values = Array.isArray(obj) ? obj : Object.values(obj);
  for (const v of values) {
    if (v && typeof v === "object") {
      max = Math.max(max, getJsonDepth(v, depth + 1));
      if (max > 15) return max;
    }
  }
  return max;
}

export function hasForbiddenKeys(obj) {
  if (!obj || typeof obj !== "object") return false;
  for (const key of Object.keys(obj)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (Object.prototype.hasOwnProperty.call(obj, key) && typeof obj[key] === "object" && hasForbiddenKeys(obj[key])) {
      return true;
    }
  }
  return false;
}

export function policyString(type, { required = true, max = 1_000_000_000 } = {}) {
  return z.any().transform((val, ctx) => {
    if (val === undefined || val === null || val === "") {
      if (!required) return type === "number" ? undefined : "";
      ctx.addIssue({
        code: "custom",
        message: `${POLICY_RULES[type]?.label || "Field"} is required`,
        params: { rule: type }
      });
      return z.NEVER;
    }
    if (typeof val !== "string" && !(type === "number" && typeof val === "number")) {
      ctx.addIssue({
        code: "custom",
        message: `${POLICY_RULES[type]?.label || "Field"} must be a valid string`,
        params: { rule: type }
      });
      return z.NEVER;
    }
    const res = validateFieldByType(type, val, { required, max });
    if (!res.ok) {
      ctx.addIssue({
        code: "custom",
        message: res.error,
        params: { rule: res.rule || type }
      });
      return z.NEVER;
    }
    return res.value;
  });
}

export const safeNameSchema = policyString("name");
export const safeLabelSchema = policyString("label");
export const safeSearchSchema = policyString("search", { required: false });
export const safeNoteSchema = policyString("note");
export const emailSchema = policyString("email");
export const phoneSchema = policyString("phone");
export const urlSchema = policyString("url");
export const tokenSchema = policyString("token");
export const dateSchema = policyString("date");
export const timeSchema = policyString("time");

export const idParamSchema = z.string().trim().regex(SAFE_ID_REGEX, "Invalid identifier format");

export const passwordSchema = policyString("password");

export const strongPasswordSchema = z.string()
  .superRefine((val, ctx) => {
    const base = validateFieldByType("password", val, { required: true });
    if (!base.ok) {
      ctx.addIssue({ code: "custom", message: base.error, params: { rule: "password" } });
      return;
    }
    if (!/[A-Z]/.test(val)) {
      ctx.addIssue({ code: "custom", message: "Password must include at least one uppercase letter", params: { rule: "password_upper" } });
    }
    if (!/[a-z]/.test(val)) {
      ctx.addIssue({ code: "custom", message: "Password must include at least one lowercase letter", params: { rule: "password_lower" } });
    }
    if (!/\d/.test(val)) {
      ctx.addIssue({ code: "custom", message: "Password must include at least one digit", params: { rule: "password_digit" } });
    }
    if (!/[^A-Za-z0-9\s]/.test(val)) {
      ctx.addIssue({ code: "custom", message: "Password must include at least one special character", params: { rule: "password_special" } });
    }
    if (COMMON_WEAK_PASSWORDS.has(val.toLowerCase())) {
      ctx.addIssue({ code: "custom", message: "Password is too common; choose a stronger password", params: { rule: "password_common" } });
    }
  });

export function checkPasswordPersonalInfo(password, name = "", email = "") {
  const lower = String(password || "").toLowerCase();
  const emailPrefix = String(email || "").split("@")[0].toLowerCase().trim();
  if (emailPrefix.length >= 3 && lower.includes(emailPrefix)) {
    return "Password must not contain your email prefix";
  }
  const tokens = String(name || "").toLowerCase().split(/[\s_]+/).filter(t => t.length >= 3);
  for (const t of tokens) {
    if (lower.includes(t)) {
      return "Password must not contain your name";
    }
  }
  return null;
}

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema
}).strict();

export const registerSchema = z.object({
  name: safeNameSchema,
  organizationName: safeLabelSchema.optional(),
  email: emailSchema,
  password: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Confirm password is required").optional()
}).strict().superRefine((data, ctx) => {
  if (data.confirmPassword !== undefined && data.password !== data.confirmPassword) {
    ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "Passwords do not match", params: { rule: "confirmPassword" } });
  }
  const personalErr = checkPasswordPersonalInfo(data.password, data.name, data.email);
  if (personalErr) {
    ctx.addIssue({ code: "custom", path: ["password"], message: personalErr, params: { rule: "password_personal" } });
  }
});

export const changePasswordSchema = z.object({
  currentPassword: passwordSchema,
  newPassword: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Confirm password is required")
}).strict().refine(d => d.newPassword === d.confirmPassword, {
  path: ["confirmPassword"],
  message: "Passwords do not match"
});

export const resetPasswordSchema = z.object({
  token: tokenSchema,
  newPassword: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Confirm password is required")
}).strict().refine(d => d.newPassword === d.confirmPassword, {
  path: ["confirmPassword"],
  message: "Passwords do not match"
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(10).max(4096).regex(/^[A-Za-z0-9._-]+$/, "Invalid refresh token format")
}).strict();

export const forgotPasswordSchema = z.object({
  email: emailSchema
}).strict();

export const createUserSchema = z.object({
  name: safeNameSchema,
  email: emailSchema,
  password: strongPasswordSchema.optional(),
  phone: policyString("phone", { required: false }).optional(),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "manager", "agent", "viewer"]).optional(),
  title: policyString("label", { required: false }).optional(),
  team: policyString("label", { required: false }).optional()
}).strict();

export const updateUserSchema = z.object({
  name: safeNameSchema.optional(),
  email: emailSchema.optional(),
  phone: policyString("phone", { required: false }).optional(),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "manager", "agent", "viewer"]).optional(),
  title: policyString("label", { required: false }).optional(),
  team: policyString("label", { required: false }).optional(),
  status: z.enum(["active", "inactive"]).optional()
}).strict();

export const createTeamSchema = z.object({
  teamName: safeLabelSchema,
  teamLeader: idParamSchema.optional().nullable(),
  members: z.array(idParamSchema).max(200).optional(),
  region: policyString("label", { required: false }).optional(),
  targetRevenue: policyString("number", { required: false, max: 1_000_000_000 }).optional()
}).strict();

export const updateTeamSchema = z.object({
  teamName: safeLabelSchema.optional(),
  teamLeader: idParamSchema.optional().nullable(),
  members: z.array(idParamSchema).max(200).optional(),
  region: policyString("label", { required: false }).optional(),
  targetRevenue: policyString("number", { required: false, max: 1_000_000_000 }).optional()
}).strict();

export const leadStatusValues = [
  "New",
  "Assigned",
  "Connected",
  "Interested",
  "Not Interested",
  "Meeting Fixed",
  "Proposal Sent",
  "Payment Pending",
  "Closed Won",
  "Closed Lost"
];

export const createLeadSchema = z.object({
  name: safeNameSchema.optional(),
  customerName: safeNameSchema.optional(),
  company: policyString("label", { required: false }).optional(),
  email: policyString("email", { required: false }).optional(),
  phone: phoneSchema,
  city: policyString("label", { required: false }).optional(),
  source: policyString("label", { required: false }).optional(),
  leadSource: policyString("label", { required: false }).optional(),
  sourceCampaign: policyString("label", { required: false }).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: policyString("number", { required: false, max: 1_000_000_000 }).optional(),
  notes: policyString("note", { required: false }).optional(),
  tags: z.array(safeLabelSchema).max(25).optional(),
  autoAssign: z.boolean().optional()
}).strict().superRefine((d, ctx) => {
  if (!d.name && !d.customerName) {
    ctx.addIssue({ code: "custom", path: ["name"], message: "Lead name is required", params: { rule: "name" } });
  }
});

export const updateLeadSchema = z.object({
  name: safeNameSchema.optional(),
  company: policyString("label", { required: false }).optional(),
  email: policyString("email", { required: false }).optional(),
  phone: phoneSchema.optional(),
  city: policyString("label", { required: false }).optional(),
  status: z.enum(leadStatusValues).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: policyString("number", { required: false, max: 1_000_000_000 }).optional(),
  version: z.coerce.number().int().min(1).optional()
}).strict();

export const updateLeadStatusSchema = z.object({
  status: z.enum(leadStatusValues),
  version: z.coerce.number().int().min(1).optional()
}).strict();

export const assignLeadSchema = z.object({
  userId: idParamSchema,
  leadId: idParamSchema.optional()
}).strict();

export const bulkAssignSchema = z.object({
  leadIds: z.array(idParamSchema).min(1).max(500),
  targetUserId: idParamSchema
}).strict();

export const bulkImportSchema = z.object({
  leads: z.array(z.object({
    name: safeNameSchema.optional(),
    customerName: safeNameSchema.optional(),
    company: policyString("label", { required: false }).optional(),
    email: policyString("email", { required: false }).optional(),
    phone: policyString("phone", { required: false }).optional(),
    city: policyString("label", { required: false }).optional(),
    source: policyString("label", { required: false }).optional(),
    sourceCampaign: policyString("label", { required: false }).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    value: policyString("number", { required: false, max: 1_000_000_000 }).optional()
  }).strict()).min(1).max(500),
  autoAssignToTeam: z.boolean().optional()
}).strict();

export const callLogSchema = z.object({
  duration: policyString("number", { required: false, max: 86400 }).default(0),
  outcome: safeLabelSchema,
  notes: policyString("note", { required: false }).optional().default(""),
  recordingUrl: policyString("url", { required: false }).optional()
}).strict();

export const noteSchema = z.object({
  text: safeNoteSchema
}).strict();

export const followUpSchema = z.object({
  scheduledDate: dateSchema,
  scheduledTime: timeSchema,
  type: policyString("label", { required: false }).optional(),
  notes: policyString("note", { required: false }).optional()
}).strict();

export const updateFollowUpSchema = z.object({
  status: z.enum(["Pending", "Completed", "Cancelled"]).optional(),
  scheduledDate: dateSchema.optional(),
  scheduledTime: timeSchema.optional(),
  notes: policyString("note", { required: false }).optional()
}).strict();

export const exotelCredentialsSchema = z.object({
  apiKey: tokenSchema,
  apiToken: tokenSchema,
  accountSid: tokenSchema,
  subdomain: z.string().trim().min(3).max(200).regex(/^[a-zA-Z0-9.-]+$/, "Invalid subdomain").default("api.exotel.com"),
  virtualNumber: policyString("phone", { required: false }).optional()
}).strict();

export const publicLeadSchema = z.object({
  name: safeNameSchema.optional(),
  full_name: safeNameSchema.optional(),
  fullName: safeNameSchema.optional(),
  first_name: safeNameSchema.optional(),
  last_name: safeNameSchema.optional(),
  phone: policyString("phone", { required: false }).optional(),
  phone_number: policyString("phone", { required: false }).optional(),
  mobile: policyString("phone", { required: false }).optional(),
  tel: policyString("phone", { required: false }).optional(),
  email: policyString("email", { required: false }).optional(),
  email_address: policyString("email", { required: false }).optional(),
  company: policyString("label", { required: false }).optional(),
  message: policyString("note", { required: false }).optional(),
  source: policyString("label", { required: false }).optional(),
  website: policyString("url", { required: false }).optional(),
  country: z.string().trim().regex(/^[A-Z]{2}$/, "Invalid country code").optional(),
  dedupe_action: z.enum(["merge", "skip", "create-and-flag"]).optional(),
  is_test: z.boolean().optional(),
  isTest: z.boolean().optional(),
  _hp_trap: z.string().max(120).optional(),
  honeypot: z.string().max(120).optional(),
  _bot_check: z.string().max(120).optional()
}).strict();

export const leadsQuerySchema = z.object({
  status: z.enum(["ALL", ...leadStatusValues]).optional(),
  priority: z.enum(["ALL", "Low", "Medium", "High", "Urgent"]).optional(),
  source: policyString("label", { required: false }).optional(),
  sourceProvider: policyString("label", { required: false }).optional(),
  campaignId: idParamSchema.optional(),
  assignedTo: z.string().trim().regex(/^(ALL|unassigned|[A-Za-z0-9_-]{2,80})$/, "Invalid assignedTo filter").optional(),
  search: safeSearchSchema.optional(),
  sortBy: z.enum(["createdAt", "updatedAt", "name", "value", "priority", "status"]).optional(),
  sortDir: z.enum(["asc", "desc", "ASC", "DESC"]).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional()
}).strict();

export const dialSchema = z.object({
  agentPhone: policyString("phone", { required: false }).optional()
}).strict();

export const notificationsReadAllSchema = z.object({
  userId: idParamSchema.optional()
}).strict();

export const assignmentRulesSchema = z.object({
  rules: z.array(z.object({
    id: idParamSchema.optional(),
    name: safeLabelSchema.optional(),
    source: policyString("label", { required: false }).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    assignToUserId: idParamSchema.optional(),
    teamId: idParamSchema.optional(),
    active: z.boolean().optional()
  }).strict()).max(100)
}).strict();

export const whatsappSendSchema = z.object({
  leadId: idParamSchema.optional(),
  phone: phoneSchema,
  type: z.enum(["text", "template"]).default("text"),
  text: policyString("note", { required: false }).optional(),
  templateName: policyString("label", { required: false }).optional(),
  languageCode: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, "Invalid language code").optional()
}).strict().superRefine((val, ctx) => {
  if (val.type === "text" && (!val.text || !val.text.trim())) {
    ctx.addIssue({ code: "custom", path: ["text"], message: "Message text cannot be empty.", params: { rule: "note" } });
  }
  if (val.type === "template" && (!val.templateName || !val.templateName.trim())) {
    ctx.addIssue({ code: "custom", path: ["templateName"], message: "Template name is required outside the 24-hour window.", params: { rule: "label" } });
  }
});

export const integrationConfigSchema = z.object({
  appPublicUrl: policyString("url", { required: false }).optional(),
  metaVerifyToken: policyString("token", { required: false }).optional(),
  whatsAppVerifyToken: policyString("token", { required: false }).optional(),
  metaAppSecret: policyString("token", { required: false }).optional(),
  metaAccessToken: policyString("token", { required: false }).optional(),
  whatsAppAccessToken: policyString("token", { required: false }).optional(),
  googleAdsKey: policyString("token", { required: false }).optional(),
  linkedInClientSecret: policyString("token", { required: false }).optional(),
  linkedInAccessToken: policyString("token", { required: false }).optional()
}).strict();

export const eventsQuerySchema = z.object({
  connection_id: idParamSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional()
}).strict();

export const logsQuerySchema = z.object({
  provider: policyString("label", { required: false }).optional(),
  status: policyString("label", { required: false }).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional()
}).strict();

export const dateRangeQuerySchema = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional()
}).strict();

export function validateCsvRowsStrict(rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: "No CSV rows received", field: "rows", rule: "required" };
  }
  if (rows.length > 500) {
    return { ok: false, error: "CSV batch cannot exceed 500 rows", field: "rows", rule: "max_length" };
  }
  const normalizedRows = [];
  for (let idx = 0; idx < rows.length; idx++) {
    const rawRow = rows[idx];
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) {
      return { ok: false, error: `Row ${idx + 1} must be an object`, field: `rows.${idx}`, rule: "type" };
    }
    if (hasForbiddenKeys(rawRow)) {
      return { ok: false, error: "Forbidden object key detected.", field: `rows.${idx}`, rule: "prototype_pollution" };
    }
    const clean = {};
    for (const [k, rawVal] of Object.entries(rawRow)) {
      if (rawVal === undefined || rawVal === null || rawVal === "") continue;
      const lowerKey = String(k).trim().toLowerCase();
      let fieldType = "label";
      if (lowerKey.includes("name") && !lowerKey.includes("company")) fieldType = "name";
      else if (lowerKey.includes("email") || lowerKey.includes("mail")) fieldType = "email";
      else if (lowerKey.includes("phone") || lowerKey.includes("mobile") || lowerKey.includes("tel")) fieldType = "phone";
      else if (lowerKey.includes("note") || lowerKey.includes("message")) fieldType = "note";
      else if (lowerKey === "value" || lowerKey === "deal_value" || lowerKey === "dealvalue") fieldType = "number";
      const res = validateFieldByType(fieldType, rawVal, { required: false });
      if (!res.ok) {
        return {
          ok: false,
          error: `Row ${idx + 1} (${k}): ${res.error}`,
          field: `rows.${idx}.${k}`,
          rule: res.rule || fieldType,
          row: idx + 1
        };
      }
      clean[k] = res.value;
    }
    normalizedRows.push(clean);
  }
  return { ok: true, rows: normalizedRows };
}

function formatZodIssue(issue) {
  const field = issue.path?.length ? issue.path.join(".") : "body";
  const rule = issue.params?.rule || issue.code || "validation";
  return {
    error: issue.message || "Validation failed",
    field,
    rule
  };
}

export function validateBody(schema) {
  return (req, res, next) => {
    if (hasForbiddenKeys(req.body)) {
      return res.status(400).json({
        success: false,
        error: "Forbidden object key detected.",
        field: "body",
        rule: "prototype_pollution",
        requestId: req.requestId
      });
    }
    if (getJsonDepth(req.body) > 10) {
      return res.status(400).json({
        success: false,
        error: "Request JSON nesting exceeds maximum allowed depth.",
        field: "body",
        rule: "json_depth",
        requestId: req.requestId
      });
    }
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const first = formatZodIssue(parsed.error.issues[0] || {});
      return res.status(400).json({
        success: false,
        error: first.error,
        field: first.field,
        rule: first.rule,
        details: parsed.error.issues.map(formatZodIssue),
        requestId: req.requestId
      });
    }
    req.validatedBody = parsed.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query ?? {});
    if (!parsed.success) {
      const first = formatZodIssue(parsed.error.issues[0] || {});
      return res.status(400).json({
        success: false,
        error: first.error,
        field: first.field,
        rule: first.rule,
        requestId: req.requestId
      });
    }
    req.validatedQuery = parsed.data;
    next();
  };
}

export function validateIdParams(paramNames = ["id"]) {
  return (req, res, next) => {
    for (const p of paramNames) {
      if (req.params?.[p] !== undefined) {
        const check = idParamSchema.safeParse(req.params[p]);
        if (!check.success) {
          return res.status(400).json({
            success: false,
            error: "Invalid identifier parameter.",
            field: p,
            rule: "id",
            requestId: req.requestId
          });
        }
      }
    }
    next();
  };
}

export function validateCsvFilePayload({ filename = "", mimeType = "", sizeBytes = 0, rawText = "" }) {
  if (filename && !/^[A-Za-z0-9._-]+\.csv$/i.test(filename.trim())) {
    return { ok: false, error: "Only .csv files with safe filenames are permitted.", field: "filename", rule: "file_extension" };
  }
  if (mimeType && !["text/csv", "application/csv", "application/vnd.ms-excel", "text/plain"].includes(mimeType.toLowerCase())) {
    return { ok: false, error: "Unsupported MIME type; expected text/csv.", field: "mimeType", rule: "file_mime" };
  }
  if (sizeBytes > 2 * 1024 * 1024) {
    return { ok: false, error: "CSV file size exceeds 2MB limit.", field: "file", rule: "file_size" };
  }
  if (rawText && (rawText.includes("\0") || rawText.startsWith("%PDF") || rawText.startsWith("PK\x03\x04") || rawText.startsWith("\x7FELF") || rawText.startsWith("MZ"))) {
    return { ok: false, error: "Invalid file signature for CSV.", field: "file", rule: "file_magic_bytes" };
  }
  return { ok: true };
}

export function escapeCsvCell(value) {
  let str = String(value ?? "").replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str}"`;
}

export { normalizeStrictText, validateFieldByType, isDeltaAllowed, POLICY_RULES };
