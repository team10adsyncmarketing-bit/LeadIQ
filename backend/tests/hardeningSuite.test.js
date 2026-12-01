import assert from "node:assert/strict";
import { Readable, Duplex } from "node:stream";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret_for_hardening_suite_2026_32b";
process.env.INTEGRATION_ENCRYPTION_KEY = process.env.INTEGRATION_ENCRYPTION_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.OAUTH_STATE_SECRET = process.env.OAUTH_STATE_SECRET || "test_oauth_state_secret_2026";
process.env.GOOGLE_OAUTH_CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID || "test-google-client-id.apps.googleusercontent.com";
process.env.GOOGLE_OAUTH_CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "test-google-client-secret";
process.env.GOOGLE_LOGIN_REDIRECT_URI = "http://localhost:5000/api/auth/google/callback";

const { store } = await import("../src/store/index.js");
const { createApp } = await import("../src/app.js");
const {
  isNeonConfigured,
  loadNormalizedStateFromNeon,
  runSystemTransaction,
  closePool
} = await import("../src/db/neon.js");
const { dbBulkImportLeads, dbUpsertIntegration } = await import("../src/db/repository.js");
const { escapeCsvCell } = await import("../src/utils/validation.js");
const {
  signSessionToken,
  encryptTokenAES,
  decryptTokenAES,
  signOAuthState,
  verifyOAuthState
} = await import("../src/utils/crypto.js");

const neonEnabled = isNeonConfigured() && process.env.SKIP_LIVE_NEON_TESTS !== "1";

if (!neonEnabled) {
  globalThis.__CLOUDFLARE_WORKER__ = true;
  store.initEmpty();
  store.setPersistenceAdapter({ save: () => { } });
} else {
  const snap = await loadNormalizedStateFromNeon();
  if (snap) store.hydrateFromObject(snap);
  store.setPersistenceAdapter({ save: () => { } });
}

const app = createApp();

