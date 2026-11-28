import { z } from "zod";

// Free-text name fields allow only letters, spaces, and underscores per security policy
export const safeNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(120, "Name must be 120 characters or fewer")
  .regex(/^[A-Za-z _]+$/, "Name may contain only letters, spaces, and underscores");

export const emailSchema = z
  .string()
  .trim()
  .min(3)
  .max(254, "Email must be 254 characters or fewer")
  .email("Invalid email address");

export const phoneSchema = z
  .string()
  .trim()
  .min(7, "Phone must contain at least 7 characters")
  .max(24, "Phone must be 24 characters or fewer")
  .regex(/^[+\d\s\-().]{7,24}$/, "Invalid phone number format");

export const urlSchema = z
  .string()
  .trim()
  .max(2048)
  .url("Invalid URL")
  .refine(val => /^https?:\/\//i.test(val), "URL must use http:// or https://");

// Passwords are exempt from the name character restriction
export const passwordSchema = z
  .string()
  .min(6, "Password must be at least 6 characters")
  .max(200, "Password must be 200 characters or fewer");

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema
});

export const registerSchema = z.object({
  name: safeNameSchema,
  organizationName: safeNameSchema.optional(),
  email: emailSchema,
  password: passwordSchema
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(10).max(4096)
});

export const createUserSchema = z.object({
  name: safeNameSchema,
  email: emailSchema,
  password: passwordSchema.optional(),
  phone: phoneSchema.optional().or(z.literal("")),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "agent", "viewer"]).optional(),
  title: z.string().trim().max(120).optional(),
  team: z.string().trim().max(120).optional()
});

export const updateUserSchema = z.object({
  name: safeNameSchema.optional(),
  email: emailSchema.optional(),
  phone: phoneSchema.optional(),
  role: z.enum(["Admin", "Team Leader", "Sales Executive", "admin", "super_admin", "team_leader", "agent", "viewer"]).optional(),
  title: z.string().trim().max(120).optional(),
  team: z.string().trim().max(120).optional(),
  status: z.enum(["active", "inactive"]).optional()
});

export const createTeamSchema = z.object({
  teamName: safeNameSchema,
  teamLeader: z.string().trim().max(64).optional().nullable(),
  members: z.array(z.string().trim().max(64)).max(200).optional(),
  region: z.string().trim().max(120).optional(),
  targetRevenue: z.coerce.number().min(0).max(1_000_000_000).optional()
});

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
  company: z.string().trim().max(160).optional(),
  email: emailSchema.optional().or(z.literal("")),
  phone: phoneSchema,
  city: z.string().trim().max(120).optional(),
  source: z.string().trim().max(100).optional(),
  leadSource: z.string().trim().max(100).optional(),
  sourceCampaign: z.string().trim().max(160).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: z.coerce.number().min(0).max(1_000_000_000).optional(),
  tags: z.array(z.string().trim().max(60)).max(25).optional(),
  autoAssign: z.boolean().optional()
}).refine(d => Boolean(d.name || d.customerName), {
  message: "Lead name is required"
});

export const updateLeadSchema = z.object({
  name: safeNameSchema.optional(),
  company: z.string().trim().max(160).optional(),
  email: emailSchema.optional().or(z.literal("")),
  phone: phoneSchema.optional(),
  city: z.string().trim().max(120).optional(),
  status: z.enum(leadStatusValues).optional(),
  priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
  value: z.coerce.number().min(0).max(1_000_000_000).optional(),
  notes: z.any().optional()
});

export const updateLeadStatusSchema = z.object({
  status: z.enum(leadStatusValues)
});

export const assignLeadSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  leadId: z.string().trim().min(1).max(64).optional()
});

export const bulkAssignSchema = z.object({
  leadIds: z.array(z.string().trim().min(1).max(64)).min(1).max(500),
  targetUserId: z.string().trim().min(1).max(64)
});

export const bulkImportSchema = z.object({
  leads: z.array(z.object({
    name: safeNameSchema.optional(),
    customerName: safeNameSchema.optional(),
    company: z.string().trim().max(160).optional(),
    email: emailSchema.optional().or(z.literal("")),
    phone: phoneSchema.optional().or(z.literal("")),
    city: z.string().trim().max(120).optional(),
    source: z.string().trim().max(100).optional(),
    sourceCampaign: z.string().trim().max(160).optional(),
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).optional(),
    value: z.coerce.number().min(0).max(1_000_000_000).optional()
  })).min(1).max(1000),
  autoAssignToTeam: z.boolean().optional()
});

export const callLogSchema = z.object({
  duration: z.coerce.number().int().min(0).max(86400).default(0),
  outcome: z.string().trim().min(1).max(80),
  notes: z.string().trim().max(4000).optional().default(""),
  recordingUrl: urlSchema.optional().or(z.literal(""))
});

export const noteSchema = z.object({
  text: z.string().trim().min(1, "Note text is required").max(4000)
});

export const followUpSchema = z.object({
  scheduledDate: z.string().trim().min(4).max(32),
  scheduledTime: z.string().trim().min(2).max(16),
  type: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(2000).optional()
});

export const exotelCredentialsSchema = z.object({
  apiKey: z.string().trim().min(2).max(200),
  apiToken: z.string().trim().min(2).max(200),
  accountSid: z.string().trim().min(2).max(200),
  subdomain: z.string().trim().min(3).max(200).regex(/^[a-zA-Z0-9.-]+$/, "Invalid subdomain").default("api.exotel.com"),
  virtualNumber: phoneSchema.optional().or(z.literal(""))
});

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
  company: z.string().trim().max(160).optional(),
  message: z.string().trim().max(4000).optional(),
  source: z.string().trim().max(100).optional(),
  website: urlSchema.optional().or(z.literal("")),
  is_test: z.boolean().optional(),
  isTest: z.boolean().optional(),
  _hp_trap: z.string().optional(),
  honeypot: z.string().optional(),
  _bot_check: z.string().optional()
}).passthrough();

export function validateBody(schema) {
  return (req, res, next) => {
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
