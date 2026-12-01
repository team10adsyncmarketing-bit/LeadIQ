import { z } from "zod";

const COMMON_WEAK_PASSWORDS = new Set([
  "password", "password123", "12345678", "123456789", "qwerty123",
  "admin123", "welcome123", "letmein123", "password@123", "admin@123",
  "welcome@123", "qwerty@123", "p@ssword1", "test@1234", "changeme1!"
]);

export function stripHtmlTags(value) {
  if (value === undefined || value === null) return "";
  return String(value)
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?[^>]+(>|$)/g, "")
    .replace(/[\r\0]/g, "")
    .trim();
}

export function stripCrLf(value) {
  return String(value ?? "").replace(/[\r\n\0]+/g, " ").trim();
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

// Name rule: letters, spaces, apostrophe, hyphen only; 2-60 chars; cannot be digits/spaces/punctuation-only
export const safeNameSchema = z
  .string()
  .trim()
  .min(2, "Name must be at least 2 characters")
  .max(60, "Name must be 60 characters or fewer")
  .regex(/^[A-Za-z '-]{2,60}$/, "Name may contain only letters, spaces, apostrophes, and hyphens")
  .refine(val => /[A-Za-z]/.test(val), "Name must contain at least one letter");

export const emailSchema = z
  .string()
  .trim()
  .min(3, "Email is required")
  .max(254, "Email must be 254 characters or fewer")
  .email("Invalid email address");

// Phone rule: 10 digits (India) or valid E.164 (+[1-9]..., 8-15 digits)
export const phoneSchema = z
  .string()
  .trim()
  .max(24, "Phone must be 24 characters or fewer")
  .refine((val) => {
    const compact = val.replace(/[\s\-().]/g, "");
    return /^(?:\+?[1-9]\d{7,14}|[6-9]\d{9}|\d{10})$/.test(compact);
  }, "Phone must be a valid 10-digit number or E.164 format");

export const urlSchema = z
  .string()
  .trim()
  .max(2048, "URL too long")
  .url("Invalid URL")
  .refine(val => /^https?:\/\//i.test(val), "URL must use http:// or https://");

export const cleanText = (maxLen = 1000) =>
  z.string()
    .transform(val => stripHtmlTags(val))
    .refine(val => val.length <= maxLen, `Text must be ${maxLen} characters or fewer`);

// Login password check (allows any characters except leading/trailing whitespace & length bounds)
export const passwordSchema = z
  .string()
  .min(8, "Password must be 8 to 64 characters")
  .max(64, "Password must be 8 to 64 characters")
  .refine(val => val === val.trim(), "Password must not have leading or trailing spaces");

// Strong password creation policy (8-64, upper, lower, digit, special char, no leading/trailing space, non-common)
export const strongPasswordSchema = passwordSchema
  .refine(val => /[A-Z]/.test(val), "Password must include at least one uppercase letter")
  .refine(val => /[a-z]/.test(val), "Password must include at least one lowercase letter")
  .refine(val => /\d/.test(val), "Password must include at least one digit")
  .refine(val => /[^A-Za-z0-9\s]/.test(val), "Password must include at least one special character")
  .refine(val => !COMMON_WEAK_PASSWORDS.has(val.toLowerCase()), "Password is too common; choose a stronger password");

export function checkPasswordPersonalInfo(password, name = "", email = "") {
  const lower = String(password || "").toLowerCase();
  const emailPrefix = String(email || "").split("@")[0].toLowerCase().trim();
  if (emailPrefix.length >= 3 && lower.includes(emailPrefix)) {
    return "Password must not contain your email prefix";
  }
  const tokens = String(name || "").toLowerCase().split(/[\s'-]+/).filter(t => t.length >= 3);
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
  organizationName: safeNameSchema.optional(),
  email: emailSchema,
  password: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Confirm password is required").optional()
}).strict().superRefine((data, ctx) => {
  if (data.confirmPassword !== undefined && data.password !== data.confirmPassword) {
    ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "Passwords do not match" });
  }
  const personalErr = checkPasswordPersonalInfo(data.password, data.name, data.email);
  if (personalErr) {
    ctx.addIssue({ code: "custom", path: ["password"], message: personalErr });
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
  token: z.string().trim().min(10).max(256),
  newPassword: strongPasswordSchema,
  confirmPassword: z.string().min(1, "Confirm password is required")
}).strict().refine(d => d.newPassword === d.confirmPassword, {
  path: ["confirmPassword"],
  message: "Passwords do not match"
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(10).max(4096)
}).strict();

export const forgotPasswordSchema = z.object({
  email: emailSchema
}).strict();

export const createUserSchema = z.object({
  name: safeNameSchema,
  email: emailSchema,
  password: strongPasswordSchema.optional(),
  phone: phoneSchema.optional().or(z.literal("")),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "manager", "agent", "viewer"]).optional(),
  title: cleanText(120).optional(),
  team: cleanText(120).optional()
}).strict();

export const updateUserSchema = z.object({
  name: safeNameSchema.optional(),
  email: emailSchema.optional(),
  phone: phoneSchema.optional().or(z.literal("")),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "manager", "agent", "viewer"]).optional(),
  title: cleanText(120).optional(),
  team: cleanText(120).optional(),
  status: z.enum(["active", "inactive"]).optional()
}).strict();

export const createTeamSchema = z.object({
  teamName: safeNameSchema,
  teamLeader: z.string().trim().max(64).optional().nullable(),
  members: z.array(z.string().trim().max(64)).max(200).optional(),
  region: cleanText(120).optional(),
  targetRevenue: z.coerce.number().min(0).max(1_000_000_000).optional()
}).strict();

