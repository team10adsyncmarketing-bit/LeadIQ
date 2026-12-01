import assert from "node:assert/strict";
import { Readable, Duplex } from "node:stream";

// Isolate test state in memory without overwriting local data/db.json
globalThis.__CLOUDFLARE_WORKER__ = true;
process.env.INTEGRATION_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.OAUTH_STATE_SECRET = "test_oauth_state_secret_2026";
process.env.META_APP_SECRET = "test_meta_app_secret";
process.env.WHATSAPP_APP_SECRET = "test_wa_app_secret";

const { store } = await import("../src/store/index.js");
const { createApp } = await import("../src/app.js");
const { encryptTokenAES, decryptTokenAES, signOAuthState, verifyOAuthState, signSessionToken, hmacSha256 } = await import("../src/utils/crypto.js");
const { runScheduledMaintenance } = await import("../src/services/providerSyncService.js");

store.initEmpty();
store.setPersistenceAdapter({ save: () => {} });

const app = createApp();

/**
 * In-process Express request dispatcher (avoids TCP port binding in sandboxed environments).
 */
async function invokeApp(method, path, { headers = {}, body } = {}) {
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
  req.url = path;
  req.originalUrl = path;
  req.headers = lowerHeaders;
  req.rawBody = rawBody;
  const sock = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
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

// Seed Org A and Org B
const orgA = store.ensureOrganization("org_alpha", { name: "Alpha Realty", public_key: "pub_alpha_111" });
const orgB = store.ensureOrganization("org_beta", { name: "Beta Motors", public_key: "pub_beta_222" });

const adminTokenA = await signSessionToken({ sub: "usr_alpha_admin", org: orgA.id, role: "Admin", email: "admin@alpha.test", type: "access" });
const repTokenA = await signSessionToken({ sub: "usr_rep_1", org: orgA.id, role: "Sales Executive", email: "rep@alpha.test", type: "access" });
const adminTokenB = await signSessionToken({ sub: "usr_beta_admin", org: orgB.id, role: "Admin", email: "admin@beta.test", type: "access" });

await test("1. AES-GCM encryption and signed OAuth state verification", async () => {
  const cipher = await encryptTokenAES("secret_oauth_token_123");
  assert.ok(cipher.includes(":"));
  assert.equal(await decryptTokenAES(cipher), "secret_oauth_token_123");

  const state = await signOAuthState({ organization_id: orgA.id, user_id: "usr_admin", provider: "meta" }, 60);
  const decoded = await verifyOAuthState(state);
  assert.equal(decoded.organization_id, orgA.id);
  assert.equal(decoded.provider, "meta");

  assert.equal(await verifyOAuthState(state + "tamper"), null);
});

await test("2. Tenant isolation: leads ingested for Org A never appear for Org B", async () => {
  const res = await invokeApp("POST", `/api/public/leads/${orgA.public_key}`, {
    body: {
      name: "Alice Alpha",
      phone: "+919811100001",
      email: "alice@alpha.test",
      source: "Website"
    }
  });
  const json = await res.json();
  assert.equal(res.status, 200);
  assert.equal(json.success, true);
  const leadAId = json.leadId;

  const listARes = await invokeApp("GET", "/api/leads", { headers: { Authorization: `Bearer ${adminTokenA}` } });
  const listA = await listARes.json();
  assert.ok(listA.data.some(l => l.id === leadAId));

  const listBRes = await invokeApp("GET", "/api/leads", { headers: { Authorization: `Bearer ${adminTokenB}` } });
  const listB = await listBRes.json();
  assert.equal(listB.data.some(l => l.id === leadAId), false);

  const detailBRes = await invokeApp("GET", `/api/leads/${leadAId}`, { headers: { Authorization: `Bearer ${adminTokenB}` } });
  assert.equal(detailBRes.status, 404);
});

await test("3. Admin-only integration access control (403 for non-admin)", async () => {
  const repRes = await invokeApp("POST", "/api/integrations/meta/disconnect", {
    headers: { Authorization: `Bearer ${repTokenA}` }
  });
  assert.equal(repRes.status, 403);
});

await test("4. Duplicate webhook deliveries create only one lead", async () => {
  store.upsertIntegration(orgB.id, "google_ads", {
    status: "connected",
    config: { webhookKey: "gkey_beta_test" }
  });
  const payload = {
    google_key: "gkey_beta_test",
    lead_id: "g_unique_999",
    user_column_data: [
      { column_id: "FULL_NAME", string_value: "Bob Beta" },
      { column_id: "PHONE_NUMBER", string_value: "+919822200002" },
      { column_id: "EMAIL", string_value: "bob@beta.test" }
    ]
  };

  const r1 = await invokeApp("POST", "/api/webhooks/google-ads", { body: payload });
  const j1 = await r1.json();
  assert.equal(r1.status, 200);
  assert.equal(j1.duplicate, false);

  const r2 = await invokeApp("POST", "/api/webhooks/google-ads", { body: payload });
  const j2 = await r2.json();
  assert.equal(r2.status, 200);
  assert.equal(j2.duplicate, true);

  const orgBLeads = store.getLeadsForOrg(orgB.id);
  assert.equal(orgBLeads.filter(l => l.external_lead_id === "g_unique_999").length, 1);
});

await test("5. Invalid Meta & WhatsApp HMAC signatures are rejected with 401", async () => {
  const badMeta = await invokeApp("POST", "/api/webhooks/meta", {
    headers: { "X-Hub-Signature-256": "sha256=deadbeef" },
    body: { entry: [] }
  });
  assert.equal(badMeta.status, 401);

  const badWa = await invokeApp("POST", "/api/webhooks/whatsapp", {
    headers: { "X-Hub-Signature-256": "sha256=badbadbad" },
    body: { entry: [] }
  });
  assert.equal(badWa.status, 401);

  const raw = JSON.stringify({ entry: [] });
  const sig = "sha256=" + await hmacSha256(process.env.META_APP_SECRET, raw);
  const okMeta = await invokeApp("POST", "/api/webhooks/meta", {
    headers: { "X-Hub-Signature-256": sig },
    body: raw
  });
  assert.equal(okMeta.status, 200);
});

await test("6. Expired token flips integration status to needs_reconnect during cron", async () => {
  const metaInt = store.upsertIntegration(orgA.id, "meta", { status: "connected", display_name: "Alpha Meta" });
  store.setIntegrationTokens(orgA.id, metaInt.id, {
    encrypted_access_token: await encryptTokenAES("expired_tok"),
    expires_at: new Date(Date.now() - 60000).toISOString()
  });

  const summary = await runScheduledMaintenance();
  assert.ok(summary.markedReconnect >= 1);
  const updated = store.getIntegration(orgA.id, "meta");
  assert.equal(updated.status, "needs_reconnect");
});

await test("7. Website public endpoint rejects bad input and ignores honeypot", async () => {
  const emptyRes = await invokeApp("POST", `/api/public/leads/${orgA.public_key}`, { body: {} });
  assert.equal(emptyRes.status, 400);

  const badEmailRes = await invokeApp("POST", `/api/public/leads/${orgA.public_key}`, {
    body: { name: "Bad Email", email: "not-an-email" }
  });
  assert.equal(badEmailRes.status, 400);

  const botRes = await invokeApp("POST", `/api/public/leads/${orgA.public_key}`, {
    body: { name: "Spam Bot", phone: "+919999999999", _hp_trap: "bot" }
  });
  const botJson = await botRes.json();
  assert.equal(botRes.status, 200);
  assert.equal(botJson.status, "ignored_bot");
});

await test("8. Tokens are never returned by GET /api/integrations", async () => {
  const res = await invokeApp("GET", "/api/integrations", { headers: { Authorization: `Bearer ${adminTokenA}` } });
  const rawText = await res.text();
  assert.equal(res.status, 200);
  assert.equal(rawText.includes("encrypted_access_token"), false);
  assert.equal(rawText.includes("encryptedPageTokens"), false);
});

console.log(`\n🎉 All ${passed} integration platform tests passed.`);
