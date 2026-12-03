import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fetchNews, BRIEFING_NEWS_TOPIC } from "../lib/data-sources.mjs";
import { createMorningBriefing, listBriefings } from "../lib/briefings.ts";
import { formatBriefingSources } from "../lib/briefing-content.ts";
import { GET } from "../app/api/cron/morning/route.ts";
import { createBriefingService, newsItem, rss, briefingSummary } from "./fixtures/briefing-service.mjs";

test("RSS: trzy najnowsze wpisy z 7 dni, encje, CDATA, dokładne linki i odrzucenie błędnych wpisów", async () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const link = "https://news.google.com/rss/articles/new?oc=5&hl=pl";
  const xml = rss([
    newsItem("Stary", "2026-11-25", "https://example.test/old"),
    newsItem("Trzeci", "2026-12-01", "https://example.test/third"),
    newsItem("<![CDATA[Najnowszy & AI]]>", "2026-12-03T09:00:00Z", link.replace("&", "&amp;"), "Firma &amp; &#x141;ódź"),
    newsItem("Duplikat", "2026-12-03T09:00:00Z", link.replace("&", "&amp;")),
    newsItem("Drugi", "2026-12-02", "https://example.test/second"),
    newsItem("Czwarty", "2026-11-30", "https://example.test/fourth"),
    newsItem("Z przyszłości", "2026-12-04", "https://example.test/future"),
    newsItem("Zły link", "2026-12-03", "javascript:alert(1)"),
    newsItem("Brak źródła", "2026-12-03", "https://example.test/no-source", ""),
  ].join(""));
  const result = await fetchNews({ now, fetcher: async (input, options) => {
    const url = new URL(input);
    assert.equal(url.searchParams.get("q"), `${BRIEFING_NEWS_TOPIC} when:7d`);
    assert.equal(url.searchParams.get("ceid"), "PL:pl");
    assert.equal(options.cache, "no-store");
    return new Response(xml);
  } });
  assert.deepEqual(result.articles.map(article => article.title), ["Najnowszy & AI", "Drugi", "Trzeci"]);
  assert.equal(result.articles[0].link, link);
  assert.equal(result.articles[0].source, "Firma & Łódź");
  assert.equal(result.articles[0].publishedAt, "2026-12-03T09:00:00.000Z");
  assert.deepEqual((await fetchNews({ fetcher: async () => new Response(rss("")) })).articles, []);
  await assert.rejects(fetchNews({ fetcher: async () => new Response("<html>Awaria</html>") }), /Nieprawidłowy/);
  await assert.rejects(fetchNews({ fetcher: async () => new Response("", { status: 503 }) }), /nie odpowiada/);
  const controller = new AbortController();
  const pending = fetchNews({ signal: controller.signal, fetcher: () => new Promise(() => {}) });
  controller.abort();
  await assert.rejects(pending);
});

