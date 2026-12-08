import test from "node:test";
import assert from "node:assert/strict";
import { createSecurityDatabase } from "./fixtures/security-database.mjs";

// Real production SQL in local PostgreSQL. No SDK, model, network or live data.
test("Limit dzienny — SQL bez wywoływania modelu", async t => {
  const db = await createSecurityDatabase();
  const user = "11111111-1111-4111-8111-111111111111";
  const reserve = async () => (await db.query(
    "select public.reserve_api_usage($1, 'test@example.test', '/test', 'no-model', 50, 10000) result", [user],
  )).rows[0].result;
  try {
    await db.exec("set role service_role");
    await t.test("Wczorajsze 10 000 tokenów nie obciąża dzisiejszego limitu", async () => {
      await db.query(`insert into public.api_usage(user_id, endpoint, created_at, input_tokens, output_tokens)
        select $1, '/test', starts_at - interval '1 millisecond', 8000, 2000
        from public.warsaw_day_bounds(now())`, [user]);
      assert.equal((await reserve()).allowed, true);
      const { result } = (await db.query("select public.security_dashboard(10000) result")).rows[0];
      assert.equal(result.ranking[0].total_tokens, 0);
      assert.equal(result.token_alerts.length, 0);
    });
    await t.test("Przy 9999 tokenach można wywołać; przy 10 000 kolejne wywołanie jest odrzucane", async () => {
      await db.query(`update public.api_usage set input_tokens=8000, output_tokens=1999
        where user_id=$1 and created_at >= (select starts_at from public.warsaw_day_bounds(now()))`, [user]);
      const last = await reserve();
      assert.equal(last.allowed, true);
      await db.query("update public.api_usage set output_tokens=1 where id=$1", [last.usage_id]);
      const count = async () => (await db.query("select count(*)::int n from public.api_usage")).rows[0].n;
      const before = await count();
      const blocked = await reserve();
      assert.equal(blocked.allowed, false);
      assert.equal(blocked.kind, "limit dzienny");
      assert.ok(blocked.retry_after_seconds > 0);
      const { resets_at } = (await db.query("select resets_at from public.warsaw_day_bounds(now())")).rows[0];
      assert.equal(Date.parse(blocked.resets_at), resets_at.getTime());
      assert.equal(await count(), before, "Odmowa nie tworzy rezerwacji dla następnego wywołania");
    });
  } finally { await db.close(); }
});
