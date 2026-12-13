import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests drive the real frontend against a real recalldb-be API and worker (no mocks).
 * Start the backend first (docker compose up in recalldb-be), then: bun run e2e
 *
 * E2E_API_URL      API base URL (default http://localhost:8000)
 * E2E_SCREENSHOTS  folder to write documentation screenshots to (optional)
 * PW_CHANNEL       optional installed browser channel, e.g. "msedge" or "chrome"
 */
const API_URL = process.env.E2E_API_URL ?? "http://localhost:8000";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    viewport: { width: 1400, height: 900 },
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1400, height: 900 }, channel: process.env.PW_CHANNEL || undefined },
    },
  ],
  webServer: {
    command: "bun run dev",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    env: { VITE_API_URL: API_URL },
    timeout: 60_000,
  },
});