test("briefing: uwierzytelnianie, źródła, model i zapis dopiero po poprawnym wyniku", async t => {
  t.mock.method(console, "info", () => {});
  const originalFetch = globalThis.fetch;
  const env = { CRON_SECRET: "test-cron-secret", SUPABASE_URL: "https://database.example.test", SUPABASE_SECRET_KEY: "test-secret", OPENROUTER_API_KEY: "test-key", OPENROUTER_MODEL: "test/chat", OPENROUTER_BRIEFING_MODEL: "test/briefing" };
  const originalEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const service = createBriefingService();
  globalThis.fetch = service.fetch;
  const request = (authorization = "Bearer test-cron-secret", query = "", schedule = null) => new Request(`http://localhost/api/cron/morning${query}`, {
    headers: { ...(authorization ? { authorization } : {}), ...(schedule === null ? {} : { "x-vercel-cron-schedule": schedule }) },
  });
  try {
    await t.test("401 bez sekretu lub przy złym nagłówku, przed wszystkimi usługami", async () => {
      delete process.env.CRON_SECRET;
      let response = await GET(request());
      assert.equal(response.status, 401);
      assert.match((await response.json()).error, /CRON_SECRET/);
      process.env.CRON_SECRET = env.CRON_SECRET;
      for (const header of ["", "Bearer wrong", "bearer test-cron-secret", "test-cron-secret"]) {
        response = await GET(request(header, "?secret=test-cron-secret", "0 5 * * *"));
        assert.equal(response.status, 401);
        assert.equal(response.headers.get("location"), null);
        assert.match(response.headers.get("cache-control"), /no-store/);
        assert.doesNotMatch(await response.text(), /test-cron-secret/);
      }
      assert.equal(service.calls.length, 0);
    });
    await t.test("brak konfiguracji: nazwa zmiennej; brak bazy przed źródłami, brak modelu przed AI", async () => {
      for (const key of ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]) {
        delete process.env[key];
        const response = await GET(request());
        assert.equal(response.status, 500);
        assert.match((await response.json()).error, new RegExp(key));
        process.env[key] = env[key];
      }
      assert.equal(service.calls.length, 0);
      delete process.env.OPENROUTER_API_KEY;
      assert.match((await (await GET(request())).json()).error, /OPENROUTER_API_KEY/);
      process.env.OPENROUTER_API_KEY = env.OPENROUTER_API_KEY;
      delete process.env.OPENROUTER_MODEL;
      delete process.env.OPENROUTER_BRIEFING_MODEL;
      assert.match((await (await GET(request())).json()).error, /OPENROUTER_BRIEFING_MODEL.*OPENROUTER_MODEL/);
      Object.assign(process.env, env);
      assert.equal(service.modelCalls.length, 0);
      assert.equal(service.rows.length, 0);
    });
    await t.test("dwa wywołania bez ciasteczek dają dwa briefingi; model bez narzędzi i linki z RSS", async () => {
      for (let i = 0; i < 2; i++) {
        const response = await GET(request());
        assert.equal(response.status, 200, await response.clone().text());
        assert.match(response.headers.get("cache-control"), /no-store/);
        const { briefing } = await response.json();
        assert.equal(briefing.status, "ok");
        assert.equal(briefing.trigger_type, "ręcznie");
        assert.equal(briefing.sources.news.data.articles.length, 3);
        assert.equal(briefing.content, briefingSummary);
        assert.equal(briefing.sources.schemaVersion, 2);
        assert.deepEqual(briefing.sources.missing, []);
        assert.equal(briefing.sources.weather.provider, "Open-Meteo");
        assert.equal(briefing.sources.weather.dataDate, briefing.sources.day);
        for (const rate of Object.values(briefing.sources.rates)) {
          assert.equal(rate.provider, "NBP");
          assert.equal(rate.sourceUrl, "https://api.nbp.pl/");
          assert.equal(rate.dataDate, "2026-11-27");
        }
        for (const source of [briefing.sources.weather, ...Object.values(briefing.sources.rates), briefing.sources.news]) {
          assert.ok(Date.parse(source.fetchedAt) >= Date.parse(source.requestedAt));
          assert.ok(Date.parse(source.fetchedAt) <= Date.now());
          assert.equal(source.checkedAt, source.fetchedAt);
        }
        const sourceText = formatBriefingSources(briefing.sources);
        assert.match(sourceText, /Warszawa.*2.*8/);
        assert.match(sourceText, /data publikacji: 2026-11-27/);
        assert.match(sourceText, /Pobrano:.*\d{2}:\d{2}:\d{2}/);
        assert.ok(!sourceText.includes(briefingSummary));
        for (const article of briefing.sources.news.data.articles) {
          assert.ok(sourceText.includes(article.link));
          assert.ok(!briefing.content.includes(article.link));
        }
        const body = service.modelCalls.at(-1);
        assert.equal(body.model, "test/briefing");
        assert.equal(body.tools, undefined);
        assert.equal(body.plugins, undefined);
        assert.equal(body.temperature, 0);
        const facts = JSON.parse(body.messages.find(message => message.role === "user").content);
        assert.equal(facts.weather.minC, briefing.sources.weather.data.minC);
        assert.equal(facts.rates.EUR.pln, briefing.sources.rates.EUR.data.kursPLN);
        assert.equal(facts.rates.EUR.date, "2026-11-27");
        assert.equal(facts.news.articleCount, 3);
        assert.doesNotMatch(JSON.stringify(body.messages), /https?:|web_search/);
      }
      assert.equal(service.rows.length, 2);
      assert.equal(service.modelCalls.length, 2);
      assert.deepEqual((await listBriefings()).map(row => row.id), [2, 1]);
    });
    await t.test("obecność nagłówka harmonogramu wybiera cron, brak wybiera ręcznie", async () => {
      for (const [schedule, expected] of [[null, "ręcznie"], ["0 5 * * *", "cron"], ["", "cron"]]) {
        const response = await GET(request(undefined, "", schedule));
        assert.equal(response.status, 200);
        assert.equal((await response.json()).briefing.trigger_type, expected);
        assert.equal(service.rows.at(-1).trigger_type, expected);
      }
      const manual = request(undefined, "", null);
      manual.headers.set("user-agent", "vercel-cron/1.0");
      assert.equal((await (await GET(manual)).json()).briefing.trigger_type, "ręcznie");
    });
    await t.test("brak osobnego modelu: używany jest model czatu", async () => {
      delete process.env.OPENROUTER_BRIEFING_MODEL;
      assert.equal((await GET(request())).status, 200);
      assert.equal(service.modelCalls.at(-1).model, "test/chat");
      process.env.OPENROUTER_BRIEFING_MODEL = env.OPENROUTER_BRIEFING_MODEL;
    });
    await t.test("awaria każdego źródła i pusta prasówka są jawne w treści oraz sources", async () => {
      for (const [source, message] of [["weather", /Brak pogody/], ["EUR", /Brak kursu EUR/], ["USD", /Brak kursu USD/], ["news", /Brak prasówki/]]) {
        service.state.failSource = source;
        const response = await GET(request());
        assert.equal(response.status, 200);
        const { briefing } = await response.json();
        assert.match(formatBriefingSources(briefing.sources), message);
        assert.equal(briefing.status, "częściowy");
        assert.equal(briefing.sources.missing.length, 1);
        assert.match(briefing.sources.missing[0], message);
        const failed = source === "EUR" || source === "USD" ? briefing.sources.rates[source] : briefing.sources[source];
        assert.equal(failed.ok, false);
        assert.equal(failed.fetchedAt, null);
        assert.equal(failed.dataDate, null);
        assert.ok(Date.parse(failed.checkedAt) >= Date.parse(failed.requestedAt));
        assert.doesNotMatch(JSON.stringify(briefing), /private-source-error/);
        const facts = JSON.parse(service.modelCalls.at(-1).messages.find(message => message.role === "user").content);
        if (source === "weather") assert.equal(facts.weather, null);
        else if (source === "news") assert.deepEqual(facts.news.articles, []);
        else assert.equal(facts.rates[source], null);
      }
      service.state.failSource = "";
      service.state.emptyNews = true;
      const { briefing } = await (await GET(request())).json();
      assert.match(briefing.content, /Brak wiadomości na ten temat z ostatnich 7 dni/);
      assert.deepEqual(briefing.sources.news.data.articles, []);
      assert.equal(briefing.status, "częściowy");
      service.state.emptyNews = false;
    });
    await t.test("awaria wszystkich źródeł: zapis błędu bez modelu, nawet bez klucza OpenRouter", async () => {
      const models = service.modelCalls.length;
      const count = service.rows.length;
      service.state.failSources = ["weather", "EUR", "USD", "news"];
      delete process.env.OPENROUTER_API_KEY;
      delete process.env.OPENROUTER_MODEL;
      delete process.env.OPENROUTER_BRIEFING_MODEL;
      const response = await GET(request());
      assert.equal(response.status, 502);
      const { briefing, error } = await response.json();
      assert.equal(briefing.status, "błąd");
      assert.equal(briefing.trigger_type, "ręcznie");
      assert.match(error, /żadne źródło nie dostarczyło danych/);
      for (const message of [/Brak pogody/, /Brak kursu EUR/, /Brak kursu USD/, /Brak prasówki/]) assert.match(briefing.content, message);
      assert.equal(service.rows.length, count + 1);
      assert.deepEqual(service.rows.at(-1), briefing);
      assert.equal(service.modelCalls.length, models);
      assert.doesNotMatch(JSON.stringify(briefing), /private-source-error/);
      service.state.failSources = ["weather", "EUR", "USD"];
      service.state.emptyNews = true;
      const { briefing: empty } = await createMorningBriefing("ręcznie");
      assert.equal(empty.status, "błąd");
      assert.match(empty.content, /Brak wiadomości/);
      assert.equal(service.modelCalls.length, models);
      service.state.failSources = [];
      service.state.emptyNews = false;
      Object.assign(process.env, env);
    });
    await t.test("jedno dostępne źródło wystarcza do częściowego briefingu", async () => {
      const all = ["weather", "EUR", "USD", "news"];
      for (const available of all) {
        service.state.failSources = all.filter(source => source !== available);
        const models = service.modelCalls.length;
        const { briefing } = await createMorningBriefing("ręcznie");
        assert.equal(briefing.status, "częściowy");
        assert.equal(briefing.sources.missing.length, 3);
        assert.equal(service.modelCalls.length, models + 1);
      }
      service.state.failSources = [];
    });
    await t.test("źródło bez odpowiedzi nie blokuje zapisu pozostałych danych", async () => {
      service.state.hangSource = "news";
      // Fetch nie respektuje sygnału — limit źródła musi przerwać również taką operację.
      const keepAlive = setInterval(() => {}, 1000);
      try {
        const { briefing } = await createMorningBriefing("ręcznie");
        assert.equal(briefing.status, "częściowy");
        assert.equal(briefing.sources.news.ok, false);
        assert.equal(briefing.sources.weather.ok, true);
        assert.match(formatBriefingSources(briefing.sources), /Brak prasówki/);
      } finally { clearInterval(keepAlive); service.state.hangSource = ""; }
    });
    await t.test("liczby i daty spoza źródeł odrzucane, przecinek dziesiętny akceptowany", async () => {
      const count = service.rows.length;
      for (const summary of [briefingSummary.replace("8 stopni", "99 stopni"), `${briefingSummary} Kurs pochodzi z 1999-01-01.`, briefingSummary.replace("2 do 8", "-2 do 8")]) {
        service.state.summary = summary;
        const response = await GET(request());
        assert.equal(response.status, 502);
        assert.match((await response.json()).error, /liczby lub daty nieobecne/);
      }
      assert.equal(service.rows.length, count);
      service.state.summary = "W Warszawie temperatura wyniesie od 2 do 8 stopni. Opady wyniosą 1 milimetr. Kurs EUR wynosi 4,25 PLN według NBP z 2026-11-27. Kurs USD wynosi 3,7500 PLN według NBP z 2026-11-27.";
      assert.equal((await GET(request())).status, 200);
      service.state.summary = null;
    });
    await t.test("błąd, pusta lub urwana odpowiedź i link modelu nie zapisują rekordu", async () => {
      const count = service.rows.length;
      service.state.modelFailure = true;
      let response = await GET(request());
      assert.equal(response.status, 502);
      assert.doesNotMatch(await response.text(), /private-model-error/);
      service.state.modelFailure = false;
      for (const summary of ["", "Jedno zdanie.", `${briefingSummary} https://invented.example.test/`]) {
        service.state.summary = summary;
        assert.equal((await GET(request())).status, 502);
      }
      service.state.summary = briefingSummary;
      service.state.finishReason = "length";
      assert.equal((await GET(request())).status, 502);
      service.state.finishReason = "stop";
      assert.equal(service.rows.length, count);
      const controller = new AbortController(); controller.abort();
      await assert.rejects(createMorningBriefing("cron", controller.signal), /Przekroczono czas|przerwano/);
      assert.equal(service.rows.length, count);
      service.state.databaseFailure = true;
      response = await GET(request());
      assert.equal(response.status, 502);
      assert.doesNotMatch(await response.text(), /private-database-error/);
      assert.equal(service.rows.length, count);
    });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});

