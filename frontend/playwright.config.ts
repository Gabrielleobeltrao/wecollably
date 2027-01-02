import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4173",
    env: { VITE_API_URL: "http://127.0.0.1:8181" },
    url: "http://127.0.0.1:4173/tests/fixtures/draft-composer.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
})
