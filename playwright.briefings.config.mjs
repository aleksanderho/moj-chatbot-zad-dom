import { defineConfig } from "@playwright/test";
import base from "./playwright.config.mjs";

export default defineConfig({
  ...base,
  testMatch: "briefings.spec.mjs",
  webServer: {
    ...base.webServer,
    command: "node --import ./tests/fixtures/briefing-browser-services.mjs node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3217",
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1",
    env: { ...base.webServer.env, CRON_SECRET: "browser-cron-test", WEBHOOK_SECRET: "browser-webhook-test", OPENROUTER_BRIEFING_MODEL: "test/briefing" },
  },
});