export const updateTeamSchema = z.object({
  teamName: safeNameSchema.optional(),
  teamLeader: z.string().trim().max(64).optional().nullable(),
  members: z.array(z.string().trim().max(64)).max(200).optional(),
  region: cleanText(120).optional(),
  targetRevenue: z.coerce.number().min(0).max(1_000_000_000).optional()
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
  company: cleanText(160).optional(),
  email: emailSchema.optional().or(z.literal("")),
  phone: phoneSchema,
  city: cleanText(120).optional(),
  source: cleanText(100).optional(),
  leadSource: cleanText(100).optional(),
  sourceCampaign: cleanText(160).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: z.coerce.number().min(0).max(1_000_000_000).optional(),
  notes: cleanText(1000).optional(),
  tags: z.array(cleanText(60)).max(25).optional(),
  autoAssign: z.boolean().optional()
}).strict().refine(d => Boolean(d.name || d.customerName), {
  message: "Lead name is required"
});

export const updateLeadSchema = z.object({
  name: safeNameSchema.optional(),
  company: cleanText(160).optional(),
  email: emailSchema.optional().or(z.literal("")),
  phone: phoneSchema.optional(),
  city: cleanText(120).optional(),
  status: z.enum(leadStatusValues).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: z.coerce.number().min(0).max(1_000_000_000).optional(),
  version: z.coerce.number().int().min(1).optional()
}).strict();

export const updateLeadStatusSchema = z.object({
  status: z.enum(leadStatusValues),
  version: z.coerce.number().int().min(1).optional()
}).strict();

export const assignLeadSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  leadId: z.string().trim().min(1).max(64).optional()
}).strict();

export const bulkAssignSchema = z.object({
  leadIds: z.array(z.string().trim().min(1).max(64)).min(1).max(500),
  targetUserId: z.string().trim().min(1).max(64)
}).strict();

export const bulkImportSchema = z.object({
  leads: z.array(z.object({
    name: safeNameSchema.optional(),
    customerName: safeNameSchema.optional(),
    company: cleanText(160).optional(),
    email: emailSchema.optional().or(z.literal("")),
    phone: phoneSchema.optional().or(z.literal("")),
    city: cleanText(120).optional(),
    source: cleanText(100).optional(),
    sourceCampaign: cleanText(160).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    value: z.coerce.number().min(0).max(1_000_000_000).optional()
  }).strict()).min(1).max(1000),
  autoAssignToTeam: z.boolean().optional()
}).strict();

export const callLogSchema = z.object({
  duration: z.coerce.number().int().min(0, "Duration cannot be negative").max(86400).default(0),
  outcome: cleanText(80).refine(v => v.length >= 1, "Outcome is required"),
  notes: cleanText(1000).optional().default(""),
  recordingUrl: urlSchema.optional().or(z.literal(""))
}).strict();

export const noteSchema = z.object({
  text: cleanText(1000).refine(v => v.length >= 1, "Note text is required")
}).strict();

export const followUpSchema = z.object({
  scheduledDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date (YYYY-MM-DD)"),
  scheduledTime: z.string().trim().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Invalid time (HH:MM)"),
  type: cleanText(60).optional(),
  notes: cleanText(1000).optional()
}).strict();

export const updateFollowUpSchema = z.object({
  status: z.enum(["Pending", "Completed", "Cancelled"]).optional(),
  scheduledDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date (YYYY-MM-DD)").optional(),
  scheduledTime: z.string().trim().regex(/^\d{2}:\d{2}(:\d{2})?$/, "Invalid time (HH:MM)").optional(),
  notes: cleanText(1000).optional()
}).strict();

export const exotelCredentialsSchema = z.object({
  apiKey: z.string().trim().min(2).max(200),
  apiToken: z.string().trim().min(2).max(200),
  accountSid: z.string().trim().min(2).max(200),
  subdomain: z.string().trim().min(3).max(200).regex(/^[a-zA-Z0-9.-]+$/, "Invalid subdomain").default("api.exotel.com"),
  virtualNumber: phoneSchema.optional().or(z.literal(""))
}).strict();

export const publicLeadSchema = z.object({
  name: safeNameSchema.optional(),
  full_name: safeNameSchema.optional(),
  fullName: safeNameSchema.optional(),
  first_name: safeNameSchema.optional(),
  last_name: safeNameSchema.optional(),
  phone: phoneSchema.optional().or(z.literal("")),
  phone_number: phoneSchema.optional().or(z.literal("")),
  mobile: phoneSchema.optional().or(z.literal("")),
  tel: phoneSchema.optional().or(z.literal("")),
  email: emailSchema.optional().or(z.literal("")),
  email_address: emailSchema.optional().or(z.literal("")),
  company: cleanText(160).optional(),
  message: cleanText(1000).optional(),
  source: cleanText(100).optional(),
  website: urlSchema.optional().or(z.literal("")),
  is_test: z.boolean().optional(),
  isTest: z.boolean().optional(),
  _hp_trap: z.string().optional(),
  honeypot: z.string().optional(),
  _bot_check: z.string().optional()
});

export function validateBody(schema) {
  return (req, res, next) => {
    if (hasForbiddenKeys(req.body)) {
      return res.status(400).json({
        success: false,
        error: "Invalid request payload keys.",
        requestId: req.requestId
      });
    }
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map(i => ({
        path: i.path.join("."),
        message: i.message
      }));
      return res.status(400).json({
        success: false,
        error: issues[0]?.message || "Validation failed",
        details: issues,
        requestId: req.requestId
      });
    }
    req.validatedBody = parsed.data;
    next();
  };
}

export function escapeCsvCell(value) {
  let str = String(value ?? "").replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str}"`;
}
