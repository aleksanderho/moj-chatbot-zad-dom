import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { briefingDay, formatBriefingTime } from "../lib/briefing-time.ts";
import { createMorningBriefing } from "../lib/briefings.ts";
import { formatBriefingSources } from "../lib/briefing-content.ts";
import { GET } from "../app/api/cron/morning/route.ts";
import { createBriefingService } from "./fixtures/briefing-service.mjs";

test("polska data, godzina i granice doby w UTC, w tym doby 23 i 25 godzin", () => {
  for (const [instant, day, startUtc, endUtc] of [
    ["2026-12-03T23:30:00Z", "2026-12-04", "2026-12-03T23:00:00.000Z", "2026-12-04T23:00:00.000Z"],
    ["2026-07-01T22:30:00Z", "2026-07-02", "2026-07-01T22:00:00.000Z", "2026-07-02T22:00:00.000Z"],
    ["2026-03-29T10:00:00Z", "2026-03-29", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    ["2026-10-25T10:00:00Z", "2026-10-25", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"],
    ["2026-12-31T12:00:00Z", "2026-12-31", "2026-12-30T23:00:00.000Z", "2026-12-31T23:00:00.000Z"],
  ]) assert.deepEqual(briefingDay(new Date(instant)), { day, startUtc, endUtc });
  assert.match(formatBriefingTime("2026-12-03T05:00:00Z"), /06:00:00 UTC\+01:00 \(Europe\/Warsaw\)/);
  assert.match(formatBriefingTime("2026-07-01T05:00:00Z"), /07:00:00 UTC\+02:00 \(Europe\/Warsaw\)/);
  // Powtórzona godzina przy końcu czasu letniego jest rozróżniona przez offset.
  assert.match(formatBriefingTime("2026-10-25T00:30:00Z"), /02:30:00 UTC\+02:00/);
  assert.match(formatBriefingTime("2026-10-25T01:30:00Z"), /02:30:00 UTC\+01:00/);
});

test("cron: jeden zapis na polski dzień, ręczne bez ograniczenia i krótkie logi", async t => {
  const originalFetch = globalThis.fetch;
  const env = { CRON_SECRET: "test-cron-secret", SUPABASE_URL: "https://database.example.test", SUPABASE_SECRET_KEY: "test-secret", OPENROUTER_API_KEY: "test-key", OPENROUTER_MODEL: "test/chat", OPENROUTER_BRIEFING_MODEL: "test/briefing" };
  const originalEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const now = Date.parse("2026-12-03T05:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const logs = [];
  t.mock.method(console, "info", (...args) => logs.push(args));
  const setup = () => {
    t.mock.timers.setTime(now);
    Object.assign(process.env, env);
    logs.length = 0;
    const service = createBriefingService();
    globalThis.fetch = service.fetch;
    return service;
  };
  const request = (cron = true) => new Request("http://localhost/api/cron/morning", { headers: { authorization: "Bearer test-cron-secret", ...(cron ? { "x-vercel-cron-schedule": "0 5 * * *" } : {}) } });
  try {
    await t.test("kolejny cron zwraca istniejący wpis przed źródłami i modelem", async () => {
      const service = setup();
      const first = await (await GET(request())).json();
      assert.equal(first.alreadyExists, false);
      assert.equal(first.briefing.created_at, "2026-12-03T05:00:00.000Z");
      assert.equal(first.briefing.sources.startedAt, first.briefing.created_at);
      assert.equal(first.briefing.id, -20261203);
      assert.deepEqual(first.summary, { trigger_type: "cron", status: "ok", time: formatBriefingTime(first.briefing.created_at) });
      assert.match(formatBriefingSources(first.briefing.sources), /Początek briefingu:.*06:00:00.*Europe\/Warsaw/);
      const calls = service.calls.length;
      delete process.env.OPENROUTER_API_KEY;
      const response = await GET(request());
      assert.equal(response.status, 200);
      const second = await response.json();
      assert.equal(second.alreadyExists, true);
      assert.match(second.message, /już istnieje/);
      assert.deepEqual(second.briefing, first.briefing);
      assert.equal(service.rows.length, 1);
      assert.equal(service.modelCalls.length, 1);
      assert.equal(service.calls.length, calls + 1);
      assert.equal(new URL(service.calls.at(-1)).pathname, "/rest/v1/briefings");
      const logged = JSON.parse(logs.at(-1)[1]);
      assert.deepEqual(logged, { ...second.summary, alreadyExists: true });
      assert.doesNotMatch(JSON.stringify(logs), /test-cron-secret|test-secret|test-key|sources|Podsumowanie|temperature/);
    });
    await t.test("ręczne tworzą nowy wpis także przed i po dzisiejszym cronie", async () => {
      const service = setup();
      const before = await (await GET(request(false))).json();
      const cron = await (await GET(request())).json();
      const after = await (await GET(request(false))).json();
      assert.equal(service.rows.length, 3);
      assert.equal(service.modelCalls.length, 3);
      assert.deepEqual([before, after].map(result => result.briefing.trigger_type), ["ręcznie", "ręcznie"]);
      assert.ok(before.briefing.id > 0 && after.briefing.id > before.briefing.id);
      assert.equal(cron.briefing.id, -20261203);
      assert.ok([before, cron, after].every(result => !result.alreadyExists));
    });
    await t.test("starszy cron z dodatnim id i bez sources jest rozpoznawany po polskiej dacie", async () => {
      const service = setup();
      t.mock.timers.setTime(Date.parse("2026-07-01T22:30:00Z"));
      service.rows.push({ id: 50, created_at: "2026-07-01T22:10:00Z", trigger_type: "cron", status: "ok", content: "Poprzedni format", sources: null });
      const result = await (await GET(request())).json();
      assert.equal(result.alreadyExists, true);
      assert.equal(result.briefing.id, 50);
      assert.equal(service.modelCalls.length, 0);
      assert.match(result.summary.time, /02\.07\.2026.*00:10:00.*Europe\/Warsaw/);
    });
    await t.test("wczorajszy cron oraz dzisiejszy webhook nie blokują dzisiejszego crona", async () => {
      const service = setup();
      t.mock.timers.setTime(Date.parse("2026-07-01T22:30:00Z"));
      service.rows.push(
        { id: 50, created_at: "2026-07-01T21:59:59Z", trigger_type: "cron", status: "ok", content: "Wczoraj", sources: null },
        { id: 51, created_at: "2026-07-01T22:10:00Z", trigger_type: "webhook", status: "ok", content: "Webhook", sources: null },
      );
      const result = await (await GET(request())).json();
      assert.equal(result.alreadyExists, false);
      assert.equal(result.briefing.id, -20260702);
      assert.equal(service.rows.length, 3);
    });
    await t.test("model dostaje polskie daty publikacji, źródła zachowują UTC", async () => {
      const service = setup();
      t.mock.timers.setTime(Date.parse("2026-07-02T00:30:00Z"));
      const { briefing } = await createMorningBriefing("ręcznie");
      assert.equal(briefing.sources.news.data.articles[0].publishedAt, "2026-07-01T23:30:00.000Z");
      const facts = JSON.parse(service.modelCalls[0].messages.find(message => message.role === "user").content);
      assert.equal(facts.news.articles[0].publishedDate, "2026-07-02");
      assert.match(formatBriefingSources(briefing.sources), /02\.07\.2026.*01:30:00.*Europe\/Warsaw/);
    });
    await t.test("częściowy i błędny wpis też blokują powtórny cron", async () => {
      for (const failSources of [["EUR"], ["weather", "EUR", "USD", "news"]]) {
        const service = setup();
        service.state.failSources = failSources;
        const firstResponse = await GET(request());
        assert.equal(firstResponse.status, failSources.length === 4 ? 502 : 200);
        const first = await firstResponse.json();
        const models = service.modelCalls.length;
        const secondResponse = await GET(request());
        assert.equal(secondResponse.status, 200);
        const second = await secondResponse.json();
        assert.equal(second.alreadyExists, true);
        assert.equal(second.summary.status, first.briefing.status);
        assert.equal(service.rows.length, 1);
        assert.equal(service.modelCalls.length, models);
      }
    });
    await t.test("dwa równoczesne wywołania nie tworzą dwóch wierszy", async () => {
      const service = setup();
      let release;
      const barrier = new Promise(resolve => { release = resolve; });
      service.state.beforeModel = async () => { if (service.modelCalls.length === 2) release(); await barrier; };
      const results = await Promise.all([createMorningBriefing("cron"), createMorningBriefing("cron")]);
      assert.equal(service.rows.length, 1);
      assert.equal(results.filter(result => result.alreadyExists).length, 1);
      assert.deepEqual(results[0].briefing, results[1].briefing);
      // Dwa żądania zaczęły pracę przed zapisem; tylko jeden INSERT może wygrać.
      assert.equal(service.modelCalls.length, 2);
    });
    await t.test("przejście przez północ w trakcie generowania zachowuje datę rozpoczęcia", async () => {
      const service = setup();
      t.mock.timers.setTime(Date.parse("2026-12-03T22:59:50Z"));
      service.state.beforeModel = async () => t.mock.timers.setTime(Date.parse("2026-12-03T23:00:10Z"));
      const first = await createMorningBriefing("cron");
      assert.equal(first.briefing.sources.day, "2026-12-03");
      assert.equal(first.briefing.created_at, "2026-12-03T22:59:50.000Z");
      const next = await createMorningBriefing("cron");
      assert.equal(next.briefing.sources.day, "2026-12-04");
      assert.equal(next.briefing.id, -20261204);
      assert.equal(service.rows.length, 2);
    });
    await t.test("awaria sprawdzenia bazy nie uruchamia modelu ani zapisu", async () => {
      const service = setup();
      service.state.databaseFailure = true;
      const response = await GET(request());
      assert.equal(response.status, 502);
      const result = await response.json();
      assert.match(result.error, /Nie udało się sprawdzić/);
      assert.equal(result.summary.trigger_type, "cron");
      assert.equal(result.summary.status, "błąd");
      assert.match(result.summary.time, /Europe\/Warsaw/);
      assert.equal(service.rows.length, 0);
      assert.equal(service.modelCalls.length, 0);
      assert.equal(service.calls.length, 1);
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("istniejący schemat PostgreSQL: klucz crona jest unikalny i nie zmienia sekwencji ręcznych wpisów", async () => {
  const db = new PGlite();
  try {
    await db.exec("create role service_role; create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select null::uuid $$;");
    await db.exec(await readFile(new URL("../baza.sql", import.meta.url), "utf8"));
    const insertCron = () => db.query("insert into public.briefings(id, created_at, content, trigger_type) values ($1, $2, $3, 'cron') returning id", [-20261203, "2026-12-03T05:00:00Z", "Test"]);
    const outcomes = await Promise.allSettled([insertCron(), insertCron()]);
    assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
    assert.equal(outcomes.find(result => result.status === "rejected").reason.code, "23505");
    const manual = await db.query("insert into public.briefings(content) values ('Ręcznie'), ('Ponownie') returning id");
    assert.deepEqual(manual.rows.map(row => Number(row.id)), [1, 2]);
    assert.equal((await db.query("select count(*)::int count from public.briefings where trigger_type='cron'")).rows[0].count, 1);
  } finally { await db.close(); }
});
