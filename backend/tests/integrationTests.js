/**
 * LeadFlow CRM - Omnichannel Integration & Auto-Assignment Test Suite
 * Executes end-to-end unit and integration tests across all 8 provider adapters.
 */

const BASE_URL = "http://localhost:5000";

async function runTests() {
  console.log("==================================================================");
  console.log("🧪 RUNNING LEADFLOW CRM OMNICHANNEL INTEGRATION TEST SUITE");
  console.log("==================================================================\n");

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

  // --- Test 1: Provider Directory ---
  console.log("👉 Test 1: Provider Directory & Real Connection Status");
  try {
    const res = await fetch(`${BASE_URL}/api/integrations/providers`);
    const json = await res.json();
    assert(json.success === true, "Providers endpoint returns success");
    assert(json.data.length === 8, "All 8 omnichannel providers registered");
    
    const metaProvider = json.data.find(p => p.id === "meta");
    assert(metaProvider && metaProvider.status === "Setup Required", "Meta status reflects Setup Required (needs App Secret/Token)");

    const websiteProvider = json.data.find(p => p.id === "website");
    assert(websiteProvider && websiteProvider.status === "Connected", "Website provider is Connected");

    const googleProvider = json.data.find(p => p.id === "googleAds");
    assert(googleProvider && googleProvider.status === "Connected", "Google Ads provider is Connected with active key");
  } catch (err) {
    assert(false, `Provider directory test threw: ${err.message}`);
  }

  // --- Test 2: Website Lead Ingestion ---
  console.log("\n👉 Test 2: Website Lead Ingestion & Honeypot Spam Protection");
  try {
    // Valid website lead
    const validRes = await fetch(`${BASE_URL}/api/integrations/website-lead`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Elena Rostova",
        email: "elena.rostova@auroraglobal.com",
        phone: "+1 (555) 789-4321",
        company: "Aurora Global Robotics",
        jobTitle: "Head of Procurement",
        message: "Requesting pricing for 50 sales seats.",
        campaign: "Q4_Enterprise_Direct_Search",
        isTest: true
      })
    });
    const validJson = await validRes.json();
    assert(validJson.success === true, "Website lead ingested successfully");
    assert(validJson.lead.full_name === "Elena Rostova", "Lead name normalized properly");
    assert(validJson.lead.source_platform === "website", "Source platform mapped to website");
    assert(validJson.lead.status === "Assigned", "Lead auto-assigned by engine");

    // Honeypot spam test
    const spamRes = await fetch(`${BASE_URL}/api/integrations/website-lead`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Spam Bot 3000",
        email: "bot@spamnetwork.com",
        phone: "+1 000 000 0000",
        honeypot: "http://buy-crypto-now.com"
      })
    });
    const spamJson = await spamRes.json();
    assert(spamJson.success === false, "Honeypot caught automated spam submission");
  } catch (err) {
    assert(false, `Website lead test threw: ${err.message}`);
  }

  // --- Test 3: Meta Lead Ads (Handshake & Ingestion) ---
  console.log("\n👉 Test 3: Meta Lead Ads (Handshake Verification & Leadgen Parser)");
  try {
    // 3a. Handshake Verification
    const handshakeUrl = `${BASE_URL}/api/integrations/meta/webhook?hub.mode=subscribe&hub.verify_token=leadflow_meta_verify_secret_2026&hub.challenge=test_challenge_code_9981`;
    const handshakeRes = await fetch(handshakeUrl);
    const challengeText = await handshakeRes.text();
    assert(challengeText === "test_challenge_code_9981", "Meta webhook handshake verified hub.challenge returned");

    // Invalid handshake token
    const badHandshake = await fetch(`${BASE_URL}/api/integrations/meta/webhook?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=foo`);
    assert(badHandshake.status === 403, "Rejected invalid verify token with HTTP 403");

    // 3b. Simulated Leadgen Webhook Delivery
    const metaLeadId = `leadgen_test_${Date.now()}`;
    const metaWebhookRes = await fetch(`${BASE_URL}/api/integrations/meta/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        object: "page",
        entry: [{
          id: "page_123456",
          time: Date.now(),
          changes: [{
            field: "leadgen",
            value: {
              leadgen_id: metaLeadId,
              form_id: "fb_form_enterprise_demo",
              page_id: "page_123456",
              platform: "facebook",
              name: "Julian Sterling",
              email: "julian@sterlingadvisory.co.uk",
              phone: "+44 20 7946 0888",
              company: "Sterling Advisory London",
              is_test: true
            }
          }]
        }]
      })
    });
    assert(metaWebhookRes.status === 200, "Meta webhook responds with HTTP 200 EVENT_RECEIVED within window");

    // Give server 100ms to persist
    await new Promise(r => setTimeout(r, 100));
    const leadsRes = await fetch(`${BASE_URL}/api/leads?search=Sterling`);
    const leadsJson = await leadsRes.json();
    const sterlingLead = leadsJson.data?.find(l => l.external_lead_id === metaLeadId);
    assert(sterlingLead !== undefined, "Meta lead successfully parsed and saved into CRM");
    assert(sterlingLead?.source === "Facebook Ads", "Source marked as Facebook Ads");
  } catch (err) {
    assert(false, `Meta webhook test threw: ${err.message}`);
  }

  // --- Test 4: Google Ads Lead Form Webhook ---
  console.log("\n👉 Test 4: Google Ads Lead Form Webhook (Key Validation & user_column_data)");
  try {
    const googleLeadId = `gads_lead_${Date.now()}`;
    const gadsRes = await fetch(`${BASE_URL}/api/integrations/google-ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        google_key: "leadflow_google_ads_key_2026",
        lead_id: googleLeadId,
        campaign_id: 9948271,
        form_id: 1102,
        is_test: true,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: "Dr. Alistair MacIntyre" },
          { column_id: "EMAIL", string_value: "alistair@caledoniapharma.com" },
          { column_id: "PHONE_NUMBER", string_value: "+44 141 496 0999" },
          { column_id: "COMPANY_NAME", string_value: "Caledonia BioPharma" },
          { column_id: "JOB_TITLE", string_value: "VP Clinical Operations" }
        ]
      })
    });
    const gadsJson = await gadsRes.json();
    assert(gadsJson.success === true, "Google Ads lead form parsed successfully");
    assert(gadsJson.lead_id === googleLeadId, "Google lead ID acknowledged in response");

    // Invalid Google key
    const badKeyRes = await fetch(`${BASE_URL}/api/integrations/google-ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        google_key: "invalid_secret_key",
        lead_id: "foo"
      })
    });
    assert(badKeyRes.status === 401, "Google Ads rejected invalid webhook key with HTTP 401");
  } catch (err) {
    assert(false, `Google Ads webhook test threw: ${err.message}`);
  }

  // --- Test 5: Idempotency & Duplicate Detection ---
  console.log("\n👉 Test 5: Idempotency & Duplicate Event Protection");
  try {
    const dupExternalId = `dup_test_${Date.now()}`;
    // 1st delivery
    const firstDelivery = await fetch(`${BASE_URL}/api/integrations/google-ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        google_key: "leadflow_google_ads_key_2026",
        lead_id: dupExternalId,
        campaign_id: 101,
        is_test: true,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: "Victoria Beaumont" },
          { column_id: "EMAIL", string_value: "victoria@beaumont-luxury.fr" },
          { column_id: "PHONE_NUMBER", string_value: "+33 1 42 68 55 99" }
        ]
      })
    });
    const firstJson = await firstDelivery.json();
    assert(firstJson.success === true && !firstJson.duplicate, "First delivery created lead successfully");

    // 2nd delivery (Duplicate webhook retry)
    const secondDelivery = await fetch(`${BASE_URL}/api/integrations/google-ads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        google_key: "leadflow_google_ads_key_2026",
        lead_id: dupExternalId,
        campaign_id: 101,
        is_test: true,
        user_column_data: [
          { column_id: "FULL_NAME", string_value: "Victoria Beaumont" },
          { column_id: "EMAIL", string_value: "victoria@beaumont-luxury.fr" },
          { column_id: "PHONE_NUMBER", string_value: "+33 1 42 68 55 99" }
        ]
      })
    });
    const secondJson = await secondDelivery.json();
    assert(secondJson.success === true && secondJson.duplicate === true, "Second delivery flagged as duplicate without creating second record");
  } catch (err) {
    assert(false, `Idempotency test threw: ${err.message}`);
  }

  // --- Test 6: WhatsApp Business Webhook Handshake & Message Capture ---
  console.log("\n👉 Test 6: WhatsApp Business Platform (Verification & Inbound Enquiry)");
  try {
    // Handshake
    const waHandshake = await fetch(`${BASE_URL}/api/integrations/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=leadflow_whatsapp_verify_2026&hub.challenge=wa_challenge_771`);
    const waText = await waHandshake.text();
    assert(waText === "wa_challenge_771", "WhatsApp webhook handshake verified successfully");

    // Inbound conversation with unique phone and is_test flag
    const randWa = Math.floor(100000 + Math.random() * 900000);
    const waPhone = `390299${randWa}`;
    const waMsgId = `wamid_${Date.now()}_${randWa}`;
    await fetch(`${BASE_URL}/api/integrations/whatsapp/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        object: "whatsapp_business_account",
        is_test: true,
        entry: [{
          id: `wa_acc_${randWa}`,
          changes: [{
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: "wa_phone_99" },
              contacts: [{ profile: { name: `Marco Bellini ${randWa}` }, wa_id: waPhone }],
              messages: [{
                from: waPhone,
                id: waMsgId,
                text: { body: "Can you send me a quote for the CRM enterprise tier?" },
                timestamp: Date.now()
              }]
            }
          }]
        }]
      })
    });

    const leadsRes = await fetch(`${BASE_URL}/api/leads?search=${randWa}`);
    const leadsJson = await leadsRes.json();
    const marcoLead = leadsJson.data?.find(l => l.external_lead_id === waMsgId);
    assert(marcoLead !== undefined, "WhatsApp inbound enquiry captured as unified lead");
    assert(marcoLead?.source === "WhatsApp", "Lead source correctly tagged as WhatsApp");
  } catch (err) {
    assert(false, `WhatsApp test threw: ${err.message}`);
  }

  // --- Test 7: Ingestion Audit Logs ---
  console.log("\n👉 Test 7: Ingestion Event Logs & Audit Trail");
  try {
    const logsRes = await fetch(`${BASE_URL}/api/integrations/logs?limit=10`);
    const logsJson = await logsRes.json();
    assert(logsJson.success === true, "Logs endpoint returned success");
    assert(logsJson.data.length > 0, `Recorded ${logsJson.data.length} recent ingestion events in audit trail`);
    const hasProcessed = logsJson.data.some(l => l.status === "Processed");
    const hasDuplicate = logsJson.data.some(l => l.status === "Duplicate");
    assert(hasProcessed, "Audit trail contains Processed events");
    assert(hasDuplicate, "Audit trail recorded duplicate event detection");
  } catch (err) {
    assert(false, `Ingestion logs test threw: ${err.message}`);
  }

  // --- Test 8: Safe Test Data Cleanup ---
  console.log("\n👉 Test 8: Safe Test Data Cleanup (Purge Test Leads Only)");
  try {
    const clearTestRes = await fetch(`${BASE_URL}/api/integrations/leads/test-only`, {
      method: "DELETE"
    });
    const clearTestJson = await clearTestRes.json();
    assert(clearTestJson.success === true, "Test leads purge executed safely");
    assert(typeof clearTestJson.removedCount === "number", `Removed ${clearTestJson.removedCount} test leads`);

    // Verify database has 0 test leads remaining
    const remainingRes = await fetch(`${BASE_URL}/api/leads`);
    const remainingJson = await remainingRes.json();
    const remainingTests = remainingJson.data?.filter(l => l.isTest);
    assert(remainingTests.length === 0, "Zero test leads remaining in database");
  } catch (err) {
    assert(false, `Safe test clear test threw: ${err.message}`);
  }

  console.log("\n==================================================================");
  console.log(`🏁 TEST SUITE COMPLETE: ${passed} PASSED | ${failed} FAILED`);
  console.log("==================================================================\n");

  if (failed > 0) process.exit(1);
}

runTests();