test("skrypt testowy: wbudowany loader, sekret tylko w nagłówku, status, treść i polski błąd połączenia", () => {
  for (const failure of [false, true]) {
    // Stub loadera nie odczytuje prawdziwego .env.local; cały test działa bez sieci.
    const bootstrap = `import {syncBuiltinESMExports} from 'node:module';
      process.loadEnvFile = path => { if (!String(path).endsWith('/.env.local')) throw Error('path'); process.env.CRON_SECRET = 'synthetic-cli-secret'; }; syncBuiltinESMExports();
      globalThis.fetch = async (url, options) => { if (url !== 'http://localhost:3000/api/cron/morning' || options.headers.Authorization !== 'Bearer synthetic-cli-secret' || options.redirect !== 'error') throw Error('request');
        ${failure ? "throw Error('private-error');" : "return Response.json({briefing:{content:'Testowa treść briefingu.'}});"} };
      await import('./scripts/briefing-test.mjs');`;
    let output;
    try { output = execFileSync(process.execPath, ["--input-type=module", "-e", bootstrap], { encoding: "utf8", stdio: "pipe" }); }
    catch (error) { assert.ok(failure); output = error.stdout + error.stderr; }
    assert.doesNotMatch(output, /synthetic-cli-secret|private-error/);
    assert.match(output, failure ? /Serwer http:\/\/localhost:3000 nie odpowiada/ : /Status odpowiedzi: 200[\s\S]*Testowa treść briefingu/);
  }
});
