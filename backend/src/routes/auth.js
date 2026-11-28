import express from "express";
import { v4 as uuidv4 } from "uuid";
import { store } from "../store/index.js";
import { requireAuth, rateLimitAuth } from "../middleware/auth.js";
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  signOAuthState,
  verifyOAuthState,
  generatePkcePair,
  encryptTokenAES,
  generateSecureToken
} from "../utils/crypto.js";
import {
  validateBody,
  loginSchema,
  registerSchema,
  refreshTokenSchema
} from "../utils/validation.js";
import {
  dbFindUserByEmail,
  dbRegisterOrgAndAdmin,
  dbUpsertUser,
  dbUpsertIntegration
} from "../db/repository.js";
import { logActivity } from "../services/activityLogger.js";

const router = express.Router();

function getAppPublicUrl(req) {
  const configured = (process.env.APP_PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (configured) return configured;
  const host = req.get("host") || "localhost:5000";
  const protocol = req.protocol || "http";
  return `${protocol}://${host}`;
}

function getFrontendBase() {
  const raw = (process.env.FRONTEND_URL || process.env.APP_PUBLIC_URL || "").trim().replace(/\/$/, "");
  if (!raw || raw === "http://localhost:5000") return "http://localhost:5173";
  return raw;
}

function getAllowedGoogleLoginRedirects(req) {
  const list = [
    `${getAppPublicUrl(req)}/api/auth/google/callback`,
    "https://leadflow-crm-2vc.pages.dev/api/auth/google/callback",
    "http://localhost:5000/api/auth/google/callback",
    "http://localhost:5173/api/auth/google/callback"
  ];
  if (process.env.GOOGLE_AUTH_REDIRECT_URI) {
    list.push(process.env.GOOGLE_AUTH_REDIRECT_URI.trim());
  }
  return new Set(list);
}

async function issueAuthTokens(user) {
  const orgId = user.organization_id || user.org_id || "default_tenant";
  const claims = {
    sub: user.id,
    org: orgId,
    role: user.role,
    name: user.name,
    email: user.email
  };
  const token = await signSessionToken({ ...claims, type: "access" }, 60 * 60 * 24);
  const refreshToken = await signSessionToken({ ...claims, type: "refresh" }, 60 * 60 * 24 * 30);
  return { token, refreshToken };
}

// ============================================================================
// 1. REGISTER NEW ORGANIZATION + ADMIN USER
// ============================================================================
router.post("/register", rateLimitAuth, validateBody(registerSchema), async (req, res) => {
  const { name, organizationName, email, password } = req.validatedBody;
  const normalizedEmail = email.toLowerCase().trim();

  const existingDb = await dbFindUserByEmail(normalizedEmail);
  const existingMem = store.getUserByEmail(normalizedEmail);
  if (existingDb || existingMem) {
    return res.status(409).json({
      success: false,
      error: "An account with this email already exists.",
      requestId: req.requestId
    });
  }

  const orgId = `org_${uuidv4().slice(0, 8)}`;
  const org = {
    id: orgId,
    name: organizationName || `${name} Workspace`,
    public_key: generateSecureToken("pub", 8),
    webhook_signing_secret: generateSecureToken("whsig", 16),
    default_country: process.env.DEFAULT_COUNTRY || "IN",
    timezone: process.env.TIMEZONE || "Asia/Kolkata",
    settings: {},
    created_at: new Date().toISOString()
  };

  const passwordHash = await hashPassword(password);
  const newUser = {
    id: `usr_${uuidv4().slice(0, 8)}`,
    organization_id: orgId,
    org_id: orgId,
    name,
    email: normalizedEmail,
    password_hash: passwordHash,
    role: "Admin",
    title: "Organization Admin",
    avatar: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
    phone: "",
    team: "Executive",
    status: "active",
    capacity: 25,
    metrics: { callsToday: 0, convertedMonth: 0, targetMonth: 15 }
  };

  await dbRegisterOrgAndAdmin(org, newUser);
  store.ensureOrganization(orgId, org);
  const safeUser = store.createUser(newUser);
  const { token, refreshToken } = await issueAuthTokens(newUser);

  return res.status(201).json({
    success: true,
    token,
    refreshToken,
    user: safeUser,
    organization: { id: org.id, name: org.name, publicKey: org.public_key }
  });
});

// ============================================================================
// 2. EMAIL + PASSWORD LOGIN (WITH PBKDF2 VERIFICATION)
// ============================================================================
router.post("/login", rateLimitAuth, validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.validatedBody;
  const normalizedEmail = email.toLowerCase().trim();

  const dbUser = await dbFindUserByEmail(normalizedEmail);
  const memUser = store.getUserByEmail(normalizedEmail);
  const user = dbUser || memUser;

  if (!user || !user.password_hash) {
    return res.status(401).json({
      success: false,
      error: "Invalid email or password.",
      requestId: req.requestId
    });
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return res.status(401).json({
      success: false,
      error: "Invalid email or password.",
      requestId: req.requestId
    });
  }

  const orgId = user.organization_id || user.org_id || "default_tenant";
  const { token, refreshToken } = await issueAuthTokens(user);
  const safeUser = store.sanitizeUser(user);

  logActivity({
    organizationId: orgId,
    leadId: null,
    leadName: "System Auth",
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    actionType: "LOGIN_LOG",
    title: `User Logged In (${user.role})`,
    description: `${user.name} signed in cleanly.`,
    badgeColor: "info"
  });

  return res.json({
    success: true,
    message: "Login successful",
    token,
    refreshToken,
    user: safeUser
  });
});

