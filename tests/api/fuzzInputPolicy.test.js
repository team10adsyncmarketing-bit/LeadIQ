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

process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret_for_fuzz_suite_2026_32b";
process.env.INTEGRATION_ENCRYPTION_KEY = process.env.INTEGRATION_ENCRYPTION_KEY || "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.OAUTH_STATE_SECRET = process.env.OAUTH_STATE_SECRET || "test_oauth_state_secret_2026";

const { store } = await import("../../backend/src/store/index.js");
const { createApp } = await import("../../backend/src/app.js");
const { resetAuthRateLimiter } = await import("../../backend/src/middleware/auth.js");
const { isNeonConfigured, loadNormalizedStateFromNeon, runSystemTransaction, closePool } = await import("../../backend/src/db/neon.js");

const neonEnabled = isNeonConfigured() && process.env.SKIP_LIVE_NEON_TESTS !== "1";
console.error("[fuzz] neonEnabled:", neonEnabled, "loading Neon state...");
if (neonEnabled) {
  const snap = await loadNormalizedStateFromNeon();
  if (snap) store.hydrateFromObject(snap);
} else {
  globalThis.__CLOUDFLARE_WORKER__ = true;
  store.initEmpty();
}
console.error("[fuzz] store hydrated");
store.setPersistenceAdapter({ save: () => {} });
const app = createApp();

async function invokeApp(method, reqPath, { headers = {}, body } = {}) {
  const rawBody = body === undefined ? "" : (typeof body === "string" ? body : JSON.stringify(body));
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers)) lowerHeaders[k.toLowerCase()] = String(v);
  if (rawBody && !lowerHeaders["content-type"]) lowerHeaders["content-type"] = "application/json";
  if (rawBody) lowerHeaders["content-length"] = String(Buffer.byteLength(rawBody));

  const req = new Readable({ read() { if (rawBody) this.push(rawBody); this.push(null); } });
  req.method = method.toUpperCase();
  req.url = reqPath;
  req.originalUrl = reqPath;
  req.headers = lowerHeaders;
  req.rawBody = rawBody;
  const sock = new Duplex({ read() {}, write(_c, _e, cb) { cb(); } });
  sock.remoteAddress = "203.0.113.11";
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
    const timer = setTimeout(() => {
      reject(new Error(`invokeApp timeout after 8000ms for ${method} ${reqPath}`));
    }, 8000);
    const origEnd = res.end.bind(res);
    res.end = (chunk) => { clearTimeout(timer); return origEnd(chunk); };
    app.handle(req, res, (err) => {
      clearTimeout(timer);
      if (err) reject(err);
      else if (!res.headersSent) { res.statusCode = 404; origEnd(JSON.stringify({ error: "Not found" })); }
    });
  });
}

const FUZZ_PAYLOADS = [
  { label: "XSS script tag", val: "<script>alert(1)</script>" },
  { label: "XSS img onerror", val: "<img src=x onerror=alert(1)>" },
  { label: "HTML bold tag", val: "<b>test</b>" },
  { label: "JS pseudo URI", val: "javascript:alert(1)" },
  { label: "SQLi OR 1=1", val: "' OR '1'='1" },
  { label: "SQLi DROP TABLE", val: "'; DROP TABLE x; --" },
  { label: "SQLi UNION SELECT", val: "' UNION SELECT 1--" },
  { label: "Template SSTI dollar", val: "${7*7}" },
  { label: "Template SSTI brace", val: "{{7*7}}" },
  { label: "Backtick shell", val: "`id`" },
  { label: "Subshell cmd", val: "$(whoami)" },
  { label: "Semicolon cmd", val: "; ls" },
  { label: "Pipe cmd", val: "| cat" },
  { label: "Path traversal", val: "../../etc/passwd" },
  { label: "URL encoded XSS", val: "%3Cscript%3E" },
  { label: "Double URL encoded XSS", val: "%253Cscript%253E" },
  { label: "Null byte", val: "bad\0name" },
  { label: "RTL override", val: "abc\u202Edef" },
  { label: "Zero width space", val: "abc\u200Bdef" },
  { label: "Emoji", val: "Hello 😀" },
  { label: "Fullwidth bypass", val: "\uFF1Cscript\uFF1Ealert(1)\uFF1C/script\uFF1E" },
  { label: "5000 char overflow", val: "A".repeat(5000) },
  { label: "Whitespace only", val: "   ", nameOnly: true },
  { label: "Digits only in name", val: "123456", nameOnly: true }
];

