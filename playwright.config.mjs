import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.spec\.mjs/,
  timeout: 45_000,
  expect: {
    timeout: 15_000
  },
  fullyParallel: false,
  use: {
    baseURL: (process.env.E2E_BASE_URL || "https://leadflow-crm-2vc.pages.dev").replace(/\/$/, ""),
    headless: true,
    screenshot: "only-on-failure"
  }
});
