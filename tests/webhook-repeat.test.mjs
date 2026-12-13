import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { POST } from "../app/api/webhook/route.ts";
import { webhookBriefingId } from "../lib/webhook-id.ts";
import { createBriefingService } from "./fixtures/briefing-service.mjs";

const event = { event_id: "evt-101", type: "nowa_opinia", data: { klient: "Irena Sowa", ocena: 2 } };
const request = (body = event) => new Request("http://localhost/api/webhook", { method: "POST", headers: { authorization: "Bearer test-webhook-secret" }, body: JSON.stringify(body) });

test("powtórzenia webhooka: jedno wywołanie modelu i jeden wpis", async t => {
  t.mock.method(console, "info", () => {});
  const env = { WEBHOOK_SECRET: "test-webhook-secret", SUPABASE_URL: "https://database.example.test", SUPABASE_SECRET_KEY: "test-secret", OPENROUTER_API_KEY: "test-key", OPENROUTER_MODEL: "test/chat", OPENROUTER_BRIEFING_MODEL: "test/briefing" };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  let service;
  const setup = () => { Object.assign(process.env, env); return service = createBriefingService(); };
  t.mock.method(globalThis, "fetch", (...args) => service.fetch(...args));
  try {
    await t.test("drugi evt-101: HTTP 200, ten sam id, łącznie 1 model i 1 wpis", async () => {
      setup();
      const firstResponse = await POST(request());
      assert.equal(firstResponse.status, 200);
      const first = await firstResponse.json();
      assert.equal(first.alreadyExists, false);
      assert.equal(first.modelInvoked, true);
      delete process.env.OPENROUTER_API_KEY;
      delete process.env.OPENROUTER_BRIEFING_MODEL;
      delete process.env.OPENROUTER_MODEL;
      const secondResponse = await POST(request({ ...event, type: "zmieniony", data: { ocena: 5 } }));
      assert.equal(secondResponse.status, 200);
      const second = await secondResponse.json();
      assert.equal(second.alreadyExists, true);
      assert.equal(second.modelInvoked, false);
      assert.match(second.message, /Zdarzenie już obsłużone/);
      assert.deepEqual(second.briefing, first.briefing);
      assert.equal(service.rows.length, 1);
      assert.equal(service.modelCalls.length, 1);
    });
    await t.test("rozpoznaje starszy wpis z dodatnim id; inne event_id tworzy własny wpis", async () => {
      setup();
      service.rows.push({ id: 101, content: "Poprzednia notatka", status: "ok", trigger_type: "webhook", created_at: "2026-12-01T10:00:00Z", sources: event });
      const existing = await (await POST(request())).json();
      assert.equal(existing.briefing.id, 101);
      assert.equal(existing.alreadyExists, true);
      assert.equal(service.modelCalls.length, 0);
      const other = await (await POST(request({ ...event, event_id: "evt-inny-ą&eq.()'\"" }))).json();
      assert.equal(other.alreadyExists, false);
      assert.equal(service.modelCalls.length, 1);
      assert.equal(service.rows.length, 2);
    });
    await t.test("dwa równoczesne żądania: atomowa rezerwacja, HTTP 202 dla powtórzenia, 1 model i 1 wpis", { timeout: 5000 }, async () => {
      setup();
      let releaseReads, releaseModel;
      const reads = new Promise(resolve => { releaseReads = resolve; });
      const model = new Promise(resolve => { releaseModel = resolve; });
      let count = 0;
      // Obie instancje odczytują brak wpisu, zanim którakolwiek wykona INSERT.
      service.state.beforeEventLookup = async () => { if (++count === 2) releaseReads(); await reads; };
      service.state.beforeModel = () => model;
      const pending = [POST(request()), POST(request())];
      try {
        const duplicateResponse = await Promise.race(pending);
        assert.equal(duplicateResponse.status, 202);
        const duplicate = await duplicateResponse.clone().json();
        assert.equal(duplicate.inProgress, true);
        assert.equal(duplicate.alreadyExists, true);
        assert.equal(duplicate.modelInvoked, false);
        assert.equal(service.modelCalls.length, 1);
        assert.equal(service.rows.length, 1);
        assert.equal(service.rows[0].status, "w trakcie");
      } finally { releaseModel(); }
      const results = await Promise.all(pending);
      assert.deepEqual(results.map(result => result.status).sort(), [200, 202]);
      const after = await (await POST(request())).json();
      assert.equal(after.briefing.status, "ok");
      assert.equal(after.modelInvoked, false);
      assert.equal(service.rows.length, 1);
      assert.equal(service.modelCalls.length, 1);
    });
    await t.test("błąd odczytu lub rezerwacji: bez modelu i zapisu wyniku", async () => {
      for (const failure of ["databaseFailure", "claimFailure"]) {
        setup(); service.state[failure] = true;
        const response = await POST(request());
        assert.equal(response.status, 502);
        assert.doesNotMatch(await response.text(), /private-.*-error/);
        assert.equal(service.modelCalls.length, 0);
        assert.equal(service.rows.length, 0);
      }
    });
    await t.test("kolizja klucza nie zwraca cudzych danych i nie uruchamia modelu", async () => {
      setup();
      const unrelated = { id: webhookBriefingId(event.event_id), content: "Inna notatka", status: "ok", trigger_type: "webhook", created_at: "2026-12-01T10:00:00Z", sources: { ...event, event_id: "inne-zdarzenie" } };
      service.rows.push(unrelated);
      const response = await POST(request());
      assert.equal(response.status, 409);
      assert.doesNotMatch(await response.text(), /Inna notatka|inne-zdarzenie/);
      assert.deepEqual(service.rows, [unrelated]);
      assert.equal(service.modelCalls.length, 0);
    });
    await t.test("awaria modelu zostaje w tym samym wierszu; powtórzenie nie uruchamia AI", async () => {
      setup(); service.state.modelFailure = true;
      const first = await POST(request());
      assert.equal(first.status, 502);
      assert.equal((await first.json()).briefing.status, "błąd");
      const repeated = await POST(request());
      assert.equal(repeated.status, 200);
      const result = await repeated.json();
      assert.equal(result.briefing.status, "błąd");
      assert.equal(result.modelInvoked, false);
      assert.equal(service.rows.length, 1);
      assert.equal(service.modelCalls.length, 1);
    });
    await t.test("awaria zapisu wyniku zachowuje rezerwację i blokuje kolejne wywołanie AI", async () => {
      setup(); service.state.updateFailure = true;
      const first = await POST(request());
      assert.equal(first.status, 502);
      assert.match((await first.json()).error, /Rezerwacja pozostaje/);
      const repeated = await POST(request());
      assert.equal(repeated.status, 202);
      assert.equal((await repeated.json()).modelInvoked, false);
      assert.equal(service.rows.length, 1);
      assert.equal(service.modelCalls.length, 1);
    });
  } finally {
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("PostgreSQL: rezerwacja event_id na istniejącym schemacie, osobne klucze i niezmieniona sekwencja", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role service_role; create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$;");
    await db.exec(await readFile(new URL("../baza.sql", import.meta.url), "utf8"));
    const id = webhookBriefingId(event.event_id);
    assert.ok(Number.isSafeInteger(id) && id <= -1_000_000_000);
    const claim = () => db.query("insert into public.briefings(id, content, status, trigger_type, sources) values ($1, 'Przetwarzanie', 'w trakcie', 'webhook', $2) returning id", [id, JSON.stringify(event)]);
    const results = await Promise.allSettled([claim(), claim()]);
    assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(results.find(result => result.status === "rejected").reason.code, "23505");
    await db.query("update public.briefings set content='Notatka', status='ok' where id=$1 and status='w trakcie'", [id]);
    const found = await db.query("select id, status from public.briefings where trigger_type='webhook' and sources->>'event_id'=$1", [event.event_id]);
    assert.equal(found.rows.length, 1);
    assert.equal(Number(found.rows[0].id), id);
    assert.equal(found.rows[0].status, "ok");
    await db.query("insert into public.briefings(id, content, trigger_type) values (-20261203, 'Cron', 'cron')");
    const manual = await db.query("insert into public.briefings(content) values ('Ręcznie') returning id");
    assert.equal(Number(manual.rows[0].id), 1);
  } finally { await db.close(); }
});
