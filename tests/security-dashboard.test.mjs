import test from "node:test";
import assert from "node:assert/strict";
import { mockAuth, testUser, otherUser } from "./auth-fixtures.mjs";
import { createUsageService } from "./fixtures/api-usage.mjs";
import { loadSecurityDashboard } from "../lib/security-dashboard.ts";

test("Dane panelu: brak sesji i konto spoza ADMIN_EMAILS nie wykonują odczytu", async () => {
  const previous = globalThis.fetch, usage = createUsageService();
  globalThis.fetch = mockAuth(() => { throw new Error("Nie wolno wywołać zewnętrznej usługi"); }, usage);
  try {
    for (const user of [null, { ...otherUser, email: "obcy@example.test", user_metadata: { email: testUser.email, role: "admin" } }]) {
      assert.deepEqual(await loadSecurityDashboard(user), { status: "denied" });
      assert.equal(usage.reads, 0);
    }
    assert.ok(usage.events.every(event => event.kind === "brak dostępu"));
    assert.equal((await loadSecurityDashboard(testUser)).status, "ok");
    assert.equal(usage.reads, 1);
  } finally { globalThis.fetch = previous; }
});

test("Panel: próg 80% korzysta z DAILY_TOKEN_LIMIT; błąd bazy nie ujawnia danych", async () => {
  const previous = globalThis.fetch, oldDaily = process.env.DAILY_TOKEN_LIMIT, usage = createUsageService();
  globalThis.fetch = mockAuth(() => { throw new Error("Nieoczekiwane żądanie"); }, usage);
  usage.rows.push({ id: "1", user_id: testUser.id, user_email: testUser.email, input_tokens: 7000, output_tokens: 1000, created_at: Date.now() });
  try {
    process.env.DAILY_TOKEN_LIMIT = "10000";
    const result = await loadSecurityDashboard(testUser);
    assert.equal(result.status, "ok");
    assert.equal(result.data.token_alerts[0].total_tokens, 8000);
    assert.equal(result.data.daily_token_limit, 10000);
    process.env.DAILY_TOKEN_LIMIT = "20000";
    assert.equal((await loadSecurityDashboard(testUser)).data.token_alerts.length, 0);
    usage.fail = true;
    assert.deepEqual(await loadSecurityDashboard(testUser), { status: "error" });
  } finally {
    globalThis.fetch = previous;
    if (oldDaily === undefined) delete process.env.DAILY_TOKEN_LIMIT; else process.env.DAILY_TOKEN_LIMIT = oldDaily;
  }
});