// ============================================================================
// 3. REFRESH SESSION TOKEN (VERIFIED SIGNED REFRESH JWT ONLY)
// ============================================================================
router.post("/refresh-token", rateLimitAuth, validateBody(refreshTokenSchema), async (req, res) => {
  const { refreshToken } = req.validatedBody;
  const payload = await verifySessionToken(refreshToken);
  if (!payload || payload.type !== "refresh") {
    return res.status(401).json({
      success: false,
      error: "Invalid or expired refresh token.",
      requestId: req.requestId
    });
  }

  const user = store.getUserById(payload.sub, payload.org);
  if (!user || user.status !== "active") {
    return res.status(401).json({
      success: false,
      error: "User account is inactive or missing.",
      requestId: req.requestId
    });
  }

  const issued = await issueAuthTokens(user);
  return res.json({
    success: true,
    token: issued.token,
    refreshToken: issued.refreshToken
  });
});

router.post("/logout", (_req, res) => {
  res.json({ success: true, message: "Logged out successfully" });
});

router.post("/forgot-password", rateLimitAuth, (req, res) => {
  const email = String(req.body?.email || "").trim();
  res.json({
    success: true,
    message: `If an account exists for ${email || "that email"}, a password reset instruction has been sent.`
  });
});

router.get("/auth/me", requireAuth, (req, res) => {
  const user = store.getUserById(req.auth.userId, req.auth.organizationId);
  if (!user) {
    return res.status(404).json({ success: false, error: "User not found", requestId: req.requestId });
  }
  const org = store.ensureOrganization(req.auth.organizationId);
  return res.json({
    success: true,
    user: store.sanitizeUser(user),
    organization: { id: org.id, name: org.name, publicKey: org.public_key }
  });
});

// ============================================================================
// 4. GOOGLE OAUTH LOGIN (PKCE + SIGNED STATE + STRICT REDIRECT URI ALLOWLIST)
// ============================================================================
router.get("/auth/google/start", rateLimitAuth, async (req, res) => {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
  if (!clientId) {
    return res.status(503).json({
      success: false,
      error: "Google OAuth Login is not configured on the server (missing GOOGLE_OAUTH_CLIENT_ID).",
      requestId: req.requestId
    });
  }

  const requestedRedirect = req.query.redirect_uri
    ? String(req.query.redirect_uri).trim()
    : `${getAppPublicUrl(req)}/api/auth/google/callback`;

  const allowedRedirects = getAllowedGoogleLoginRedirects(req);
  if (!allowedRedirects.has(requestedRedirect)) {
    return res.status(400).json({
      success: false,
      error: "Invalid redirect_uri: not in registered allowlist.",
      requestId: req.requestId
    });
  }

  const { codeVerifier, codeChallenge } = await generatePkcePair();
  const state = await signOAuthState({
    flow: "google_login",
    codeVerifier,
    redirectUri: requestedRedirect
  }, 600);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: requestedRedirect,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "select_account"
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  if (req.query.redirect === "1") {
    return res.redirect(authUrl);
  }
  return res.json({ success: true, authUrl });
});

