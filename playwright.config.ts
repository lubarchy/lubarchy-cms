import { defineConfig, devices } from "@playwright/test";

const externalServer = process.env.E2E_EXTERNAL_SERVER === "1";

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: externalServer
    ? undefined
    : [
        {
          command: "node apps/api/dist/main.js",
          url: "http://localhost:4000/api/v1/health",
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
        {
          command: "./apps/cms/node_modules/.bin/next dev apps/cms -p 3000",
          url: "http://localhost:3000/api/health",
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      ],
});
