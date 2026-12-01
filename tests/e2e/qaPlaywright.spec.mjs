import { test, expect } from "@playwright/test";

const BASE_URL = (process.env.E2E_BASE_URL || "https://leadflow-crm-2vc.pages.dev").replace(/\/$/, "");

test.describe("LeadFlow CRM 2.0 E2E QA & Deployment Parity", () => {
  for (const vp of [
    { name: "mobile-375", width: 375, height: 812 },
    { name: "tablet-768", width: 768, height: 1024 },
    { name: "desktop-1024", width: 1024, height: 768 }
  ]) {
    test(`responsive layout and zero page errors at ${vp.name}`, async ({ page }) => {
      const pageErrors = [];
      page.on("pageerror", err => pageErrors.push(err.message));
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(BASE_URL, { waitUntil: "networkidle" });

      await expect(page.getByText("LeadFlow CRM")).toBeVisible();
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      );
      expect(hasOverflow).toBe(false);
      expect(pageErrors).toEqual([]);
    });
  }

  test("password checklist, show/hide toggle, demo login, QA_TEST_ CRUD, Escape, reload persistence & logout", async ({ page }) => {
    const pageErrors = [];
    page.on("pageerror", err => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(BASE_URL, { waitUntil: "networkidle" });

    // 1. Verify Register tab password checklist & show/hide toggle
    await page.getByRole("button", { name: "Create Workspace" }).click();
    await expect(page.getByText("8 to 64 characters")).toBeVisible();
    await expect(page.getByText("Confirm Password")).toBeVisible();
    const pwdInput = page.locator('input[placeholder="••••••••"]');
    await expect(pwdInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(pwdInput).toHaveAttribute("type", "text");

    // Back to Sign In and use Demo Admin
    await page.getByRole("button", { name: "Sign In", exact: true }).first().click();
    await page.getByRole("button", { name: "Demo Admin" }).click();
    await expect(page.getByText("Aditya Verma (Admin)")).toBeVisible({ timeout: 15_000 });

    // 2. Test Escape closes Add Lead modal cleanly
    await page.locator("#btn-add-lead-primary").click();
    await expect(page.locator("#add-lead-name")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#add-lead-name")).toBeHidden();

    // 3. Create QA TEST lead via UI modal
    const suffix = Date.now().toString().slice(-6);
    const qaName = `QA TEST Playwright`;
    const qaEmail = `qa_pw_${suffix}@example.test`;
    const qaPhone = `+919876${suffix}`;

    await page.locator("#btn-add-lead-primary").click();
    await page.locator("#add-lead-name").fill(qaName);
    await page.locator("#add-lead-company").fill("QA_TEST_PlaywrightCo");
    await page.locator("#add-lead-email").fill(qaEmail);
    await page.locator("#add-lead-phone").fill(qaPhone);
    await page.locator("#btn-submit-new-lead").click();
    await expect(page.locator("#add-lead-name")).toBeHidden({ timeout: 10_000 });

    // 4. Reload browser and confirm persistence in Leads table, then clean up via UI Delete button
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByText("Aditya Verma (Admin)")).toBeVisible({ timeout: 15_000 });

    // Navigate to Leads tab and search for the QA_TEST_ lead
    await page.getByText("All Leads & Pipeline").click();
    await page.locator("#global-lead-search").fill(qaEmail);
    const leadRow = page.getByText("QA TEST Playwright").first();
    await expect(leadRow).toBeVisible({ timeout: 10_000 });

    // Open Lead Detail Drawer and soft-delete with confirmation dialog
    await leadRow.click();
    const deleteBtn = page.getByRole("button", { name: "Delete" });
    await expect(deleteBtn).toBeVisible({ timeout: 10_000 });
    page.once("dialog", dialog => dialog.accept());
    await deleteBtn.click();
    await expect(deleteBtn).toBeHidden({ timeout: 10_000 });

    // 5. Logout & verify Back does not restore protected dashboard
    await page.evaluate(() => window.history.pushState({}, "", "/dashboard"));
    await page.locator("#btn-logout").click();
    await expect(page.getByRole("button", { name: "Demo Admin" })).toBeVisible({ timeout: 10_000 });
    await page.goBack();
    await expect(page.getByRole("button", { name: "Demo Admin" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Aditya Verma (Admin)")).toBeHidden();
    expect(pageErrors).toEqual([]);
  });
});