router.get("/auth/google/callback", async (req, res) => {
  const frontendBase = getFrontendBase();
  const { code, state, error: oauthError } = req.query;

  if (oauthError) {
    return res.redirect(`${frontendBase}/#auth_error=${encodeURIComponent(String(oauthError))}`);
  }

  const verifiedState = await verifyOAuthState(String(state || ""));
  if (!verifiedState || verifiedState.flow !== "google_login" || !verifiedState.codeVerifier) {
    return res.status(403).json({
      success: false,
      error: "Invalid or expired OAuth state.",
      requestId: req.requestId
    });
  }

  const allowedRedirects = getAllowedGoogleLoginRedirects(req);
  if (!allowedRedirects.has(verifiedState.redirectUri)) {
    return res.status(400).json({
      success: false,
      error: "Invalid redirect_uri in OAuth state.",
      requestId: req.requestId
    });
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "";
  if (!clientId || !clientSecret) {
    return res.redirect(`${frontendBase}/#auth_error=${encodeURIComponent("Google OAuth server credentials missing")}`);
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(code || ""),
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: verifiedState.redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifiedState.codeVerifier
      }).toString()
    });
    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || "Google code exchange failed");
    }

    const userRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` }
    });
    const profile = await userRes.json();
    if (!userRes.ok || !profile.email || !profile.email_verified) {
      throw new Error("Google account email is missing or unverified.");
    }

    const normalizedEmail = profile.email.toLowerCase().trim();
    const safeDisplayName = (profile.name || normalizedEmail.split("@")[0])
      .replace(/[^A-Za-z _]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Google User";

    let user = (await dbFindUserByEmail(normalizedEmail)) || store.getUserByEmail(normalizedEmail);
    let orgId = user?.organization_id || user?.org_id;

    if (!user) {
      orgId = `org_${uuidv4().slice(0, 8)}`;
      const org = {
        id: orgId,
        name: `${safeDisplayName} Workspace`,
        public_key: generateSecureToken("pub", 8),
        webhook_signing_secret: generateSecureToken("whsig", 16),
        default_country: process.env.DEFAULT_COUNTRY || "IN",
        timezone: process.env.TIMEZONE || "Asia/Kolkata",
        settings: {},
        created_at: new Date().toISOString()
      };
      user = {
        id: `usr_${uuidv4().slice(0, 8)}`,
        organization_id: orgId,
        org_id: orgId,
        name: safeDisplayName,
        email: normalizedEmail,
        password_hash: await hashPassword(generateSecureToken("glogin", 16)),
        role: "Admin",
        title: "Organization Admin",
        avatar: profile.picture || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80",
        phone: "",
        team: "Executive",
        status: "active",
        capacity: 25,
        metrics: { callsToday: 0, convertedMonth: 0, targetMonth: 15 }
      };
      await dbRegisterOrgAndAdmin(org, user);
      store.ensureOrganization(orgId, org);
      store.createUser(user);
    } else if (profile.picture && !user.avatar) {
      await dbUpsertUser(orgId, { ...user, avatar: profile.picture });
      store.updateUser(user.id, { avatar: profile.picture }, orgId);
    }

    // Store encrypted Google identity token in integration_tokens (never returned to browser)
    const loginIntegration = store.upsertIntegration(orgId, "google_login", {
      status: "connected",
      display_name: normalizedEmail,
      external_account_id: profile.sub || normalizedEmail,
      connected_by: user.id,
      last_synced_at: new Date().toISOString(),
      config: { email: normalizedEmail }
    });
    const tokenRec = store.setIntegrationTokens(orgId, loginIntegration.id, {
      encrypted_access_token: await encryptTokenAES(tokenJson.access_token),
      encrypted_refresh_token: tokenJson.refresh_token ? await encryptTokenAES(tokenJson.refresh_token) : null,
      expires_at: new Date(Date.now() + (tokenJson.expires_in || 3600) * 1000).toISOString(),
      scopes: ["openid", "email", "profile"]
    });
    await dbUpsertIntegration(orgId, loginIntegration, tokenRec);

    const issued = await issueAuthTokens(user);
    return res.redirect(
      `${frontendBase}/#auth_token=${encodeURIComponent(issued.token)}&refresh_token=${encodeURIComponent(issued.refreshToken)}`
    );
  } catch (err) {
    return res.redirect(`${frontendBase}/#auth_error=${encodeURIComponent(err.message || "Google sign-in failed")}`);
  }
});

export default router;
