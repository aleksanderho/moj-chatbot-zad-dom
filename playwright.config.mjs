import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3217", channel: "msedge", headless: true },
  webServer: {
    command: "node --import ./tests/fixtures/history-services.mjs node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3217",
    url: "http://127.0.0.1:3217",
    reuseExistingServer: process.env.PLAYWRIGHT_REUSE_SERVER === "1",
    env: {
      SUPABASE_URL: "https://database.example.test",
      SUPABASE_SECRET_KEY: "test-secret",
      OPENROUTER_API_KEY: "test-key",
      OPENROUTER_MODEL: "test/model",
      OPENROUTER_EMBEDDING_MODEL: "openai/text-embedding-3-small",
      NEXT_PUBLIC_SUPABASE_URL: "https://auth-test.example.test",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
      NEXT_TELEMETRY_DISABLED: "1",
      RATE_LIMIT_PER_HOUR: "50",
      DAILY_TOKEN_LIMIT: "10000",
    },
  },
});

