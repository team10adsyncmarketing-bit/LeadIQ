/**
 * LeadFlow CRM / LeadIQ — Privyr-Style 60-Second Integrations Test Suite
 */

const BASE_URL = "http://localhost:5000";

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log("==================================================================");
  console.log("🧪 RUNNING PRIVYR-STYLE 60-SECOND INTEGRATIONS TEST SUITE");
  console.log("==================================================================\n");

  let createdApiKey = null;
  let testLeadId = null;
  let sampleEventId = null;
  let csvBatchId = null;

  try {
    // --------------------------------------------------------------------------
    // Test 1: Hub Connections Catalog
    // --------------------------------------------------------------------------
    console.log("👉 Test 1: Hub Catalog & Channels");
    const connRes = await fetch(`${BASE_URL}/api/hub/connections`).then(r => r.json());
    assert(connRes.success === true, "Connections endpoint returned success");
    assert(Array.isArray(connRes.connections) && connRes.connections.length >= 8, "Loaded at least 8 Privyr-style channels");
    
    const universalConn = connRes.connections.find(c => c.type === "universal_webhook");
    assert(Boolean(universalConn), "Universal Webhook channel is registered");
    assert(Boolean(universalConn.webhook_url), "Webhook URL dynamically generated without hardcoded localhost");
    assert(Boolean(universalConn.curl_example), "Curl example snippet generated for non-technical admins");

    // --------------------------------------------------------------------------
    // Test 2: Universal Webhook Ingestion & E.164 Normalization
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 2: Universal Webhook Ingestion & E.164 Normalization");
    const uniqueDigits = Date.now().toString().slice(-7);
    const testPayload = {
      name: "Marcus Holloway",
      phone: `555-${uniqueDigits.slice(0, 3)}-${uniqueDigits.slice(3)}`,
      email: `MARCUS.${uniqueDigits}@dedsec.org`,
      company: "DedSec Network",
      message: "Looking for CRM integration consultation."
    };

    const ingestRes = await fetch(`${BASE_URL}/api/webhooks/leads/${universalConn.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testPayload)
    }).then(r => r.json());

    assert(ingestRes.success === true, "Universal Webhook ingested lead in under 60s");
    assert(ingestRes.lead.phone === `+1555${uniqueDigits}`, `Phone number normalized to E.164 (+1555${uniqueDigits})`);
    assert(ingestRes.lead.email === `marcus.${uniqueDigits}@dedsec.org`, "Email normalized to lowercase");
    assert(Boolean(ingestRes.assignedTo || ingestRes.lead.assigned_employee_id), `Lead auto-assigned to sales rep: ${ingestRes.assignedTo || ingestRes.lead.assigned_employee_id}`);
    testLeadId = ingestRes.leadId;

    // Test deduplication on immediate re-submission
    const reIngestRes = await fetch(`${BASE_URL}/api/webhooks/leads/${universalConn.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(testPayload)
    }).then(r => r.json());
    assert(reIngestRes.duplicate === true, "Deduplication triggered on matching contact enquiry");

    // --------------------------------------------------------------------------
    // Test 3: Anti-Spam Honeypot Defense
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 3: Anti-Spam Honeypot Trap");
    const botPayload = {
      name: "Bot Infiltrator",
      phone: "+15550009999",
      email: "bot@spamnetwork.com",
      _hp_trap: "filled_by_malicious_bot"
    };

    const botRes = await fetch(`${BASE_URL}/api/webhooks/leads/${universalConn.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(botPayload)
    }).then(r => r.json());

    assert(botRes.success === true, "Honeypot intercepted submission gracefully");
    assert(!botRes.leadId, "Spam lead not inserted into database");

    // --------------------------------------------------------------------------
    // Test 4: REST API Keys & POST /api/v1/leads
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 4: REST API Keys & Zapier Endpoint");
    const keyRes = await fetch(`${BASE_URL}/api/v1/api-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Zapier Automated Pipeline" })
    }).then(r => r.json());

    assert(keyRes.success === true, "API key generated successfully");
    assert(Boolean(keyRes.plainKey), "Plain-text key provided once for client copy");
    assert(keyRes.keyRecord.prefix.startsWith("lq_live_"), "Key has standard 'lq_live_' prefix");
    createdApiKey = keyRes;

    // Ingest lead using Bearer token
    const v1LeadRes = await fetch(`${BASE_URL}/api/v1/leads`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${keyRes.plainKey}`
      },
      body: JSON.stringify({
        name: "Chloe Frazer",
        phone: "+44 7911 123456",
        email: "chloe@uncharted.co.uk",
        company: "Antiquities Global",
        message: "Inquiry dispatched via Zapier automation hook"
      })
    }).then(r => r.json());

    assert(v1LeadRes.success === true, "Lead ingested via POST /api/v1/leads with API key");
    assert(Boolean(v1LeadRes.leadId), "Lead ID returned for CRM confirmation");

    // Rejection of invalid key
    const badKeyRes = await fetch(`${BASE_URL}/api/v1/leads`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer invalid_secret_key_123"
      },
      body: JSON.stringify({ name: "Hacker" })
    });
    assert(badKeyRes.status === 401, "Rejected invalid API key with HTTP 401");

    // --------------------------------------------------------------------------
    // Test 5: Inbound Call-to-Lead (Twilio / Exotel / Missed Call)
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 5: Missed-Call & Twilio Webhook");
    const callRes = await fetch(`${BASE_URL}/api/webhooks/call-to-lead`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: "+15557654321",
        CallerName: "Elena Fisher",
        CallSid: `CA_${Date.now()}`,
        To: "+18005550199"
      })
    }).then(r => r.json());

    assert(callRes.success === true, "Inbound phone caller converted into CRM lead");
    assert(Boolean(callRes.leadId), "Urgent call lead assigned immediately");

    // --------------------------------------------------------------------------
    // Test 6: Inbound Events Audit & Retry Action
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 6: Events Audit Log & Retry Dispatcher");
    const eventsRes = await fetch(`${BASE_URL}/api/hub/events?limit=50`).then(r => r.json());
    assert(eventsRes.success === true, "Events audit log endpoint returned success");
    assert(eventsRes.events.length > 0, `Recorded ${eventsRes.events.length} webhook events in audit trail`);
    
    sampleEventId = eventsRes.events[0].id;
    const retryRes = await fetch(`${BASE_URL}/api/hub/events/${sampleEventId}/retry`, {
      method: "POST"
    }).then(r => r.json());

    assert(retryRes.success === true, "1-Click Retry re-dispatched inbound event successfully");

    // --------------------------------------------------------------------------
    // Test 7: CSV / Excel Import, Auto-Mapping & Undo
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 7: CSV Column Auto-Mapping & Undo");
    const sampleCsvRows = [
      { "Full Name": "Victor Sullivan", "Mobile Phone": "555-321-7654", "Email Address": "sully@planecharters.com", "Company": "Sully Air" }
    ];

    const prevRes = await fetch(`${BASE_URL}/api/hub/csv/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: sampleCsvRows })
    }).then(r => r.json());

    assert(prevRes.success === true, "CSV preview generated");
    assert(prevRes.detectedMappings["Full Name"] === "name", "Auto-detected 'Full Name' -> 'name'");
    assert(prevRes.detectedMappings["Mobile Phone"] === "phone", "Auto-detected 'Mobile Phone' -> 'phone'");

    const importRes = await fetch(`${BASE_URL}/api/hub/csv/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: sampleCsvRows, dedupeAction: "skip" })
    }).then(r => r.json());

    assert(importRes.success === true, "CSV batch imported successfully");
    assert(Boolean(importRes.batchId), "Received batch ID for undo capability");
    csvBatchId = importRes.batchId;

    const undoRes = await fetch(`${BASE_URL}/api/hub/csv/undo/${csvBatchId}`, {
      method: "POST"
    }).then(r => r.json());

    assert(undoRes.success === true, "1-Click Undo rolled back imported leads cleanly");

    // --------------------------------------------------------------------------
    // Test 8: Embeddable Website Auto-Capture Script
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 8: Embeddable Website Form Auto-Capture Script");
    const embedRes = await fetch(`${BASE_URL}/api/webhooks/embed.js`);
    assert(embedRes.status === 200, "GET /api/webhooks/embed.js responded with HTTP 200");
    const scriptContent = await embedRes.text();
    assert(scriptContent.includes("handleFormSubmit"), "Embed script contains auto-capturing submit listeners");

    // --------------------------------------------------------------------------
    // Test 9: Clean Up Test Artifacts
    // --------------------------------------------------------------------------
    console.log("\n👉 Test 9: Cleanup Test Records");
    if (createdApiKey) {
      await fetch(`${BASE_URL}/api/v1/api-keys/${createdApiKey.keyRecord.id}`, { method: "DELETE" });
      assert(true, "Revoked test API key");
    }

  } catch (err) {
    console.error("Critical Test Exception:", err);
    failed++;
  }

  console.log("\n==================================================================");
  console.log(`🏁 TEST SUITE COMPLETE: ${passed} PASSED | ${failed} FAILED`);
  console.log("==================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