async function invokeApp(method, reqPath, { headers = {}, body } = {}) {
  const rawBody = body === undefined
    ? ""
    : (typeof body === "string" ? body : JSON.stringify(body));

  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    lowerHeaders[k.toLowerCase()] = v;
  }
  if (rawBody && !lowerHeaders["content-type"]) {
    lowerHeaders["content-type"] = "application/json";
  }
  if (rawBody) {
    lowerHeaders["content-length"] = String(Buffer.byteLength(rawBody));
  }

  const req = new Readable({
    read() {
      if (rawBody) this.push(rawBody);
      this.push(null);
    }
  });
  req.method = method.toUpperCase();
  req.url = reqPath;
  req.originalUrl = reqPath;
  req.headers = lowerHeaders;
  req.rawBody = rawBody;
  const sock = new Duplex({ read() { }, write(_c, _e, cb) { cb(); } });
  sock.remoteAddress = "127.0.0.1";
  req.socket = sock;
  req.connection = sock;

  return new Promise((resolve, reject) => {
    const resHeaders = {};
    const chunks = [];
    const res = {
      statusCode: 200,
      headersSent: false,
      locals: {},
      on() { return this; },
      setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
      getHeader(k) { return resHeaders[k.toLowerCase()]; },
      removeHeader(k) { delete resHeaders[k.toLowerCase()]; },
      status(code) { this.statusCode = code; return this; },
      type(mime) { this.setHeader("content-type", mime); return this; },
      set(k, v) { this.setHeader(k, v); return this; },
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v);
      },
      write(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        return true;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({
          status: this.statusCode,
          headers: resHeaders,
          text: async () => text,
          json: async () => JSON.parse(text)
        });
      },
      json(obj) {
        this.setHeader("content-type", "application/json");
        this.end(JSON.stringify(obj));
      },
      send(val) {
        if (typeof val === "object" && val !== null && !Buffer.isBuffer(val)) {
          return this.json(val);
        }
        this.end(val === undefined ? "" : String(val));
      },
      redirect(codeOrUrl, maybeUrl) {
        this.statusCode = typeof codeOrUrl === "number" ? codeOrUrl : 302;
        this.setHeader("location", typeof codeOrUrl === "number" ? maybeUrl : codeOrUrl);
        this.end("");
      }
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
      else if (!res.headersSent) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Not found" }));
      }
    });
  });
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}`, err);
    process.exitCode = 1;
  }
}

const runSuffix = Date.now().toString(36);
const createdOrgIds = [];

try {
  // Register two independent tenant accounts (Tenant A and Tenant B)
  let tokenA = "";
  let orgA = "";
  let userA = "";
  let tokenB = "";
  let orgB = "";

  await test("1. Multi-tenant registration, PBKDF2 login, and strict token auth", async () => {
    // Missing auth must return 401
    const unauth = await invokeApp("GET", "/api/leads");
    assert.equal(unauth.status, 401);

    // Tampered JWT must return 401
    const tampered = await invokeApp("GET", "/api/leads", {
      headers: { Authorization: "Bearer invalid.jwt.token" }
    });
    assert.equal(tampered.status, 401);

    // Spoofed headers without JWT must return 401
    const spoofed = await invokeApp("GET", "/api/leads", {
      headers: { "X-Org-Id": "default_tenant", "X-User-Role": "Admin", "X-User-Id": "usr_admin" }
    });
    assert.equal(spoofed.status, 401);

    // Register Org A with password containing special characters
    const regA = await invokeApp("POST", "/api/register", {
      body: {
        name: "Tenant Alpha Admin",
        organizationName: "Alpha Test Corp",
        email: `alpha_${runSuffix}@tenant-a.test`,
        password: "P@ss!#2026$%Strong",
        confirmPassword: "P@ss!#2026$%Strong"
      }
    });
    const regAJson = await regA.json();
    assert.equal(regA.status, 201);
    assert.equal(regAJson.success, true);
    tokenA = regAJson.token;
    orgA = regAJson.user.organization_id;
    userA = regAJson.user.id;
    createdOrgIds.push(orgA);

    // Wrong password rejected (401)
    const badLogin = await invokeApp("POST", "/api/login", {
      body: { email: `alpha_${runSuffix}@tenant-a.test`, password: "WrongPassword123!" }
    });
    assert.equal(badLogin.status, 401);

    // Register Org B
    const regB = await invokeApp("POST", "/api/register", {
      body: {
        name: "Tenant Beta Admin",
        organizationName: "Beta Test Corp",
        email: `beta_${runSuffix}@tenant-b.test`,
        password: "B@ta!Password#2026",
        confirmPassword: "B@ta!Password#2026"
      }
    });
    const regBJson = await regB.json();
    assert.equal(regB.status, 201);
    tokenB = regBJson.token;
    orgB = regBJson.user.organization_id;
    createdOrgIds.push(orgB);
    assert.notEqual(orgA, orgB);
  });

  await test("2. Input validation (zod: strict allow-list, formula CSV escape, error format)", async () => {
    const badName = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Invalid!@#Name123", phone: "+919876543210", email: "valid@test.com" }
    });
    assert.equal(badName.status, 400);
    const badNameJson = await badName.json();
    assert.ok(badNameJson.error && badNameJson.field && badNameJson.rule);

    const badPunctName = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Aarav O'Connor-Prospect", phone: "+919876543210" }
    });
    assert.equal(badPunctName.status, 400);

    const badFormulaCompany = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Valid Lead Name", company: "=HYPERLINK(\"http://evil\",\"Acme Corp\")", phone: "+919876543210" }
    });
    assert.equal(badFormulaCompany.status, 400);

    const badEmail = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Valid Lead Name", phone: "+919876543210", email: "bad-email" }
    });
    assert.equal(badEmail.status, 400);

    const badPhone = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Valid Lead Name", phone: "12", email: "valid@test.com" }
    });
    assert.equal(badPhone.status, 400);

    assert.equal(escapeCsvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  });

  let createdLeadId = "";
  let createdTeamId = "";
  let createdRepId = "";
  let createdApiKeyId = "";

  await test("3. Complete CRUD across leads, users, teams, notes, followups, calls, notifications, api_keys", async () => {
    // Create User in Org A (Sales Executive)
    const uRes = await invokeApp("POST", "/api/users", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: "Rep Alpha One",
        email: `rep_${runSuffix}@tenant-a.test`,
        password: "Rep!Password123",
        role: "Sales Executive",
        phone: "+919800011122"
      }
    });
    const uJson = await uRes.json();
    assert.equal(uRes.status, 201);
    createdRepId = uJson.data.id;

    // Create Team in Org A
    const tRes = await invokeApp("POST", "/api/teams", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { teamName: "Enterprise Squad", members: [createdRepId], region: "West" }
    });
    const tJson = await tRes.json();
    assert.equal(tRes.status, 201);
    createdTeamId = tJson.data.id;

    // Create Lead in Org A
    const lRes = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: "Aarav_Prospect",
        company: "Acme_Corp",
        email: `aarav_${runSuffix}@prospect.test`,
        phone: "+919811122233",
        source: "Website",
        priority: "High",
        value: 50000
      }
    });
    const lJson = await lRes.json();
    assert.equal(lRes.status, 201);
    createdLeadId = lJson.data.id;

    // Update Lead Status
    const stRes = await invokeApp("PATCH", `/api/leads/${createdLeadId}/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { status: "Connected" }
    });
    assert.equal(stRes.status, 200);

    // Add Note
    const nRes = await invokeApp("POST", `/api/leads/${createdLeadId}/notes`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { text: "Discussed annual contract terms." }
    });
    assert.equal(nRes.status, 201);

    // Log Call
    const cRes = await invokeApp("POST", `/api/leads/${createdLeadId}/call`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { duration: 185, outcome: "Connected Interested", notes: "Requested proposal" }
    });
    assert.equal(cRes.status, 200);

    // Schedule Follow-Up
    const fRes = await invokeApp("POST", `/api/leads/${createdLeadId}/followup`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { scheduledDate: "2026-12-05", scheduledTime: "11:00", type: "Demo", notes: "Product demo" }
    });
    assert.equal(fRes.status, 201);

    // CSV Export returns sanitized lead data cleanly
    const csvRes = await invokeApp("GET", "/api/leads/export", {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("Aarav_Prospect"));
    assert.ok(csvText.includes("Acme_Corp"));

    // Create API Key in Org A
    const kRes = await invokeApp("POST", "/api/v1/api-keys", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "Zapier OrgA Key" }
    });
    const kJson = await kRes.json();
    assert.equal(kRes.status, 201);
    assert.ok(kJson.plainKey);
    createdApiKeyId = kJson.keyRecord.id;
  });

  await test("4. Strict Cross-Tenant Isolation (Org B cannot read, mutate, assign, or delete Org A data)", async () => {
    const bList = await invokeApp("GET", "/api/leads", { headers: { Authorization: `Bearer ${tokenB}` } });
    const bListJson = await bList.json();
    assert.equal(bListJson.data.some(l => l.id === createdLeadId), false);

    const bGet = await invokeApp("GET", `/api/leads/${createdLeadId}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(bGet.status, 404);

    const bPut = await invokeApp("PUT", `/api/leads/${createdLeadId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { priority: "Urgent" }
    });
    assert.equal(bPut.status, 404);

    const bStatus = await invokeApp("PATCH", `/api/leads/${createdLeadId}/status`, {
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { status: "Closed Lost" }
    });
    assert.equal(bStatus.status, 404);

    const bDel = await invokeApp("DELETE", `/api/leads/${createdLeadId}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(bDel.status, 404);

    const bTeamDel = await invokeApp("DELETE", `/api/teams/${createdTeamId}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(bTeamDel.status, 404);

    const bUserDel = await invokeApp("DELETE", `/api/users/${createdRepId}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(bUserDel.status, 404);

    const aKeys = await (await invokeApp("GET", "/api/v1/api-keys", { headers: { Authorization: `Bearer ${tokenA}` } })).json();
    assert.equal(aKeys.keys.some(k => k.id === createdApiKeyId), true);

    const bKeys = await (await invokeApp("GET", "/api/v1/api-keys", { headers: { Authorization: `Bearer ${tokenB}` } })).json();
    assert.equal(bKeys.keys.some(k => k.id === createdApiKeyId), false);

    const bKeyDel = await invokeApp("DELETE", `/api/v1/api-keys/${createdApiKeyId}`, { headers: { Authorization: `Bearer ${tokenB}` } });
    assert.equal(bKeyDel.status, 404);
  });

  await test("5. RBAC enforcement: Sales Executive gets 403 on admin endpoints", async () => {
    const repToken = await signSessionToken({
      sub: createdRepId,
      org: orgA,
      role: "Sales Executive",
      email: `rep_${runSuffix}@tenant-a.test`,
      type: "access"
    });
    const res1 = await invokeApp("POST", "/api/users", {
      headers: { Authorization: `Bearer ${repToken}` },
      body: { name: "Unauthorized User", email: "unauth@test.com" }
    });
    assert.equal(res1.status, 403);

    const res2 = await invokeApp("GET", "/api/v1/api-keys", {
      headers: { Authorization: `Bearer ${repToken}` }
    });
    assert.equal(res2.status, 403);
  });

  await test("6. Google OAuth login redirect-URI allowlist, PKCE state validation, and rotated AES encryption", async () => {
    const badRedirect = await invokeApp("GET", "/api/auth/google/start?redirect_uri=https://evil-phish.example.com/cb");
    assert.equal(badRedirect.status, 400);

    const goodStart = await invokeApp("GET", "/api/auth/google/start");
    const startJson = await goodStart.json();
    assert.equal(goodStart.status, 200);
    assert.ok(startJson.authUrl.includes("code_challenge_method=S256"));
    assert.ok(startJson.authUrl.includes("code_challenge="));

    const badStateCb = await invokeApp("GET", "/api/auth/google/callback?code=fake&state=tampered.state");
    assert.equal(badStateCb.status, 403);

    // Key rotation: encrypt under old key, decrypt with "newKey,oldKey"
    const oldKey = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const newKey = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
    process.env.INTEGRATION_ENCRYPTION_KEY = oldKey;
    const cipherV1 = await encryptTokenAES("oauth_google_secret_refresh");
    assert.ok(cipherV1.startsWith("v1:"));

    process.env.INTEGRATION_ENCRYPTION_KEY = `${newKey},${oldKey}`;
    assert.equal(await decryptTokenAES(cipherV1), "oauth_google_secret_refresh");

    const signedState = await signOAuthState({ flow: "google_login", redirectUri: "http://localhost:5000/api/auth/google/callback" }, 60);
    const verified = await verifyOAuthState(signedState);
    assert.equal(verified.flow, "google_login");
  });

  await test("7. Auth endpoint rate limiting returns 429 after repeated failures", async () => {
    let saw429 = false;
    for (let i = 0; i < 18; i++) {
      const r = await invokeApp("POST", "/api/login", {
        headers: { "X-Forwarded-For": "198.51.100.77" },
        body: { email: `ratelimit_${runSuffix}@test.com`, password: "wrongpassword" }
      });
      if (r.status === 429) {
        saw429 = true;
        break;
      }
    }
    assert.equal(saw429, true);
  });

  if (neonEnabled) {
    await test("8. Live Neon persistence (all entities + encrypted tokens) & fresh-session reload check", async () => {
      const intRec = store.upsertIntegration(orgA, "meta", { status: "connected", display_name: "Alpha Meta" });
      const tokenRec = {
        encrypted_access_token: await encryptTokenAES("live_neon_secret_token"),
        scopes: ["leads_retrieval"]
      };
      await dbUpsertIntegration(orgA, intRec, tokenRec);

      const reloaded = await loadNormalizedStateFromNeon();
      assert.ok(reloaded);
      const dbLead = reloaded.leads.find(l => l.id === createdLeadId && l.organization_id === orgA);
      assert.ok(dbLead, "Lead must survive fresh Neon reload");
      assert.equal(dbLead.status, "Connected");
      assert.ok(Array.isArray(dbLead.notes) && dbLead.notes.length >= 2);
      assert.ok(reloaded.followUps.some(f => f.leadId === createdLeadId && f.organization_id === orgA));
      assert.ok(reloaded.teams.some(t => t.id === createdTeamId && t.organization_id === orgA));
      assert.ok(reloaded.users.some(u => u.id === createdRepId && u.organization_id === orgA));
      assert.ok(reloaded.apiKeys.some(k => k.id === createdApiKeyId && k.organization_id === orgA));
      const dbTok = reloaded.integrationTokens.find(t => t.organization_id === orgA && t.integration_id === intRec.id);
      assert.ok(dbTok && dbTok.encrypted_access_token.startsWith("v1:"), "OAuth token must be encrypted in Neon");
      assert.equal(await decryptTokenAES(dbTok.encrypted_access_token), "live_neon_secret_token");
    });

    await test("9. Live Neon transaction rollback: failed mid-batch bulk import writes zero rows", async () => {
      const batchLead1 = { id: `rb_1_${runSuffix}`, name: "Rollback_One", phone: "+919700011101", email: `rb1_${runSuffix}@test.com` };
      const batchLead2 = { id: `rb_2_${runSuffix}`, name: "Rollback_Two", phone: "+919700011102", email: `rb2_${runSuffix}@test.com` };

      await assert.rejects(async () => {
        await dbBulkImportLeads(orgA, [batchLead1, batchLead2], null, { forceFailAtIndex: 1 });
      }, /Simulated mid-transaction failure/);

      const reloaded = await loadNormalizedStateFromNeon();
      assert.equal(reloaded.leads.some(l => l.id === batchLead1.id || l.id === batchLead2.id), false);
    });
  } else {
    console.log("ℹ️  Skipping live Neon persistence/rollback tests (DATABASE_URL not configured in test env)");
  }

  await test("10. Delete operations target exact intended rows", async () => {
    const delKey = await invokeApp("DELETE", `/api/v1/api-keys/${createdApiKeyId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(delKey.status, 200);

    const delLead = await invokeApp("DELETE", `/api/leads/${createdLeadId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(delLead.status, 200);

    const afterDel = await invokeApp("GET", `/api/leads/${createdLeadId}`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(afterDel.status, 404);
  });

  console.log(`\n🎉 Hardening suite finished: ${passed} passed${neonEnabled ? " (including live Neon DB)" : " (in-process)"}.`);
} finally {
  if (neonEnabled && createdOrgIds.length > 0) {
    try {
      await runSystemTransaction(async (client) => {
        await client.query("DELETE FROM organizations WHERE id = ANY($1::text[])", [createdOrgIds]);
      });
      console.log(`🧹 Cleaned up temporary test organizations in Neon: ${createdOrgIds.join(", ")}`);
    } catch (err) {
      console.warn("Cleanup warning:", err.message);
    }
    await closePool();
  }
}
