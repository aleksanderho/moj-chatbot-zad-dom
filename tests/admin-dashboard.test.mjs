import assert from "node:assert/strict";
import test from "node:test";
import { mockAuth, testUser, googleUser } from "./auth-fixtures.mjs";
import { createUsageService } from "./fixtures/api-usage.mjs";
import { loadAdminDashboard, summarizeDashboard } from "../lib/admin-dashboard.ts";
import { estimateCost } from "../lib/model-prices.ts";

const days = (length = 7) => Array.from({ length }, (_, index) => ({
  date: new Date(Date.UTC(2026, 2, 32 - length + index)).toISOString().slice(0, 10), users: 0, conversations: 0, usage: [],
}));
const call = (model, input_tokens, output_tokens, unknown_usage = 0, metered_calls = unknown_usage || !(input_tokens + output_tokens) ? 0 : 1) =>
  ({ model, input_tokens, output_tokens, unknown_usage, metered_calls });

test("Przegląd odmawia przed RPC bez administratora, także przy sfałszowanych metadanych", async t => {
  const usage = createUsageService();
  let calls = 0;
  t.mock.method(globalThis, "fetch", mockAuth(async (input, init) => {
    calls++;
    assert.equal(new URL(input.url ?? input).pathname, "/rest/v1/rpc/admin_dashboard");
    assert.equal(new Headers(init.headers).get("apikey"), process.env.SUPABASE_SECRET_KEY);
    const params = JSON.parse(init.body);
    assert.deepEqual(params, calls === 1 ? {} : { p_days: 30 });
    return Response.json(calls === 2 ? days(30) : days());
  }, usage));
  for (const actor of [null, { ...googleUser, user_metadata: { email: testUser.email } }, { ...testUser, is_anonymous: true }]) {
    for (const period of [7, 30]) {
      assert.deepEqual(await loadAdminDashboard(actor, period), { status: "denied" });
    }
  }
  assert.equal(calls, 0);
  assert.equal(usage.events.length, 6);
  assert.equal((await loadAdminDashboard(testUser)).status, "ok");
  assert.equal((await loadAdminDashboard(testUser, 30)).data.days.length, 30);
  assert.deepEqual(await loadAdminDashboard(testUser, 30), { status: "error" });
  assert.equal(calls, 3);
});

test("Koszt wielu modeli, siedem dni z zerami i sumy niezależne od zaokrągleń", () => {
  const rows = days();
  rows[0].users = 2;
  rows[1].conversations = 4;
  rows[1].usage.push(call("google/gemini-3.8-flash", 1000000, 1000000), call("openai/text-embedding-3-small", 1000000, 0));
  rows[6].users = 1;
  rows[6].conversations = 3;
  rows[6].usage.push(call("google/gemini-3.1-flash-image-preview", 1000000, 1000000), call(null, 0, 0));
  const report = summarizeDashboard(rows, 7);
  assert.equal(report.days.length, 7);
  assert.deepEqual(report.days[4], { date: "2026-03-29", users: 0, conversations: 0, tokens: 0, inputTokens: 0, outputTokens: 0, cost: 0, unknown: 0, unpriced: 0 });
  assert.deepEqual(report.total, { users: 3, conversations: 7, tokens: 5000000, inputTokens: 3000000, outputTokens: 2000000, cost: 65.02, unknown: 0, unpriced: 0 });
  assert.ok(estimateCost("openai/text-embedding-3-small", 1, 0) > 0);
});

test("Brak wyceny lub niepełne dane nie stają się zerowym ani częściowym kosztem tygodnia", () => {
  assert.equal(summarizeDashboard(days(), 7).total.cost, null);
  for (const incomplete of [call(null, 1, 2), call("bez-ceny", 1, 2), call("google/gemini-3.8-flash", 3, 0, 1)]) {
    const rows = days();
    rows[0].usage.push(call("google/gemini-3.8-flash", 1000000, 0));
    rows[1].usage.push(incomplete);
    const { total, days: daily } = summarizeDashboard(rows, 7);
    assert.equal(total.tokens, 1000003);
    assert.equal(total.cost, null);
    assert.equal(total.unpriced, 1);
    assert.equal(daily[0].cost, 0.75);
    assert.equal(daily[1].cost, null);
    assert.equal(daily[2].cost, 0);
  }
});

test("30 dni liczy wywołania, a nie grupy modeli, bez powielania braków i pustych rezerwacji", () => {
  const rows = days(30);
  rows[0].usage = [call("brak-stawki", 123, 4, 2, 8), call(null, 0, 0)];
  rows[6].usage = [call(null, 0, 0, 1)];
  rows[29].usage = [call("google/gemini-3.8-flash", 100, 5, 1, 3)];
  const { days: daily, total } = summarizeDashboard(rows, 30);
  assert.equal(daily[0].unpriced, 10);
  assert.equal(daily[6].unpriced, 1);
  assert.equal(daily[29].unpriced, 1);
  assert.equal(total.unpriced, 12);
  assert.equal(total.unknown, 4);
  assert.equal(total.inputTokens, 223);
  assert.equal(total.outputTokens, 9);
  assert.equal(total.tokens, 232);
  assert.equal(total.cost, null);
  assert.throws(() => summarizeDashboard(rows, 7));
});

test("Starsza baza dla 7 dni nie podaje zgadywanej liczby wywołań bez cennika", () => {
  const rows = days();
  rows[0].usage = [{ model: "bez-ceny", input_tokens: 123, output_tokens: 0, unknown_usage: 0 }];
  const { total } = summarizeDashboard(rows, 7);
  assert.equal(total.unpriced, null);
  assert.equal(total.cost, null);
});
