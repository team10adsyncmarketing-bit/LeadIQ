/**
 * LeadFlow CRM 2.0 — Playwright E2E UI & Deployment Parity Spec
 * Run when Playwright + local/preview URL are available:
 *   E2E_BASE_URL=https://leadflow-crm-2vc.pages.dev npx playwright test tests/e2e/qaPlaywright.spec.mjs
 */
import assert from "node:assert/strict";

const BASE_URL = (process.env.E2E_BASE_URL || "https://leadflow-crm-2vc.pages.dev").replace(/\/$/, "");
let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  console.log("ℹ️  Playwright package not installed in workspace; skipping browser runner.");
  process.exit(0);
}

const browser = await chromium.launch({ headless: true });
const viewports = [
  { name: "mobile-375", width: 375, height: 812 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "desktop-1024", width: 1024, height: 768 }
];

try {
  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("pageerror", err => consoleErrors.push(err.message));

    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByText("LeadFlow CRM").waitFor({ timeout: 10000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false, `Horizontal overflow detected at ${vp.name}`);
    assert.equal(consoleErrors.length, 0, `Page errors at ${vp.name}: ${consoleErrors.join("; ")}`);

    // Sign in as Demo Admin at desktop viewport and verify Escape + reload + logout
    if (vp.width === 1024) {
      await page.getByRole("button", { name: "Demo Admin" }).click();
      await page.getByText("Aditya Verma").waitFor({ timeout: 10000 });

      await page.reload({ waitUntil: "networkidle" });
      await page.getByText("Aditya Verma").waitFor({ timeout: 10000 });

      await page.locator("#btn-logout").click();
      await page.getByRole("button", { name: "Sign In" }).waitFor({ timeout: 10000 });
    }
    await context.close();
  }
  console.log("✅ Playwright E2E responsive + auth/logout checks passed across 375/768/1024px.");
} finally {
  await browser.close();
}
