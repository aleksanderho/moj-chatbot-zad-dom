import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/webhook/morning/route.ts";
import { createBriefingService } from "./fixtures/briefing-service.mjs";

test("webhook: własny sekret przed usługami, wspólny briefing i właściwe oznaczenie zapisu", async t => {
  t.mock.method(console, "info", () => {});
  const originalFetch = globalThis.fetch;
  const env = {
    WEBHOOK_SECRET: "test-webhook-secret", CRON_SECRET: "test-cron-secret",
    SUPABASE_URL: "https://database.example.test", SUPABASE_SECRET_KEY: "test-secret",
    OPENROUTER_API_KEY: "test-key", OPENROUTER_MODEL: "test/chat", OPENROUTER_BRIEFING_MODEL: "test/briefing",
  };
  const originalEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const service = createBriefingService();
  globalThis.fetch = service.fetch;
  const request = (authorization = "Bearer test-webhook-secret", query = "", body = "not-json") => new Request(`http://localhost/api/webhook/morning${query}`, {
    method: "POST", headers: authorization ? { authorization } : {}, body,
  });
  try {
    await t.test("brak i pusty WEBHOOK_SECRET dają 401 przed pobieraniem danych", async () => {
      for (const secret of [undefined, "", "   "]) {
        if (secret === undefined) delete process.env.WEBHOOK_SECRET;
        else process.env.WEBHOOK_SECRET = secret;
        const response = await POST(request());
        assert.equal(response.status, 401);
        assert.match((await response.json()).error, /WEBHOOK_SECRET/);
      }
      process.env.WEBHOOK_SECRET = env.WEBHOOK_SECRET;
      assert.equal(service.calls.length, 0);
    });
    await t.test("nagłówek musi zgadzać się dokładnie; sekret crona, URL i body nie dają dostępu", async () => {
      for (const header of ["", "Bearer wrong", "Bearer test-cron-secret", "bearer test-webhook-secret", "test-webhook-secret"]) {
        const response = await POST(request(header, "?secret=test-webhook-secret", JSON.stringify({ secret: env.WEBHOOK_SECRET })));
        assert.equal(response.status, 401);
        assert.equal(response.headers.get("location"), null);
        assert.match(response.headers.get("cache-control"), /no-store/);
        assert.doesNotMatch(await response.text(), /test-webhook-secret|test-cron-secret/);
      }
      assert.equal(service.calls.length, 0);
    });
    await t.test("bez ciasteczek i CRON_SECRET tworzy nowe wspólne briefingi oznaczone webhook", async () => {
      delete process.env.CRON_SECRET;
      for (let i = 0; i < 2; i++) {
        const response = await POST(request(undefined, "", JSON.stringify({ trigger_type: "cron", content: "Podsunięta treść" })));
        assert.equal(response.status, 200, await response.clone().text());
        assert.match(response.headers.get("cache-control"), /no-store/);
        const { briefing, summary } = await response.json();
        assert.equal(summary.trigger_type, "webhook");
        assert.equal(summary.status, "ok");
        assert.match(summary.time, /Europe\/Warsaw/);
        assert.equal(briefing.trigger_type, "webhook");
        assert.equal(briefing.status, "ok");
        assert.equal(briefing.sources.news.data.articles.length, 3);
        assert.match(briefing.content, /Warszawie/);
        assert.doesNotMatch(briefing.content, /Podsunięta treść/);
        assert.equal(service.rows.at(-1).trigger_type, "webhook");
        assert.equal(Object.hasOwn(service.rows.at(-1), "user_id"), false);
      }
      assert.equal(service.rows.length, 2);
      assert.equal(service.modelCalls.length, 2);
      assert.ok(service.modelCalls.every(call => call.model === "test/briefing" && call.tools === undefined));
    });
    await t.test("brak konfiguracji i błąd modelu zwracają polski opis bez nowego zapisu", async () => {
      const models = service.modelCalls.length;
      delete process.env.OPENROUTER_API_KEY;
      let response = await POST(request());
      assert.equal(response.status, 500);
      assert.match((await response.json()).error, /OPENROUTER_API_KEY/);
      assert.equal(service.modelCalls.length, models);
      process.env.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY;
      service.state.modelFailure = true;
      response = await POST(request());
      assert.equal(response.status, 502);
      const result = await response.json();
      assert.match(result.error, /Nie udało się utworzyć briefingu/);
      assert.doesNotMatch(result.error, /private-model-error/);
      assert.equal(service.rows.length, 2);
    });
    await t.test("webhook zapisuje zarówno częściowy wynik, jak i awarię wszystkich źródeł", async () => {
      service.state.modelFailure = false;
      service.state.failSource = "EUR";
      const partial = await POST(request());
      assert.equal(partial.status, 200);
      assert.equal((await partial.json()).briefing.status, "częściowy");
      service.state.failSources = ["weather", "EUR", "USD", "news"];
      const models = service.modelCalls.length;
      const failed = await POST(request());
      assert.equal(failed.status, 502);
      const { briefing } = await failed.json();
      assert.equal(briefing.status, "błąd");
      assert.equal(briefing.trigger_type, "webhook");
      assert.deepEqual(service.rows.at(-1), briefing);
      assert.equal(service.modelCalls.length, models);
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