let passed = 0;
async function test(name, fn) {
  console.error(`▶ START: ${name}`);
  try {
    await fn();
    passed++;
    console.error(`✅ PASS: ${name}`);
  } catch (err) {
    console.error(`❌ FAIL: ${name} -> ${err.message}`);
    throw err;
  }
}

async function main() {
  resetAuthRateLimiter();
  const ts = Date.now();
  const createdOrgIds = [];
  let token = "";
  let orgId = "";
  let orgPublicKey = "";

  try {
    console.error("[fuzz] registering org...");
    const reg = await invokeApp("POST", "/api/register", {
      body: {
        name: "QA Fuzz Admin",
        organizationName: `QA Fuzz Org ${ts}`,
        email: `qa_fuzz_${ts}@test.local`,
        password: "Strong!Vault#2026",
        confirmPassword: "Strong!Vault#2026"
      }
    });
    console.error("[fuzz] register status:", reg.status);
    assert.equal(reg.status, 201);
    const rj = await reg.json();
    token = rj.token;
    orgId = rj.user.organization_id;
    createdOrgIds.push(orgId);
    orgPublicKey = store.ensureOrganization(orgId).public_key;

    await test("FUZZ-01: All 24 attack/special-char payloads rejected with HTTP 400 { error, field, rule } across name, company, notes, search", async () => {
      for (const probe of FUZZ_PAYLOADS) {
        console.error("[fuzz-01]", probe.label);
        const jobs = [
          invokeApp("POST", "/api/leads", {
            headers: { Authorization: `Bearer ${token}` },
            body: { name: probe.val, phone: "+919876540001" }
          }).then(async (res) => {
            assert.equal(res.status, 400, `Expected 400 for name ${probe.label}`);
            const j = await res.json();
            assert.ok(j.error && j.field && j.rule, `Missing error/field/rule for name ${probe.label}`);
          })
        ];
        if (!probe.nameOnly) {
          jobs.push(
            invokeApp("POST", "/api/leads", {
              headers: { Authorization: `Bearer ${token}` },
              body: { name: "QA Valid Prospect", company: probe.val, phone: "+919876540002" }
            }).then(async (res) => {
              assert.equal(res.status, 400, `Expected 400 for company ${probe.label}`);
              const j = await res.json();
              assert.ok(j.error && j.field && j.rule, `Missing error/field/rule for company ${probe.label}`);
            }),
            invokeApp("POST", "/api/leads", {
              headers: { Authorization: `Bearer ${token}` },
              body: { name: "QA Valid Prospect", notes: probe.val, phone: "+919876540003" }
            }).then(async (res) => {
              assert.equal(res.status, 400, `Expected 400 for notes ${probe.label}`);
              const j = await res.json();
              assert.ok(j.error && j.field && j.rule, `Missing error/field/rule for notes ${probe.label}`);
            }),
            invokeApp("GET", `/api/leads?search=${encodeURIComponent(probe.val)}`, {
              headers: { Authorization: `Bearer ${token}` }
            }).then((res) => {
              assert.equal(res.status, 400, `Expected 400 for search ${probe.label}`);
            })
          );
        }
        await Promise.all(jobs);
      }
    });

    await test("FUZZ-02: Unknown keys (.strict), path param traversal, invalid phone/email, SSRF URLs rejected with 400", async () => {
      const extraKey = await invokeApp("POST", "/api/leads", {
        headers: { Authorization: `Bearer ${token}` },
        body: { name: "QA Valid Prospect", phone: "+919876540004", unexpected_evil_field: "x" }
      });
      assert.equal(extraKey.status, 400);

      const badParam = await invokeApp("GET", "/api/leads/..%2F..%2Fetc%2Fpasswd", {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(badParam.status, 400);

      for (const badPhone of ["+91 98765 43210", "+1 (555) 123-4567", "123", "9876543210ext9", "abc1234567"]) {
        const pr = await invokeApp("POST", "/api/leads", {
          headers: { Authorization: `Bearer ${token}` },
          body: { name: "QA Valid Prospect", phone: badPhone }
        });
        assert.equal(pr.status, 400, `Expected 400 for phone '${badPhone}'`);
      }

      for (const badEmail of ["user+tag@example.com", "bad-email", "a@localhost", "a@.com"]) {
        const er = await invokeApp("POST", "/api/leads", {
          headers: { Authorization: `Bearer ${token}` },
          body: { name: "QA Valid Prospect", email: badEmail }
        });
        assert.equal(er.status, 400, `Expected 400 for email '${badEmail}'`);
      }

      for (const badUrl of [
        "http://example.com/hook",
        "javascript:alert(1)",
        "https://localhost/hook",
        "https://127.0.0.1/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://10.0.0.1/internal",
        "https://user:pass@example.com/hook"
      ]) {
        const ur = await invokeApp("POST", "/api/integrations/config", {
          headers: { Authorization: `Bearer ${token}` },
          body: { appPublicUrl: badUrl }
        });
        assert.equal(ur.status, 400, `Expected 400 for SSRF/invalid URL '${badUrl}'`);
      }
    });

    await test("FUZZ-03: Public lead endpoint, CSV import rows & file metadata strictly enforced", async () => {
      const badPublic = await invokeApp("POST", `/api/public/leads/${orgPublicKey}`, {
        body: { name: "<script>alert(1)</script>", phone: "+919876540005" }
      });
      assert.equal(badPublic.status, 400);
      const bpJson = await badPublic.json();
      assert.ok(bpJson.error && bpJson.field && bpJson.rule);

      const badCsvRow = await invokeApp("POST", "/api/hub/csv/import", {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          filename: "leads.csv",
          mimeType: "text/csv",
          sizeBytes: 120,
          rows: [{ name: "Valid User", company: "Evil=Formula()", email: "good@example.com", phone: "+919876540006" }]
        }
      });
      assert.equal(badCsvRow.status, 400);
      const bcJson = await badCsvRow.json();
      assert.ok(bcJson.error && bcJson.field && bcJson.rule);

      const badCsvExt = await invokeApp("POST", "/api/hub/csv/import", {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          filename: "payload.exe",
          mimeType: "application/octet-stream",
          sizeBytes: 120,
          rows: [{ name: "Valid User", phone: "+919876540007" }]
        }
      });
      assert.equal(badCsvExt.status, 400);
    });

    await test("FUZZ-04: Positive allow-list cases pass (Indic Unicode name, underscore, period/comma notes, valid HTTPS URL)", async () => {
      const indicLead = await invokeApp("POST", "/api/leads", {
        headers: { Authorization: `Bearer ${token}` },
        body: {
          name: "आदित्य वर्मा",
          company: "QA_TEST Bharat Ventures",
          email: `indic_${ts}@test.local`,
          phone: "+919876540099",
          notes: "Spoke with prospect, send pricing 5000."
        }
      });
      assert.equal(indicLead.status, 201);
      const ij = await indicLead.json();
      assert.equal(ij.data.name, "आदित्य वर्मा");

      const urlOk = await invokeApp("POST", "/api/integrations/config", {
        headers: { Authorization: `Bearer ${token}` },
        body: { appPublicUrl: "https://webhooks.example.com/leadflow" }
      });
      assert.equal(urlOk.status, 200);

      await invokeApp("DELETE", `/api/leads/${ij.data.id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
    });
  } finally {
    console.error("[fuzz] cleanup started");
    if (neonEnabled && createdOrgIds.length) {
      await runSystemTransaction(async (client) => {
        for (const id of createdOrgIds) {
          await client.query("DELETE FROM lead_activities WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM lead_notes WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM followups WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM leads WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM teams WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM users WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM integrations WHERE organization_id = $1", [id]);
          await client.query("DELETE FROM organizations WHERE id = $1", [id]);
        }
      });
    }
    await Promise.race([closePool(), new Promise(r => setTimeout(r, 3000))]);
    console.error("[fuzz] cleanup complete");
  }

  console.log(`\n🎉 Fuzz & Input Policy Suite completed: ${passed} passed, 0 failed.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
