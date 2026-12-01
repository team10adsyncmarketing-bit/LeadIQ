import assert from "node:assert/strict";
import { Readable, Duplex } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.resolve(__dirname, "../../backend/.env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}

process.env.JWT_SECRET = process.env.JWT_SECRET || "qa_hardening_jwt_secret_2026_32bytes";
process.env.INTEGRATION_ENCRYPTION_KEY = process.env.INTEGRATION_ENCRYPTION_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.OAUTH_STATE_SECRET = process.env.OAUTH_STATE_SECRET || "qa_hardening_state_secret_2026";

const { store } = await import("../../backend/src/store/index.js");
const { createApp } = await import("../../backend/src/app.js");
const { resetAuthRateLimiter } = await import("../../backend/src/middleware/auth.js");
const { isNeonConfigured, loadNormalizedStateFromNeon, runSystemTransaction, closePool } = await import("../../backend/src/db/neon.js");
const { sha256 } = await import("../../backend/src/utils/crypto.js");
const { dbSaveResetToken } = await import("../../backend/src/db/repository.js");

const neonEnabled = isNeonConfigured() && process.env.SKIP_LIVE_NEON_TESTS !== "1";
if (neonEnabled) {
  const snap = await loadNormalizedStateFromNeon();
  if (snap) store.hydrateFromObject(snap);
} else {
  globalThis.__CLOUDFLARE_WORKER__ = true;
  store.initEmpty();
}
store.setPersistenceAdapter({ save: () => {} });

const app = createApp();

async function invokeApp(method, reqPath, { headers = {}, body } = {}) {
  const rawBody = body === undefined ? "" : (typeof body === "string" ? body : JSON.stringify(body));
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers)) lowerHeaders[k.toLowerCase()] = v;
  if (rawBody && !lowerHeaders["content-type"]) lowerHeaders["content-type"] = "application/json";
  if (rawBody) lowerHeaders["content-length"] = String(Buffer.byteLength(rawBody));

  const req = new Readable({ read() { if (rawBody) this.push(rawBody); this.push(null); } });
  req.method = method.toUpperCase();
  req.url = reqPath;
  req.originalUrl = reqPath;
  req.headers = lowerHeaders;
  req.rawBody = rawBody;
  const sock = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
  sock.remoteAddress = "203.0.113.10";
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
      writeHead(code, hdrs = {}) { this.statusCode = code; for (const [k, v] of Object.entries(hdrs)) this.setHeader(k, v); },
      write(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return true; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString("utf8");
        resolve({ status: this.statusCode, headers: resHeaders, text: async () => text, json: async () => JSON.parse(text) });
      },
      json(obj) { this.setHeader("content-type", "application/json"); this.end(JSON.stringify(obj)); },
      send(val) { if (typeof val === "object" && val !== null && !Buffer.isBuffer(val)) return this.json(val); this.end(val === undefined ? "" : String(val)); },
      redirect(codeOrUrl, maybeUrl) {
        this.statusCode = typeof codeOrUrl === "number" ? codeOrUrl : 302;
        this.setHeader("location", typeof codeOrUrl === "number" ? maybeUrl : codeOrUrl);
        this.end("");
      }
    };
    app.handle(req, res, (err) => {
      if (err) reject(err);
      else if (!res.headersSent) { res.statusCode = 404; res.end(JSON.stringify({ error: "Not found" })); }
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

const ts = Date.now().toString(36);
const createdOrgIds = [];

try {
  let tokenA = "";
  let orgA = "";
  let tokenB = "";
  let orgB = "";
  let inactiveAgentId = "";
  let activeAgentId = "";
  let activeAgentToken = "";

  await test("QA-01 (P0): Password policy & no user enumeration on register/login/forgot-password", async () => {
    resetAuthRateLimiter();
    // Weak password rejected
    const weakReg = await invokeApp("POST", "/api/register", {
      body: { name: "QA Test User", organizationName: "QA Tenant One", email: `qa_weak_${ts}@test.local`, password: "password", confirmPassword: "password" }
    });
    assert.equal(weakReg.status, 400);

    // Password containing name/email rejected
    const selfNameReg = await invokeApp("POST", "/api/register", {
      body: { name: "QA Alpha", organizationName: "QA Tenant One", email: `qa_name_${ts}@test.local`, password: "Alpha@Password2026!", confirmPassword: "Alpha@Password2026!" }
    });
    assert.equal(selfNameReg.status, 400);

    // Mismatched confirmPassword rejected
    const mismatchReg = await invokeApp("POST", "/api/register", {
      body: { name: "QA Admin", organizationName: "QA Tenant One", email: `qa_mis_${ts}@test.local`, password: "Strong!Vault#2026", confirmPassword: "Other!Vault#2026" }
    });
    assert.equal(mismatchReg.status, 400);

    // Valid Tenant A & Tenant B registrations
    const regA = await invokeApp("POST", "/api/register", {
      body: { name: "QA Owner One", organizationName: "QA Tenant Alpha", email: `qa_a_${ts}@test.local`, password: "Strong!Vault#2026", confirmPassword: "Strong!Vault#2026" }
    });
    assert.equal(regA.status, 201);
    const jA = await regA.json();
    tokenA = jA.token;
    orgA = jA.user.organization_id;
    createdOrgIds.push(orgA);

    // Duplicate registration returns generic error (no email enumeration confirmation)
    const dupReg = await invokeApp("POST", "/api/register", {
      body: { name: "QA Copy", organizationName: "QA Copy Org", email: `qa_a_${ts}@test.local`, password: "Strong!Vault#2026", confirmPassword: "Strong!Vault#2026" }
    });
    assert.equal(dupReg.status, 400);
    const dupJson = await dupReg.json();
    assert.equal(dupJson.error.includes("already exists"), false);

    // Generic error on wrong password & nonexistent email
    const bad1 = await invokeApp("POST", "/api/login", { body: { email: `qa_a_${ts}@test.local`, password: "Wrong!Pass#2026" } });
    const bad2 = await invokeApp("POST", "/api/login", { body: { email: `nobody_${ts}@test.local`, password: "Wrong!Pass#2026" } });
    assert.equal((await bad1.json()).error, (await bad2.json()).error);

    // Tenant B
    const regB = await invokeApp("POST", "/api/register", {
      body: { name: "QA Owner Two", organizationName: "QA Tenant Beta", email: `qa_b_${ts}@test.local`, password: "Beta!Vault#2026", confirmPassword: "Beta!Vault#2026" }
    });
    assert.equal(regB.status, 201);
    const jB = await regB.json();
    tokenB = jB.token;
    orgB = jB.user.organization_id;
    createdOrgIds.push(orgB);
  });

  await test("QA-02 (P0): Rate limit triggers 429 on 6th attempt in 15m window", async () => {
    resetAuthRateLimiter();
    let status = 200;
    for (let i = 0; i < 6; i++) {
      const r = await invokeApp("POST", "/api/forgot-password", {
        headers: { "X-Forwarded-For": "203.0.113.99" },
        body: { email: `rl_${ts}@test.local` }
      });
      status = r.status;
    }
    assert.equal(status, 429);
    resetAuthRateLimiter();
  });

  await test("QA-03 (P0): Logout and Password Change invalidate active JWT session", async () => {
    const resMe1 = await invokeApp("GET", "/api/auth/me", { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(resMe1.status, 200);

    const outRes = await invokeApp("POST", "/api/logout", { headers: { Authorization: `Bearer ${tokenA}` }, body: {} });
    assert.equal(outRes.status, 200);

    const resMeAfterLogout = await invokeApp("GET", "/api/auth/me", { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(resMeAfterLogout.status, 401);

    // Re-login and change password
    const l2 = await invokeApp("POST", "/api/login", { body: { email: `qa_a_${ts}@test.local`, password: "Strong!Vault#2026" } });
    const l2Json = await l2.json();
    const oldToken = l2Json.token;

    const cp = await invokeApp("POST", "/api/change-password", {
      headers: { Authorization: `Bearer ${oldToken}` },
      body: { currentPassword: "Strong!Vault#2026", newPassword: "Updated!Vault#2026", confirmPassword: "Updated!Vault#2026" }
    });
    assert.equal(cp.status, 200);
    const cpJson = await cp.json();
    tokenA = cpJson.token;

    const afterCpOld = await invokeApp("GET", "/api/auth/me", { headers: { Authorization: `Bearer ${oldToken}` } });
    assert.equal(afterCpOld.status, 401);
  });

  await test("QA-04 (P0): Mass assignment (.strict()), __proto__ rejection, XSS stripping, CORS & Security Headers", async () => {
    // Unknown fields rejected (.strict())
    const massAssign = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "QA Lead Mass", phone: "+919876500001", tenant_id: orgB, role: "Admin" }
    });
    assert.equal(massAssign.status, 400);

    // Prototype pollution key rejected
    const protoAttempt = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: '{"name":"QA Lead Proto","phone":"+919876500002","__proto__":{"polluted":true}}'
    });
    assert.equal(protoAttempt.status, 400);

    // Disallowed CORS origin rejected on state-changing request
    const badOrigin = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}`, Origin: "https://attacker.example.com" },
      body: { name: "QA CORS Probe", phone: "+919876500003" }
    });
    assert.equal(badOrigin.status, 403);

    // Strict allow-list REJECTS HTML/XSS/SQLi payloads with HTTP 400 { error, field, rule }; security headers present
    const xssCompanyRes = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: "QA HTML Probe",
        company: "<script>alert(1)</script>SafeCo",
        phone: "+919876500004"
      }
    });
    assert.equal(xssCompanyRes.status, 400);
    assert.equal(xssCompanyRes.headers["x-content-type-options"], "nosniff");
    assert.equal(xssCompanyRes.headers["x-frame-options"], "DENY");
    const xssErr = await xssCompanyRes.json();
    assert.ok(xssErr.error && xssErr.field && xssErr.rule);

    const sqliNoteRes = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: "QA Valid Lead",
        company: "SafeCo",
        phone: "+919876500004",
        notes: "<b>test</b> Hello ' OR '1'='1"
      }
    });
    assert.equal(sqliNoteRes.status, 400);
    const sqliErr = await sqliNoteRes.json();
    assert.ok(sqliErr.error && sqliErr.field && sqliErr.rule);

    const validLeadRes = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: "QA Valid Lead",
        company: "SafeCo",
        phone: "+919876500004",
        notes: "Safe alphanumeric note."
      }
    });
    assert.equal(validLeadRes.status, 201);
    const leadData = (await validLeadRes.json()).data;

    // Clean up probe lead
    await invokeApp("DELETE", `/api/leads/${leadData.id}`, { headers: { Authorization: `Bearer ${tokenA}` } });
  });

  await test("QA-05 (P0/P1): Optimistic locking (409), partial PATCH, invalid status transition (400), soft delete (404)", async () => {
    const cRes = await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "QA Lock Lead", phone: "+919876500010", email: `qa_lock_${ts}@test.local`, value: 12000 }
    });
    assert.equal(cRes.status, 201);
    const lead = (await cRes.json()).data;

    // Partial PATCH increments version
    const p1 = await invokeApp("PATCH", `/api/leads/${lead.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { value: 25000, version: 1 }
    });
    assert.equal(p1.status, 200);
    assert.equal((await p1.json()).data.version, 2);

    // Stale version fails with 409 Conflict
    const stale = await invokeApp("PUT", `/api/leads/${lead.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { value: 30000, version: 1 }
    });
    assert.equal(stale.status, 409);

    // Closed Won -> New rejected
    await invokeApp("PATCH", `/api/leads/${lead.id}/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { status: "Closed Won" }
    });
    const badTransition = await invokeApp("PATCH", `/api/leads/${lead.id}/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { status: "New" }
    });
    assert.equal(badTransition.status, 400);

    // Soft delete hides lead from GET
    const del = await invokeApp("DELETE", `/api/leads/${lead.id}`, { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(del.status, 200);
    const afterDel = await invokeApp("GET", `/api/leads/${lead.id}`, { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(afterDel.status, 404);
  });

  await test("QA-06 (P1): Inactive agent skipped in assignment, negative call duration rejected, follow-up PATCH & reports", async () => {
    const actUser = await (await invokeApp("POST", "/api/users", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "QA Active Agent", email: `agent_act_${ts}@test.local`, password: "Agent!Pass#2026", role: "Sales Executive" }
    })).json();
    activeAgentId = actUser.data.id;

    const inactUser = await (await invokeApp("POST", "/api/users", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "QA Inactive Agent", email: `agent_inact_${ts}@test.local`, password: "Agent!Pass#2026", role: "Sales Executive" }
    })).json();
    inactiveAgentId = inactUser.data.id;

    await invokeApp("PUT", `/api/users/${inactiveAgentId}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { status: "inactive" }
    });

    const leadR = await (await invokeApp("POST", "/api/leads", {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: "QA Assign Lead", phone: "+919876500020" }
    })).json();
    const leadId = leadR.data.id;

    // Assign to inactive agent must fail
    const badAssign = await invokeApp("POST", `/api/leads/${leadId}/assign`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { userId: inactiveAgentId }
    });
    assert.equal(badAssign.status, 400);

    // Assign to active agent succeeds
    const okAssign = await invokeApp("POST", `/api/leads/${leadId}/assign`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { userId: activeAgentId }
    });
    assert.equal(okAssign.status, 200);

    // Negative call duration rejected
    const negCall = await invokeApp("POST", `/api/leads/${leadId}/call`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { duration: -5, outcome: "Connected" }
    });
    assert.equal(negCall.status, 400);

    // Follow-up create & complete
    const fu = await (await invokeApp("POST", `/api/leads/${leadId}/followup`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { scheduledDate: "2026-12-10", scheduledTime: "10:30", type: "Callback", notes: "QA followup note" }
    })).json();
    const fuPatch = await invokeApp("PATCH", `/api/follow-ups/${fu.data.id}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { status: "Completed" }
    });
    assert.equal(fuPatch.status, 200);
    assert.equal((await fuPatch.json()).data.status, "Completed");

    // Pagination + sort + gibberish search
    const pagRes = await (await invokeApp("GET", "/api/leads?sortBy=value&sortDir=asc&page=1&limit=1", {
      headers: { Authorization: `Bearer ${tokenA}` }
    })).json();
    assert.equal(pagRes.success, true);
    assert.ok(pagRes.total >= 1 && pagRes.data.length === 1);

    const gibRes = await (await invokeApp("GET", "/api/leads?search=zzz_nonexistent_gibberish_xyz", {
      headers: { Authorization: `Bearer ${tokenA}` }
    })).json();
    assert.equal(gibRes.total, 0);

    // Reports From > To rejected; empty Org B returns 0 (no NaN)
    const badRange = await invokeApp("GET", "/api/reports/weekly?from=2026-12-10&to=2026-12-01", {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    assert.equal(badRange.status, 400);

    const emptyWeekly = await (await invokeApp("GET", "/api/reports/weekly", {
      headers: { Authorization: `Bearer ${tokenB}` }
    })).json();
    assert.equal(emptyWeekly.data.totalLeads, 0);
    assert.equal(emptyWeekly.data.wonRevenue, 0);
    assert.equal(emptyWeekly.data.conversionRate, "0%");

    // Agent sees only own employee stats; Org A login as agent verifies cross-agent restriction
    const agentLogin = await (await invokeApp("POST", "/api/login", {
      body: { email: `agent_act_${ts}@test.local`, password: "Agent!Pass#2026" }
    })).json();
    activeAgentToken = agentLogin.token;
    const empReport = await (await invokeApp("GET", "/api/reports/employee", {
      headers: { Authorization: `Bearer ${activeAgentToken}` }
    })).json();
    assert.equal(empReport.data.length, 1);
    assert.equal(empReport.data[0].userId, activeAgentId);

    // Single-use reset password token check
    const rawReset = `qa_rst_${ts}_secret`;
    const rHash = await sha256(rawReset);
    const exp = new Date(Date.now() + 60000).toISOString();
    store.saveResetTokenMem(rHash, orgA, activeAgentId, exp);
    await dbSaveResetToken(rHash, orgA, activeAgentId, exp);
    const rp1 = await invokeApp("POST", "/api/reset-password", {
      body: { token: rawReset, newPassword: "Agent!Reset#2026", confirmPassword: "Agent!Reset#2026" }
    });
    assert.equal(rp1.status, 200);
    const rp2 = await invokeApp("POST", "/api/reset-password", {
      body: { token: rawReset, newPassword: "Agent!Reset2#2026", confirmPassword: "Agent!Reset2#2026" }
    });
    assert.equal(rp2.status, 400);

    await invokeApp("DELETE", `/api/leads/${leadId}`, { headers: { Authorization: `Bearer ${tokenA}` } });
  });

  console.log(`\n🎉 QA Hardening API Suite finished: ${passed} passed${neonEnabled ? " (live Neon)" : ""}.`);
} finally {
  if (neonEnabled && createdOrgIds.length > 0) {
    try {
      await runSystemTransaction(async (client) => {
        await client.query("DELETE FROM organizations WHERE id = ANY($1::text[])", [createdOrgIds]);
      });
      console.log(`🧹 Cleaned up QA test organizations: ${createdOrgIds.join(", ")}`);
    } catch (err) {
      console.warn("QA cleanup warning:", err.message);
    }
    await closePool();
  }
}
