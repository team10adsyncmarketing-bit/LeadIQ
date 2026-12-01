import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { v4 as uuidv4 } from "uuid";

const DB_PATH = import.meta?.url
  ? path.join(path.dirname(fileURLToPath(import.meta.url)), "../../data/db.json")
  : "";

class PersistentDataStore {
  constructor() {
    this.roundRobinIndex = 0;
    this.persistenceAdapter = null;
    this.hydrated = false;
    if (!globalThis.__CLOUDFLARE_WORKER__) {
      this.load();
    }
  }

  setPersistenceAdapter(adapter) {
    this.persistenceAdapter = adapter;
  }

  hydrateFromObject(parsed) {
    if (!parsed || typeof parsed !== "object") {
      this.initEmpty();
      this.hydrated = true;
      return;
    }
    this.users = parsed.users || [];
    this.teams = parsed.teams || [];
    this.leads = parsed.leads || [];
    this.activities = parsed.activities || [];
    this.followUps = parsed.followUps || [];
    this.notifications = parsed.notifications || [];
    this.ingestionLogs = parsed.ingestionLogs || [];
    this.assignmentRules = parsed.assignmentRules || [
      {
        id: "rule_whatsapp_direct",
        name: "Route WhatsApp to Inbound Rep",
        enabled: true,
        priority: 1,
        condition: { field: "source", operator: "equals", value: "WhatsApp" },
        action: { type: "assign_user", targetId: "usr_rep_2" }
      },
      {
        id: "rule_meta_high_priority",
        name: "Route Social Ads to Team",
        enabled: true,
        priority: 2,
        condition: { field: "source", operator: "contains", value: "Ads" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      },
      {
        id: "rule_indiamart",
        name: "Route IndiaMART Leads",
        enabled: true,
        priority: 3,
        condition: { field: "source", operator: "equals", value: "IndiaMART" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      },
      {
        id: "rule_justdial",
        name: "Route Justdial Leads",
        enabled: true,
        priority: 4,
        condition: { field: "source", operator: "equals", value: "Justdial" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      }
    ];
    const defaultConns = this.getDefaultConnections();
    this.connections = parsed.connections || defaultConns;
    defaultConns.forEach(defConn => {
      if (!this.connections.some(c => c.id === defConn.id)) {
        this.connections.push(defConn);
      }
    });
    this.events = parsed.events || [];
    this.apiKeys = parsed.apiKeys || [];
    this.fieldMappings = parsed.fieldMappings || {};
    this.socialConnections = parsed.socialConnections || [];
    this.socialSources = parsed.socialSources || [];
    this.organizations = parsed.organizations || [
      {
        id: "default_tenant",
        name: "LeadIQ Default Organization",
        public_key: "org_default_public",
        webhook_signing_secret: "whsig_default_tenant_2026",
        default_country: process.env.DEFAULT_COUNTRY || "IN",
        timezone: process.env.TIMEZONE || "Asia/Kolkata",
        settings: {},
        created_at: new Date().toISOString()
      }
    ];
    this.integrations = parsed.integrations || [];
    this.integrationTokens = parsed.integrationTokens || [];
    this.leadSources = parsed.leadSources || [];
    this.campaigns = parsed.campaigns || [];
    this.webhookEvents = parsed.webhookEvents || [];
    this.whatsappMessages = parsed.whatsappMessages || [];
    this.settings = parsed.settings || {
      apiKey: "lf_live_" + uuidv4().replace(/-/g, "").slice(0, 20),
      metaVerifyToken: "leadflow_meta_verify_secret_2026",
      metaAppSecret: "",
      metaAccessToken: "",
      googleAdsKey: "leadflow_google_ads_key_2026",
      whatsAppVerifyToken: "leadflow_whatsapp_verify_2026",
      whatsAppAccessToken: "",
      whatsAppPhoneNumberId: "",
      linkedInClientId: "",
      linkedInClientSecret: "",
      linkedInAccessToken: "",
      autoAssignNewLeads: true,
      assignmentMethod: "rules",
      appPublicUrl: process.env.APP_PUBLIC_URL || ""
    };
    this.hydrated = true;
  }

  load() {
    try {
      if (DB_PATH && fs.existsSync(DB_PATH)) {
        const raw = fs.readFileSync(DB_PATH, "utf-8");
        const parsed = JSON.parse(raw);
        this.hydrateFromObject(parsed);
      } else {
        this.initEmpty();
        this.hydrated = true;
      }
    } catch (err) {
      console.error("[DataStore] Error loading db.json, initializing clean state:", err);
      this.initEmpty();
      this.hydrated = true;
    }
  }

  getDefaultConnections() {
    return [
      {
        id: "conn_universal_webhook",
        org_id: "default_tenant",
        type: "universal_webhook",
        name: "Universal Webhook",
        category: "Automation",
        description: "Connect any external website, form, or custom backend in 60 seconds with auto-mapping.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_indiamart",
        org_id: "default_tenant",
        type: "indiamart",
        name: "IndiaMART BuyLead Push API",
        category: "B2B India",
        description: "Real-time push ingestion of high-intent buyers, enquiries, and BuyLeads from IndiaMART.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_justdial",
        org_id: "default_tenant",
        type: "justdial",
        name: "Justdial Lead Sync API",
        category: "Local Search",
        description: "Instant webhook capture for local phone calls and category enquiries from Justdial.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_facebook_leads",
        org_id: "default_tenant",
        type: "facebook_leads",
        name: "Facebook & Instagram Lead Ads",
        category: "Ads",
        description: "Official Meta Graph API webhook subscription with instant real-time lead capture.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "not_connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_google_sheets",
        org_id: "default_tenant",
        type: "google_sheets",
        name: "Google Sheets & Google Forms",
        category: "Forms",
        description: "Push new Google Form submissions and Spreadsheet rows instantly via Google Apps Script.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_zapier",
        org_id: "default_tenant",
        type: "zapier",
        name: "Zapier / Make / n8n",
        category: "Automation",
        description: "Plug into 5,000+ business applications via automated webhooks or REST API keys.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_website_embed",
        org_id: "default_tenant",
        type: "website_embed",
        name: "Website Form Embed & Script",
        category: "Website",
        description: "Embed our spam-protected HTML form or drop a 1-line script into your existing site.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_wordpress",
        org_id: "default_tenant",
        type: "wordpress",
        name: "WordPress / Elementor / CF7",
        category: "Website",
        description: "Send leads directly from Elementor Pro, Contact Form 7, or WPForms via webhook action.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_typeform",
        org_id: "default_tenant",
        type: "typeform",
        name: "Typeform / Calendly",
        category: "Forms",
        description: "Auto-detect multi-step survey answers and scheduled meetings directly into CRM.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_whatsapp_click",
        org_id: "default_tenant",
        type: "whatsapp_click",
        name: "WhatsApp Click-to-Chat & QR",
        category: "Messaging",
        description: "Instant wa.me link & QR code generator with source tagging and auto-responder trigger.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_call_to_lead",
        org_id: "default_tenant",
        type: "call_to_lead",
        name: "Missed Call / Twilio / Exotel",
        category: "Messaging",
        description: "Instantly create high-priority leads from incoming callers or virtual IVR numbers.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      },
      {
        id: "conn_csv_import",
        org_id: "default_tenant",
        type: "csv_import",
        name: "CSV / Excel Bulk Import",
        category: "Import",
        description: "Drag-and-drop spreadsheets with auto-mapping, duplicate report, and rollback undo.",
        secret: "whsec_" + uuidv4().replace(/-/g, "").slice(0, 24),
        status: "connected",
        lead_count: 0,
        last_event_at: null,
        created_at: new Date().toISOString()
      }
    ];
  }

  initEmpty() {
    this.users = [
      {
        id: "usr_admin",
        name: "Aditya Verma",
        email: "admin@leadiq.in",
        role: "Admin",
        title: "Head of Sales Operations",
        avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80",
        phone: "+91 98201 12345",
        team: "Executive Leadership",
        status: "active"
      },
      {
        id: "usr_tl_1",
        name: "Rajesh Nair",
        email: "rajesh.nair@leadiq.in",
        role: "Team Leader",
        title: "Sales Team Leader",
        avatar: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80",
        phone: "+91 98112 34567",
        team: "India Inbound Sales Squad",
        status: "active"
      },
      {
        id: "usr_rep_1",
        name: "Rohan Mehta",
        email: "rohan.mehta@leadiq.in",
        role: "Sales Executive",
        title: "Senior Sales Executive",
        avatar: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
        phone: "+91 98450 98765",
        team: "India Inbound Sales Squad",
        status: "active",
        capacity: 25,
        metrics: {
          callsToday: 0,
          convertedMonth: 0,
          targetMonth: 15
        }
      },
      {
        id: "usr_rep_2",
        name: "Priya Sharma",
        email: "priya.sharma@leadiq.in",
        role: "Sales Executive",
        title: "Inbound Lead Specialist",
        avatar: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150&auto=format&fit=crop&q=80",
        phone: "+91 98765 43210",
        team: "India Inbound Sales Squad",
        status: "active",
        capacity: 25,
        metrics: {
          callsToday: 0,
          convertedMonth: 0,
          targetMonth: 15
        }
      }
    ];
    this.teams = [
      {
        id: "team_direct_01",
        teamName: "India Inbound Sales Squad",
        teamLeader: "usr_tl_1",
        leaderName: "Rajesh Nair",
        members: ["usr_rep_1", "usr_rep_2"],
        region: "India (Pan-India)",
        targetRevenue: 2500000,
        currentRevenue: 0
      }
    ];
    this.leads = [];
    this.activities = [];
    this.followUps = [];
    this.notifications = [];
    this.ingestionLogs = [];
    this.connections = this.getDefaultConnections();
    this.events = [];
    this.apiKeys = [];
    this.fieldMappings = {};
    this.socialConnections = [];
    this.socialSources = [];
    this.organizations = [
      {
        id: "default_tenant",
        name: "LeadIQ Default Organization",
        public_key: "org_default_public",
        webhook_signing_secret: "whsig_" + uuidv4().replace(/-/g, "").slice(0, 24),
        default_country: process.env.DEFAULT_COUNTRY || "IN",
        timezone: process.env.TIMEZONE || "Asia/Kolkata",
        settings: {},
        created_at: new Date().toISOString()
      }
    ];
    this.integrations = [];
    this.integrationTokens = [];
    this.leadSources = [];
    this.campaigns = [];
    this.webhookEvents = [];
    this.whatsappMessages = [];
    this.assignmentRules = [
      {
        id: "rule_whatsapp_direct",
        name: "Route WhatsApp to Inbound Rep",
        enabled: true,
        priority: 1,
        condition: { field: "source", operator: "equals", value: "WhatsApp" },
        action: { type: "assign_user", targetId: "usr_rep_2" }
      },
      {
        id: "rule_meta_high_priority",
        name: "Route Social Ads to Team",
        enabled: true,
        priority: 2,
        condition: { field: "source", operator: "contains", value: "Ads" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      },
      {
        id: "rule_indiamart",
        name: "Route IndiaMART Leads",
        enabled: true,
        priority: 3,
        condition: { field: "source", operator: "equals", value: "IndiaMART" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      },
      {
        id: "rule_justdial",
        name: "Route Justdial Leads",
        enabled: true,
        priority: 4,
        condition: { field: "source", operator: "equals", value: "Justdial" },
        action: { type: "round_robin_team", targetId: "team_direct_01" }
      }
    ];
    this.settings = {
      apiKey: "lf_live_" + uuidv4().replace(/-/g, "").slice(0, 20),
      metaVerifyToken: "leadflow_meta_verify_secret_2026",
      metaAppSecret: "",
      metaAccessToken: "",
      googleAdsKey: "leadflow_google_ads_key_2026",
      whatsAppVerifyToken: "leadflow_whatsapp_verify_2026",
      whatsAppAccessToken: "",
      whatsAppPhoneNumberId: "",
      linkedInClientId: "",
      linkedInClientSecret: "",
      linkedInAccessToken: "",
      autoAssignNewLeads: true,
      assignmentMethod: "rules",
      appPublicUrl: process.env.APP_PUBLIC_URL || ""
    };
    this.save();
  }

  serialize() {
    return {
      users: this.users,
      teams: this.teams,
      leads: this.leads,
      activities: this.activities,
      followUps: this.followUps,
      notifications: this.notifications,
      ingestionLogs: this.ingestionLogs,
      connections: this.connections,
      events: this.events,
      apiKeys: this.apiKeys,
      fieldMappings: this.fieldMappings,
      socialConnections: this.socialConnections,
      socialSources: this.socialSources,
      organizations: this.organizations,
      integrations: this.integrations,
      integrationTokens: this.integrationTokens,
      leadSources: this.leadSources,
      campaigns: this.campaigns,
      webhookEvents: this.webhookEvents,
      whatsappMessages: this.whatsappMessages,
      assignmentRules: this.assignmentRules,
      settings: this.settings
    };
  }

  save() {
    try {
      const data = this.serialize();
      if (this.persistenceAdapter && typeof this.persistenceAdapter.save === "function") {
        this.persistenceAdapter.save(data);
        if (this.persistenceAdapter.skipLocalFs !== false) return;
      }
      if (!DB_PATH) return;
      const dir = path.dirname(DB_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), "utf-8");
    } catch (err) {
      console.error("[DataStore] Failed to persist store:", err);
    }
  }

  // --- Settings & Integrations ---
  getSettings() {
    return this.settings;
  }

  updateSettings(updates) {
    Object.assign(this.settings, updates);
    this.save();
    return this.settings;
  }

  // --- Users ---
  sanitizeUser(u) {
    if (!u) return null;
    const { password_hash: _ph, ...safe } = u;
    return safe;
  }

  getUsers() {
    return this.users.map(u => this.sanitizeUser(u));
  }

  getUsersForOrg(orgId = "default_tenant") {
    return this.users
      .filter(u => (u.organization_id || u.org_id || "default_tenant") === orgId)
      .map(u => this.sanitizeUser(u));
  }

  getUserById(id, orgId = null) {
    return this.users.find(
      u => u.id === id && (!orgId || (u.organization_id || u.org_id || "default_tenant") === orgId)
    );
  }

  getUserByEmail(email) {
    if (!email) return null;
    return this.users.find(u => u.email?.toLowerCase() === email.toLowerCase().trim()) || null;
  }

  getSalesExecutives(orgId = null) {
    return this.users.filter(
      u => u.role === "Sales Executive" && u.status === "active" &&
        (!orgId || (u.organization_id || u.org_id || "default_tenant") === orgId)
    );
  }

  createUser(userData) {
    const orgId = userData.organization_id || userData.org_id || "default_tenant";
    const newUser = {
      id: userData.id || `usr_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      org_id: orgId,
      status: "active",
      avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
      capacity: 25,
      metrics: { callsToday: 0, convertedMonth: 0, targetMonth: 15 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...userData
    };
    this.users.push(newUser);
    this.save();
    return this.sanitizeUser(newUser);
  }

  updateUser(id, updates, orgId = null) {
    const user = this.getUserById(id, orgId);
    if (!user) return null;
    Object.assign(user, updates, { updatedAt: new Date().toISOString() });
    this.save();
    return this.sanitizeUser(user);
  }

  deleteUser(id, orgId = null) {
    const idx = this.users.findIndex(
      u => u.id === id && (!orgId || (u.organization_id || u.org_id || "default_tenant") === orgId)
    );
    if (idx !== -1) {
      const deleted = this.users.splice(idx, 1)[0];
      this.save();
      return this.sanitizeUser(deleted);
    }
    return null;
  }

  // --- Teams ---
  getTeams() {
    return this.teams;
  }

  getTeamsForOrg(orgId = "default_tenant") {
    return this.teams.filter(t => (t.organization_id || t.org_id || "default_tenant") === orgId);
  }

  getTeamById(id, orgId = null) {
    return this.teams.find(
      t => t.id === id && (!orgId || (t.organization_id || t.org_id || "default_tenant") === orgId)
    );
  }

  createTeam(teamData) {
    const orgId = teamData.organization_id || teamData.org_id || "default_tenant";
    const newTeam = {
      id: `team_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      org_id: orgId,
      members: [],
      targetRevenue: 200000,
      currentRevenue: 0,
      createdAt: new Date().toISOString(),
      ...teamData
    };
    this.teams.push(newTeam);
    this.save();
    return newTeam;
  }

  updateTeam(id, updates, orgId = null) {
    const team = this.getTeamById(id, orgId);
    if (!team) return null;
    Object.assign(team, updates, { updatedAt: new Date().toISOString() });
    this.save();
    return team;
  }

  deleteTeam(id, orgId = null) {
    const idx = this.teams.findIndex(
      t => t.id === id && (!orgId || (t.organization_id || t.org_id || "default_tenant") === orgId)
    );
    if (idx !== -1) {
      const deleted = this.teams.splice(idx, 1)[0];
      this.save();
      return deleted;
    }
    return null;
  }

  // --- Leads ---
  getLeads(filters = {}) {
    let result = (this.leads || []).filter(l => !l.deletedAt && !l.deleted_at);

    if (filters.search && String(filters.search).trim()) {
      const q = String(filters.search).trim().toLowerCase();
      result = result.filter(l =>
        l.name?.toLowerCase().includes(q) ||
        l.customerName?.toLowerCase().includes(q) ||
        l.company?.toLowerCase().includes(q) ||
        l.email?.toLowerCase().includes(q) ||
        l.phone?.toLowerCase().includes(q) ||
        l.city?.toLowerCase().includes(q)
      );
    }

    if (filters.status && filters.status !== "ALL") {
      result = result.filter(l => l.status === filters.status);
    }

    if (filters.priority && filters.priority !== "ALL") {
      result = result.filter(l => l.priority === filters.priority);
    }

    if (filters.source && filters.source !== "ALL") {
      result = result.filter(l => (l.source === filters.source || l.leadSource === filters.source));
    }

    if (filters.assignedTo) {
      if (filters.assignedTo === "unassigned") {
        result = result.filter(l => !l.assignedTo);
      } else if (filters.assignedTo !== "ALL") {
        result = result.filter(l => l.assignedTo === filters.assignedTo);
      }
    }

    const ALLOWED_SORT = new Set(["createdAt", "updatedAt", "name", "value", "priority", "status"]);
    const sortBy = ALLOWED_SORT.has(filters.sortBy) ? filters.sortBy : "createdAt";
    const dir = String(filters.sortDir || "desc").toLowerCase() === "asc" ? 1 : -1;

    return result.sort((a, b) => {
      if (sortBy === "value") return dir * ((Number(a.value) || 0) - (Number(b.value) || 0));
      if (sortBy === "name" || sortBy === "status" || sortBy === "priority") {
        return dir * String(a[sortBy] || "").localeCompare(String(b[sortBy] || ""));
      }
      return dir * (new Date(a[sortBy] || a.createdAt || 0) - new Date(b[sortBy] || b.createdAt || 0));
    });
  }

  getLeadById(id, { includeDeleted = false } = {}) {
    return (this.leads || []).find(l => (l.id === id || l._id === id) && (includeDeleted || (!l.deletedAt && !l.deleted_at)));
  }

  revokeTokenHash(tokenHash, expiresAt = null) {
    if (!this.revokedTokenHashes) this.revokedTokenHashes = new Map();
    this.revokedTokenHashes.set(tokenHash, expiresAt ? new Date(expiresAt).getTime() : Date.now() + 30 * 86400 * 1000);
  }

  isTokenHashRevoked(tokenHash) {
    if (!this.revokedTokenHashes) return false;
    const exp = this.revokedTokenHashes.get(tokenHash);
    if (!exp) return false;
    if (Date.now() > exp) {
      this.revokedTokenHashes.delete(tokenHash);
      return false;
    }
    return true;
  }

  saveResetTokenMem(tokenHash, organizationId, userId, expiresAt) {
    if (!this.resetTokenCache) this.resetTokenCache = new Map();
    this.resetTokenCache.set(tokenHash, { organizationId, userId, expiresAt: new Date(expiresAt).getTime(), used: false });
  }

  consumeResetTokenMem(tokenHash) {
    if (!this.resetTokenCache) return null;
    const entry = this.resetTokenCache.get(tokenHash);
    if (!entry || entry.used || Date.now() > entry.expiresAt) return null;
    entry.used = true;
    return { organizationId: entry.organizationId, userId: entry.userId };
  }

  findLeadByContact(email, phone) {
    const normEmail = email ? email.trim().toLowerCase() : null;
    const normPhone = phone ? phone.replace(/[^0-9+]/g, "") : null;

    return this.leads.find(l => {
      if (normEmail && l.email && l.email.trim().toLowerCase() === normEmail) return true;
      if (normPhone && l.phone && l.phone.replace(/[^0-9+]/g, "") === normPhone && normPhone.length > 6) return true;
      return false;
    });
  }

  addLead(data) {
    return this.createLead(data);
  }

  createLead(data) {
    const id = `lead_${uuidv4().slice(0, 8)}`;
    const fullName = data.full_name || data.name || data.customerName || "Inbound Prospect";
    const nameParts = fullName.trim().split(/\s+/);
    const firstName = data.first_name || nameParts[0] || "";
    const lastName = data.last_name || nameParts.slice(1).join(" ") || "";
    const source = data.source || data.leadSource || "Website";

    let platform = data.source_platform;
    if (!platform) {
      const sLower = source.toLowerCase();
      if (sLower.includes("meta") || sLower.includes("facebook") || sLower.includes("instagram")) platform = "meta";
      else if (sLower.includes("google")) platform = "google";
      else if (sLower.includes("whatsapp")) platform = "whatsapp";
      else if (sLower.includes("linkedin")) platform = "linkedin";
      else if (sLower.includes("indiamart")) platform = "indiamart";
      else if (sLower.includes("justdial")) platform = "justdial";
      else if (sLower.includes("csv") || sLower.includes("excel")) platform = "csv";
      else platform = "website";
    }

    const assignedEmployeeId = data.assigned_employee_id || data.assignedTo || null;
    const assignedTeamId = data.assigned_team_id || null;

    const initialHistory = [];
    if (assignedEmployeeId) {
      initialHistory.push({
        assignedTo: assignedEmployeeId,
        assignedTeam: assignedTeamId,
        assignedBy: data.assignedBy || "Auto Assignment Engine",
        timestamp: new Date().toISOString(),
        reason: data.assignmentReason || "Inbound distribution rule"
      });
    }

    const isTestLead = Boolean(
      data.isTest ||
      data.tags?.includes("Test Lead") ||
      (data.sourceCampaign && data.sourceCampaign.toLowerCase().includes("test")) ||
      (data.metadata && data.metadata.is_test)
    );

    const orgId = data.organization_id || data.tenant_id || data.org_id || "default_tenant";

    const newLead = {
      // Primary Unified Schema Keys
      id,
      _id: id,
      organization_id: orgId,
      org_id: orgId,
      tenant_id: orgId,
      full_name: fullName,
      first_name: firstName,
      last_name: lastName,
      email: data.email ? data.email.trim().toLowerCase() : "",
      phone: data.phone ? data.phone.trim() : "",
      phoneE164: data.phoneE164 || (data.phone ? data.phone.trim() : ""),
      company: data.company || "Individual / Self",
      job_title: data.job_title || data.jobTitle || "",
      website: data.website || "",
      message: data.message || "",
      source,
      source_provider: data.source_provider || platform,
      source_platform: platform,
      source_account_id: data.source_account_id || "",
      source_form_id: data.source_form_id || "",
      form_id: data.form_id || data.source_form_id || "",
      external_lead_id: data.external_lead_id || data.metadata?.leadgen_id || data.metadata?.lead_id || "",
      raw_payload: data.raw_payload || {},
      campaign_id: data.campaign_id || "",
      campaign_name: data.campaign_name || data.sourceCampaign || "Default Campaign",
      ad_id: data.ad_id || "",
      landing_page: data.landing_page || data.landingPage || "",
      custom_fields: data.custom_fields || {},
      consent_information: data.consent_information || {
        consentGranted: true,
        optInMethod: "form_submission",
        timestamp: new Date().toISOString()
      },
      status: data.status || (assignedEmployeeId ? "Assigned" : "New"),
      priority: data.priority || "High",
      value: Number(data.value) || 15000,
      assigned_employee_id: assignedEmployeeId,
      assigned_team_id: assignedTeamId,
      assignment_history: initialHistory,
      isTest: isTestLead,

      // Backward-Compatibility Aliases
      name: fullName,
      customerName: fullName,
      leadSource: source,
      sourceCampaign: data.campaign_name || data.sourceCampaign || "Default Campaign",
      city: data.city || "Direct Inbound",
      assignedTo: assignedEmployeeId,
      assignedBy: data.assignedBy || null,
      assignedAt: assignedEmployeeId ? new Date().toISOString() : null,
      tags: data.tags || (isTestLead ? [source, "Test Lead"] : [source]),
      notes: data.notes || [],
      callsCount: 0,
      first_contacted_at: null,
      last_contacted_at: null,
      lastContactedAt: null,
      next_follow_up_at: null,
      converted_at: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      metadata: data.metadata || {}
    };

    this.leads.unshift(newLead);
    this.save();
    return newLead;
  }

  updateLead(id, updates) {
    const lead = this.getLeadById(id);
    if (!lead) return null;

    Object.assign(lead, updates, { updatedAt: new Date().toISOString() });
    if (updates.name || updates.full_name) {
      lead.name = updates.full_name || updates.name;
      lead.customerName = lead.name;
      lead.full_name = lead.name;
    }
    if (updates.source || updates.leadSource) {
      lead.source = updates.source || updates.leadSource;
      lead.leadSource = lead.source;
    }
    if (updates.assignedTo !== undefined || updates.assigned_employee_id !== undefined) {
      lead.assignedTo = updates.assignedTo || updates.assigned_employee_id || null;
      lead.assigned_employee_id = lead.assignedTo;
    }

    this.save();
    return lead;
  }

  deleteLead(id) {
    const idx = this.leads.findIndex(l => l.id === id || l._id === id);
    if (idx !== -1) {
      const deleted = this.leads.splice(idx, 1)[0];
      this.save();
      return deleted;
    }
    return null;
  }

  clearTestLeads() {
    const beforeCount = this.leads.length;
    this.leads = this.leads.filter(l =>
      !l.isTest &&
      !l.tags?.includes("Test Lead") &&
      !l.sourceCampaign?.toLowerCase().includes("test")
    );
    const removedCount = beforeCount - this.leads.length;
    this.save();
    return { removedCount, remainingCount: this.leads.length };
  }

  clearAllLeads() {
    this.leads = [];
    this.activities = [];
    this.followUps = [];
    this.notifications = [];
    this.ingestionLogs = [];
    this.events = [];
    this.socialConnections = [];
    this.socialSources = [];
    if (this.connections) {
      this.connections.forEach(c => {
        c.lead_count = 0;
        c.last_event_at = null;
      });
    }
    if (this.users) {
      this.users.forEach(u => {
        if (u.metrics) {
          u.metrics.callsToday = 0;
          u.metrics.convertedMonth = 0;
        }
      });
    }
    this.save();
  }

  reset() {
    this.clearAllLeads();
    this.apiKeys = [];
    this.save();
    return true;
  }

  // --- Ingestion Logs ---
  getIngestionLogs(limit = 100, filter = {}) {
    let list = [...this.ingestionLogs];
    if (filter.provider && filter.provider !== "ALL") {
      list = list.filter(l => l.provider === filter.provider);
    }
    if (filter.status && filter.status !== "ALL") {
      list = list.filter(l => l.status === filter.status);
    }
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit);
  }

  addIngestionLog(logData) {
    const id = `evt_${uuidv4().slice(0, 10)}`;
    const log = {
      id,
      createdAt: new Date().toISOString(),
      status: logData.status || "Received",
      provider: logData.provider || "generic",
      deliveryId: logData.deliveryId || id,
      externalLeadId: logData.externalLeadId || null,
      leadId: logData.leadId || null,
      leadName: logData.leadName || null,
      payloadSnippet: logData.payloadSnippet || null,
      errorMessage: logData.errorMessage || null,
      isTest: Boolean(logData.isTest)
    };
    this.ingestionLogs.unshift(log);
    if (this.ingestionLogs.length > 500) {
      this.ingestionLogs = this.ingestionLogs.slice(0, 500);
    }
    this.save();
    return log;
  }

  // --- Assignment Rules ---
  getAssignmentRules() {
    return this.assignmentRules || [];
  }

  saveAssignmentRules(rules) {
    this.assignmentRules = rules;
    this.save();
    return this.assignmentRules;
  }

  // --- Activities ---
  getActivities(limit = 100) {
    return [...this.activities]
      .sort((a, b) => new Date(b.timestamp || b.timeStamp) - new Date(a.timestamp || a.timeStamp))
      .slice(0, limit);
  }

  getActivitiesForOrg(orgId = "default_tenant", limit = 100) {
    return [...this.activities]
      .filter(a => (a.organization_id || a.org_id || "default_tenant") === orgId)
      .sort((a, b) => new Date(b.timestamp || b.timeStamp) - new Date(a.timestamp || a.timeStamp))
      .slice(0, limit);
  }

  addActivity(activityData) {
    const id = `act_${uuidv4().slice(0, 8)}`;
    const timestamp = new Date().toISOString();
    const orgId = activityData.organization_id || activityData.org_id || "default_tenant";
    const newActivity = {
      id,
      _id: id,
      organization_id: orgId,
      org_id: orgId,
      timestamp,
      timeStamp: timestamp,
      badgeColor: activityData.badgeColor || "primary",
      ...activityData
    };
    this.activities.unshift(newActivity);
    this.save();
    return newActivity;
  }

  // --- Follow-ups ---
  getFollowUps(userId = null) {
    let list = [...this.followUps];
    if (userId) {
      list = list.filter(f => f.userId === userId || f.employeeId === userId);
    }
    return list.sort((a, b) => new Date(a.scheduledDate || a.nextDate) - new Date(b.scheduledDate || b.nextDate));
  }

  getFollowUpsForOrg(orgId = "default_tenant", userId = null) {
    let list = [...this.followUps].filter(f => (f.organization_id || f.org_id || "default_tenant") === orgId);
    if (userId) {
      list = list.filter(f => f.userId === userId || f.employeeId === userId);
    }
    return list.sort((a, b) => new Date(a.scheduledDate || a.nextDate) - new Date(b.scheduledDate || b.nextDate));
  }

  addFollowUp(data) {
    const id = `flw_${uuidv4().slice(0, 8)}`;
    const orgId = data.organization_id || data.org_id || "default_tenant";
    const newFollowUp = {
      id,
      _id: id,
      organization_id: orgId,
      org_id: orgId,
      status: "Pending",
      employeeId: data.userId || data.employeeId,
      nextDate: data.scheduledDate || data.nextDate,
      remarks: data.notes || data.remarks || "",
      createdAt: new Date().toISOString(),
      ...data
    };
    this.followUps.unshift(newFollowUp);
    this.save();
    return newFollowUp;
  }

  // --- Notifications ---
  getNotifications(userId = null) {
    let list = [...this.notifications];
    if (userId) {
      list = list.filter(n => n.userId === userId || n.userId === "all");
    }
    return list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  getNotificationsForOrg(orgId = "default_tenant", userId = null) {
    let list = [...this.notifications].filter(n => (n.organization_id || n.org_id || "default_tenant") === orgId);
    if (userId) {
      list = list.filter(n => n.userId === userId || n.userId === "all");
    }
    return list.sort((a, b) => new Date(b.createdAt || b.timestamp) - new Date(a.createdAt || a.timestamp));
  }

  addNotification(notifData) {
    const id = `notif_${uuidv4().slice(0, 8)}`;
    const orgId = notifData.organization_id || notifData.org_id || "default_tenant";
    const newNotif = {
      id,
      _id: id,
      organization_id: orgId,
      org_id: orgId,
      isRead: false,
      createdAt: new Date().toISOString(),
      ...notifData
    };
    this.notifications.unshift(newNotif);
    this.save();
    return newNotif;
  }

  markNotificationRead(id, orgId = null) {
    const notif = this.notifications.find(
      n => (n.id === id || n._id === id) && (!orgId || (n.organization_id || n.org_id || "default_tenant") === orgId)
    );
    if (notif) {
      notif.isRead = true;
      this.save();
    }
    return notif;
  }

  markAllNotificationsRead(userId = null, orgId = null) {
    this.notifications.forEach(n => {
      if (orgId && (n.organization_id || n.org_id || "default_tenant") !== orgId) return;
      if (!userId || n.userId === userId || n.userId === "all") {
        n.isRead = true;
      }
    });
    this.save();
    return true;
  }

  // --- Privyr-Style Integration Connections ---
  getConnections(category = null) {
    if (!this.connections || !this.connections.length) {
      this.connections = this.getDefaultConnections();
      this.save();
    }
    if (category && category !== "All") {
      return this.connections.filter(c => c.category.toLowerCase() === category.toLowerCase());
    }
    return [...this.connections];
  }

  getConnection(id) {
    return (this.connections || []).find(c => c.id === id);
  }

  upsertConnection(connData) {
    if (!this.connections) this.connections = [];
    const index = this.connections.findIndex(c => c.id === connData.id);
    const now = new Date().toISOString();
    if (index >= 0) {
      this.connections[index] = {
        ...this.connections[index],
        ...connData,
        updated_at: now
      };
      this.save();
      return this.connections[index];
    } else {
      const newConn = {
        org_id: "default_tenant",
        status: "not_connected",
        lead_count: 0,
        last_event_at: null,
        created_at: now,
        updated_at: now,
        ...connData
      };
      this.connections.push(newConn);
      this.save();
      return newConn;
    }
  }

  updateConnection(id, updates) {
    const conn = (this.connections || []).find(c => c.id === id);
    if (!conn) return null;
    Object.assign(conn, updates, { updated_at: new Date().toISOString() });
    this.save();
    return conn;
  }

  deleteConnection(id) {
    const index = (this.connections || []).findIndex(c => c.id === id);
    if (index >= 0) {
      const deleted = this.connections.splice(index, 1)[0];
      this.save();
      return deleted;
    }
    return null;
  }

  // --- Integration Events Audit (Last 100-500) ---
  getEvents(connectionId = null, limit = 100) {
    let list = this.events || [];
    if (connectionId) {
      list = list.filter(e => e.connection_id === connectionId);
    }
    return list.slice(0, limit);
  }

  addEvent(eventData) {
    if (!this.events) this.events = [];
    const id = `evt_${uuidv4()}`;
    const newEvent = {
      id,
      connection_id: eventData.connectionId || eventData.connection_id,
      org_id: eventData.orgId || eventData.org_id || "default_tenant",
      status: eventData.status || "success", // 'success', 'failed', 'duplicate'
      payload: eventData.payload || {},
      error: eventData.error || null,
      lead_id: eventData.leadId || eventData.lead_id || null,
      created_at: new Date().toISOString()
    };
    this.events.unshift(newEvent);
    // Keep max 500 events
    if (this.events.length > 500) {
      this.events = this.events.slice(0, 500);
    }

    // Update connection metadata if connection exists
    const conn = this.getConnection(newEvent.connection_id);
    if (conn) {
      conn.last_event_at = newEvent.created_at;
      if (newEvent.status === "success") {
        conn.lead_count = (conn.lead_count || 0) + 1;
        conn.status = "connected";
      } else if (newEvent.status === "failed") {
        conn.status = "error";
      }
    }

    this.save();
    return newEvent;
  }

  getEvent(id) {
    return (this.events || []).find(e => e.id === id);
  }

  // --- API Keys Management ---
  getApiKeys(orgId = "default_tenant") {
    return (this.apiKeys || [])
      .filter(k => (k.organization_id || k.org_id || "default_tenant") === orgId)
      .map(k => ({
        id: k.id,
        organization_id: k.organization_id || k.org_id || "default_tenant",
        name: k.name,
        prefix: k.prefix,
        created_by: k.created_by,
        last_used_at: k.last_used_at,
        revoked_at: k.revoked_at,
        created_at: k.created_at
      }));
  }

  async createApiKey({ name, createdBy = "admin", orgId = "default_tenant" }) {
    if (!this.apiKeys) this.apiKeys = [];
    const rawKey = `lq_live_${uuidv4().replace(/-/g, "")}`;
    const prefix = rawKey.slice(0, 12);
    let keyHash = "";
    if (globalThis.crypto?.subtle) {
      const data = new TextEncoder().encode(rawKey);
      const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
      keyHash = Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    const keyRecord = {
      id: `key_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      org_id: orgId,
      name: name || "Default API Key",
      key_hash: keyHash,
      prefix: `${prefix}...`,
      created_by: createdBy,
      last_used_at: null,
      revoked_at: null,
      created_at: new Date().toISOString()
    };

    this.apiKeys.unshift(keyRecord);
    this.save();

    return {
      keyRecord: {
        id: keyRecord.id,
        organization_id: orgId,
        name: keyRecord.name,
        prefix: keyRecord.prefix,
        created_by: keyRecord.created_by,
        created_at: keyRecord.created_at,
        key_hash: keyRecord.key_hash
      },
      plainKey: rawKey
    };
  }

  async validateApiKey(plainKey) {
    if (!plainKey || !this.apiKeys) return null;
    let keyHash = "";
    if (globalThis.crypto?.subtle) {
      const data = new TextEncoder().encode(plainKey);
      const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", data);
      keyHash = Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, "0")).join("");
    }

    const matched = this.apiKeys.find(k => keyHash && k.key_hash === keyHash && !k.revoked_at);
    if (matched) {
      matched.last_used_at = new Date().toISOString();
      this.save();
      return matched;
    }
    return null;
  }

  revokeApiKey(id, orgId = null) {
    const key = (this.apiKeys || []).find(
      k => k.id === id && (!orgId || (k.organization_id || k.org_id || "default_tenant") === orgId)
    );
    if (key) {
      key.revoked_at = new Date().toISOString();
      this.save();
      return key;
    }
    return null;
  }

  // --- Field Mappings ---
  getFieldMapping(connectionId) {
    return (this.fieldMappings && this.fieldMappings[connectionId]) || null;
  }

  saveFieldMapping(connectionId, mappings) {
    if (!this.fieldMappings) this.fieldMappings = {};
    this.fieldMappings[connectionId] = {
      connection_id: connectionId,
      mappings: mappings || {},
      updated_at: new Date().toISOString()
    };
    this.save();
    return this.fieldMappings[connectionId];
  }

  // --- Privyr-Style Social OAuth Connections & Sources ---
  getSocialConnections(orgId = "default_tenant") {
    const list = (this.socialConnections || []).filter(c => c.org_id === orgId);
    return list.map(c => {
      const activeSources = (this.socialSources || []).filter(s => s.connection_id === c.id);
      return {
        id: c.id,
        org_id: c.org_id,
        platform: c.platform,
        external_account_id: c.external_account_id,
        display_name: c.display_name,
        avatar_url: c.avatar_url,
        expires_at: c.expires_at,
        status: c.status, // 'connected', 'needs_reconnect', 'paused'
        connected_by: c.connected_by,
        created_at: c.created_at,
        updated_at: c.updated_at,
        sourcesCount: activeSources.length,
        enabledSourcesCount: activeSources.filter(s => s.enabled).length,
        sources: activeSources
      };
    });
  }

  getSocialConnection(id) {
    const c = (this.socialConnections || []).find(conn => conn.id === id);
    if (!c) return null;
    const activeSources = (this.socialSources || []).filter(s => s.connection_id === c.id);
    return {
      id: c.id,
      org_id: c.org_id,
      platform: c.platform,
      external_account_id: c.external_account_id,
      display_name: c.display_name,
      avatar_url: c.avatar_url,
      expires_at: c.expires_at,
      status: c.status,
      connected_by: c.connected_by,
      created_at: c.created_at,
      updated_at: c.updated_at,
      sourcesCount: activeSources.length,
      enabledSourcesCount: activeSources.filter(s => s.enabled).length,
      sources: activeSources
    };
  }

  getSocialConnectionWithTokens(id) {
    return (this.socialConnections || []).find(conn => conn.id === id);
  }

  upsertSocialConnection(connData) {
    if (!this.socialConnections) this.socialConnections = [];
    const index = this.socialConnections.findIndex(c => c.id === connData.id || (c.platform === connData.platform && c.org_id === connData.org_id));
    const now = new Date().toISOString();
    if (index >= 0) {
      this.socialConnections[index] = {
        ...this.socialConnections[index],
        ...connData,
        updated_at: now
      };
      this.save();
      return this.socialConnections[index];
    } else {
      const newConn = {
        id: connData.id || `sconn_${uuidv4().slice(0, 8)}`,
        org_id: connData.org_id || "default_tenant",
        status: "connected",
        created_at: now,
        updated_at: now,
        ...connData
      };
      this.socialConnections.push(newConn);
      this.save();
      return newConn;
    }
  }

  updateSocialConnectionStatus(id, status) {
    const conn = (this.socialConnections || []).find(c => c.id === id);
    if (conn) {
      conn.status = status;
      conn.updated_at = new Date().toISOString();
      this.save();
      return conn;
    }
    return null;
  }

  deleteSocialConnection(id) {
    const idx = (this.socialConnections || []).findIndex(c => c.id === id);
    if (idx >= 0) {
      const deleted = this.socialConnections.splice(idx, 1)[0];
      // Cascade delete linked sources
      this.socialSources = (this.socialSources || []).filter(s => s.connection_id !== id);
      this.save();
      return deleted;
    }
    return null;
  }

  getSocialSources(connectionId) {
    return (this.socialSources || []).filter(s => s.connection_id === connectionId);
  }

  findSocialSourceByFormId(externalFormId) {
    if (!externalFormId) return null;
    return (this.socialSources || []).find(s => s.external_form_id === String(externalFormId) && s.enabled);
  }

  findSocialSourceByPageId(externalPageId) {
    if (!externalPageId) return null;
    return (this.socialSources || []).find(s => s.external_page_id === String(externalPageId) && s.enabled);
  }

  upsertSocialSource(sourceData) {
    if (!this.socialSources) this.socialSources = [];
    const index = this.socialSources.findIndex(s => s.id === sourceData.id || (s.connection_id === sourceData.connection_id && s.external_form_id === sourceData.external_form_id));
    if (index >= 0) {
      this.socialSources[index] = {
        ...this.socialSources[index],
        ...sourceData
      };
      this.save();
      return this.socialSources[index];
    } else {
      const newSource = {
        id: sourceData.id || `src_${uuidv4().slice(0, 8)}`,
        enabled: true,
        lead_count: 0,
        last_lead_at: null,
        created_at: new Date().toISOString(),
        ...sourceData
      };
      this.socialSources.push(newSource);
      this.save();
      return newSource;
    }
  }

  toggleSocialSource(id, enabled) {
    const source = (this.socialSources || []).find(s => s.id === id);
    if (source) {
      source.enabled = Boolean(enabled);
      this.save();
      return source;
    }
    return null;
  }

  incrementSocialSourceLead(id) {
    const source = (this.socialSources || []).find(s => s.id === id || s.external_form_id === id);
    if (source) {
      source.lead_count = (source.lead_count || 0) + 1;
      source.last_lead_at = new Date().toISOString();
      this.save();
      return source;
    }
    return null;
  }

  // ============================================================================
  // Multi-Tenant Organizations, Integrations, Encrypted Tokens, Sources & Events
  // ============================================================================
  ensureOrganization(orgId = "default_tenant", overrides = {}) {
    if (!this.organizations) this.organizations = [];
    let org = this.organizations.find(o => o.id === orgId);
    if (!org) {
      org = {
        id: orgId,
        name: overrides.name || `Organization ${orgId}`,
        public_key: overrides.public_key || `org_${uuidv4().replace(/-/g, "").slice(0, 16)}`,
        webhook_signing_secret: overrides.webhook_signing_secret || `whsig_${uuidv4().replace(/-/g, "").slice(0, 24)}`,
        default_country: overrides.default_country || process.env.DEFAULT_COUNTRY || "IN",
        timezone: overrides.timezone || process.env.TIMEZONE || "Asia/Kolkata",
        settings: overrides.settings || {},
        created_at: new Date().toISOString()
      };
      this.organizations.push(org);
      this.save();
    }
    return org;
  }

  getOrganizationByPublicKey(publicKey) {
    if (!publicKey) return null;
    this.ensureOrganization("default_tenant");
    return (this.organizations || []).find(o => o.public_key === publicKey) || null;
  }

  listIntegrations(organizationId = "default_tenant") {
    const orgId = String(organizationId || "default_tenant");
    return (this.integrations || [])
      .filter(i => i.organization_id === orgId)
      .map(i => ({
        ...i,
        sources: (this.leadSources || []).filter(s => s.integration_id === i.id && s.organization_id === orgId)
      }));
  }

  getIntegration(organizationId, idOrProvider) {
    const orgId = String(organizationId || "default_tenant");
    return (this.integrations || []).find(
      i => i.organization_id === orgId && (i.id === idOrProvider || i.provider === idOrProvider)
    ) || null;
  }

  findIntegrationByConfig(provider, predicate) {
    return (this.integrations || []).find(i => i.provider === provider && predicate(i)) || null;
  }

  upsertIntegration(organizationId, provider, updates = {}) {
    if (!this.integrations) this.integrations = [];
    const orgId = String(organizationId || "default_tenant");
    this.ensureOrganization(orgId);
    const now = new Date().toISOString();
    const idx = this.integrations.findIndex(
      i => i.organization_id === orgId && (i.provider === provider || (updates.id && i.id === updates.id))
    );
    if (idx >= 0) {
      this.integrations[idx] = {
        ...this.integrations[idx],
        ...updates,
        organization_id: orgId,
        provider,
        config: {
          ...(this.integrations[idx].config || {}),
          ...(updates.config || {})
        },
        updated_at: now
      };
      this.save();
      return this.integrations[idx];
    }
    const created = {
      id: updates.id || `int_${provider}_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      provider,
      status: updates.status || "disconnected",
      display_name: updates.display_name || provider,
      external_account_id: updates.external_account_id || null,
      config: updates.config || {},
      connected_by: updates.connected_by || null,
      last_synced_at: updates.last_synced_at || null,
      last_error: updates.last_error || null,
      created_at: now,
      updated_at: now
    };
    this.integrations.push(created);
    this.save();
    return created;
  }

  disconnectIntegration(organizationId, idOrProvider) {
    const orgId = String(organizationId || "default_tenant");
    const target = this.getIntegration(orgId, idOrProvider);
    if (!target) return null;
    target.status = "disconnected";
    target.last_error = null;
    target.updated_at = new Date().toISOString();
    this.integrationTokens = (this.integrationTokens || []).filter(
      t => !(t.integration_id === target.id && t.organization_id === orgId)
    );
    this.save();
    return target;
  }

  setIntegrationTokens(organizationId, integrationId, tokenData) {
    if (!this.integrationTokens) this.integrationTokens = [];
    const orgId = String(organizationId || "default_tenant");
    const now = new Date().toISOString();
    const idx = this.integrationTokens.findIndex(
      t => t.integration_id === integrationId && t.organization_id === orgId
    );
    if (idx >= 0) {
      this.integrationTokens[idx] = {
        ...this.integrationTokens[idx],
        ...tokenData,
        integration_id: integrationId,
        organization_id: orgId,
        updated_at: now
      };
      this.save();
      return this.integrationTokens[idx];
    }
    const created = {
      id: `tok_${uuidv4().slice(0, 10)}`,
      integration_id: integrationId,
      organization_id: orgId,
      encrypted_access_token: tokenData.encrypted_access_token || "",
      encrypted_refresh_token: tokenData.encrypted_refresh_token || null,
      expires_at: tokenData.expires_at || null,
      scopes: tokenData.scopes || [],
      created_at: now,
      updated_at: now
    };
    this.integrationTokens.push(created);
    this.save();
    return created;
  }

  getIntegrationTokens(organizationId, integrationId) {
    const orgId = String(organizationId || "default_tenant");
    return (this.integrationTokens || []).find(
      t => t.integration_id === integrationId && t.organization_id === orgId
    ) || null;
  }

  listAllIntegrationTokens() {
    return this.integrationTokens || [];
  }

  listLeadSources(organizationId, integrationId = null) {
    const orgId = String(organizationId || "default_tenant");
    return (this.leadSources || []).filter(
      s => s.organization_id === orgId && (!integrationId || s.integration_id === integrationId)
    );
  }

  upsertLeadSource(organizationId, sourceData) {
    if (!this.leadSources) this.leadSources = [];
    const orgId = String(organizationId || "default_tenant");
    const now = new Date().toISOString();
    const idx = this.leadSources.findIndex(
      s => s.organization_id === orgId &&
        s.integration_id === sourceData.integration_id &&
        ((sourceData.external_form_id && s.external_form_id === sourceData.external_form_id) ||
          (sourceData.external_page_id && !sourceData.external_form_id && s.external_page_id === sourceData.external_page_id))
    );
    if (idx >= 0) {
      this.leadSources[idx] = {
        ...this.leadSources[idx],
        ...sourceData,
        organization_id: orgId,
        updated_at: now
      };
      this.save();
      return this.leadSources[idx];
    }
    const created = {
      id: sourceData.id || `lsrc_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      integration_id: sourceData.integration_id,
      provider: sourceData.provider,
      external_page_id: sourceData.external_page_id || null,
      external_form_id: sourceData.external_form_id || null,
      campaign_ref: sourceData.campaign_ref || null,
      name: sourceData.name || "Lead Source",
      enabled: sourceData.enabled !== undefined ? Boolean(sourceData.enabled) : true,
      config: sourceData.config || {},
      last_lead_at: null,
      lead_count: 0,
      created_at: now,
      updated_at: now
    };
    this.leadSources.push(created);
    this.save();
    return created;
  }

  findLeadSourceByExternal(provider, pageId, formId) {
    const list = (this.leadSources || []).filter(s => s.provider === provider && s.enabled);
    if (formId) {
      const byForm = list.find(s => s.external_form_id === String(formId));
      if (byForm) return byForm;
    }
    if (pageId) {
      const byPage = list.find(s => s.external_page_id === String(pageId));
      if (byPage) return byPage;
    }
    return null;
  }

  upsertCampaign(organizationId, provider, externalId, name) {
    if (!this.campaigns) this.campaigns = [];
    const orgId = String(organizationId || "default_tenant");
    const extId = String(externalId || "");
    if (!extId) return null;
    const existing = this.campaigns.find(
      c => c.organization_id === orgId && c.provider === provider && c.external_id === extId
    );
    if (existing) {
      if (name && existing.name !== name) {
        existing.name = name;
        this.save();
      }
      return existing;
    }
    const created = {
      id: `cmp_${uuidv4().slice(0, 8)}`,
      organization_id: orgId,
      provider,
      external_id: extId,
      name: name || extId,
      status: "active",
      created_at: new Date().toISOString()
    };
    this.campaigns.push(created);
    this.save();
    return created;
  }

  listCampaigns(organizationId) {
    const orgId = String(organizationId || "default_tenant");
    return (this.campaigns || []).filter(c => c.organization_id === orgId);
  }

  recordWebhookEvent(eventData) {
    if (!this.webhookEvents) this.webhookEvents = [];
    const extId = String(eventData.external_event_id);
    const existing = this.webhookEvents.find(e => e.external_event_id === extId);
    if (existing) {
      return { event: existing, duplicate: true };
    }
    const now = new Date().toISOString();
    const created = {
      id: eventData.id || `whe_${uuidv4().slice(0, 10)}`,
      provider: eventData.provider,
      external_event_id: extId,
      organization_id: String(eventData.organization_id || "default_tenant"),
      integration_id: eventData.integration_id || null,
      payload: eventData.payload || {},
      status: eventData.status || "received",
      attempts: eventData.attempts || 0,
      next_retry_at: eventData.next_retry_at || null,
      error: eventData.error || null,
      created_at: now,
      updated_at: now
    };
    this.webhookEvents.unshift(created);
    if (this.webhookEvents.length > 1000) this.webhookEvents.length = 1000;
    this.save();
    return { event: created, duplicate: false };
  }

  updateWebhookEvent(id, updates) {
    const ev = (this.webhookEvents || []).find(e => e.id === id);
    if (!ev) return null;
    Object.assign(ev, updates, { updated_at: new Date().toISOString() });
    this.save();
    return ev;
  }

  listWebhookEvents(organizationId, filter = {}) {
    const orgId = String(organizationId || "default_tenant");
    let list = (this.webhookEvents || []).filter(e => e.organization_id === orgId);
    if (filter.status) {
      const statuses = Array.isArray(filter.status) ? filter.status : [filter.status];
      list = list.filter(e => statuses.includes(e.status));
    }
    if (filter.provider) {
      list = list.filter(e => e.provider === filter.provider);
    }
    return list.slice(0, filter.limit || 100);
  }

  getWebhookEventById(organizationId, id) {
    const orgId = String(organizationId || "default_tenant");
    return (this.webhookEvents || []).find(e => e.id === id && e.organization_id === orgId) || null;
  }

  addWhatsappMessage(msgData) {
    if (!this.whatsappMessages) this.whatsappMessages = [];
    if (msgData.external_message_id) {
      const dup = this.whatsappMessages.find(m => m.external_message_id === msgData.external_message_id);
      if (dup) return dup;
    }
    const created = {
      id: msgData.id || `wam_${uuidv4().slice(0, 10)}`,
      organization_id: String(msgData.organization_id || "default_tenant"),
      integration_id: msgData.integration_id || null,
      lead_id: msgData.lead_id || null,
      external_message_id: msgData.external_message_id || null,
      direction: msgData.direction || "outbound",
      phone_e164: msgData.phone_e164 || "",
      message_type: msgData.message_type || "text",
      template_name: msgData.template_name || null,
      body: msgData.body || "",
      status: msgData.status || "sent",
      error: msgData.error || null,
      raw_payload: msgData.raw_payload || {},
      created_at: msgData.created_at || new Date().toISOString()
    };
    this.whatsappMessages.push(created);
    this.save();
    return created;
  }

  updateWhatsappMessageStatus(externalMessageId, status, error = null) {
    const msg = (this.whatsappMessages || []).find(m => m.external_message_id === externalMessageId);
    if (!msg) return null;
    msg.status = status;
    if (error) msg.error = error;
    this.save();
    return msg;
  }

  listWhatsappMessages(organizationId, leadId) {
    const orgId = String(organizationId || "default_tenant");
    return (this.whatsappMessages || [])
      .filter(m => m.organization_id === orgId && (!leadId || m.lead_id === leadId))
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  }

  getLeadsForOrg(organizationId, filters = {}) {
    const orgId = String(organizationId || "default_tenant");
    let list = this.getLeads(filters);
    list = list.filter(l => (l.organization_id || l.org_id || "default_tenant") === orgId);
    if (filters.sourceProvider) {
      list = list.filter(l => l.source_provider === filters.sourceProvider);
    }
    if (filters.campaignId) {
      list = list.filter(l => l.campaign_id === filters.campaignId || l.sourceCampaign === filters.campaignId);
    }
    return list;
  }

  findLeadByExternalId(organizationId, sourceProvider, externalLeadId) {
    if (!sourceProvider || !externalLeadId) return null;
    const orgId = String(organizationId || "default_tenant");
    return (this.leads || []).find(
      l => (l.organization_id || l.org_id || "default_tenant") === orgId &&
        l.source_provider === sourceProvider &&
        l.external_lead_id === String(externalLeadId)
    ) || null;
  }

  findRecentLeadByContact(organizationId, phoneE164, emailNormalized, windowHours = 720) {
    const orgId = String(organizationId || "default_tenant");
    const cutoff = Date.now() - windowHours * 3600 * 1000;
    return (this.leads || []).find(l => {
      if ((l.organization_id || l.org_id || "default_tenant") !== orgId) return false;
      const createdTs = new Date(l.createdAt || l.created_at || 0).getTime();
      if (createdTs && createdTs < cutoff) return false;
      if (phoneE164 && (l.phoneE164 === phoneE164 || l.phone === phoneE164)) return true;
      if (emailNormalized && l.email && l.email.toLowerCase().trim() === emailNormalized) return true;
      return false;
    }) || null;
  }
}

export const store = new PersistentDataStore();
