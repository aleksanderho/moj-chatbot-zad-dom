import assert from "node:assert/strict";

export const briefingSummary = "W Warszawie temperatura wyniesie od 2 do 8 stopni. Prognozowane opady to 1 milimetr. Dostępne są średnie kursy euro i dolara opublikowane przez NBP. Prasówka obejmuje wiadomości o sztucznej inteligencji w małych firmach.";
export const eventReaction = "Co się stało: Irena Sowa wystawiła ocenę 2 i zgłosiła pęknięcie kubka oraz brak odpowiedzi na reklamację.\nPilność: sprawa wymaga szybkiego sprawdzenia ze względu na zgłoszony brak odpowiedzi.\nProponowany krok: sprawdzić historię reklamacji i przygotować odpowiedź dla klientki.";
export const newsItem = (title, when, link, source = "Serwis testowy") => `<item><title>${title}</title><source url="https://example.test">${source}</source><pubDate>${new Date(when).toUTCString()}</pubDate><link>${link}</link></item>`;
export const rss = items => `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>`;

export function createBriefingService() {
  const rows = [];
  const calls = [];
  const modelCalls = [];
  let nextId = 1;
  const state = { failSource: "", failSources: [], hangSource: "", emptyNews: false, modelFailure: false, databaseFailure: false, claimFailure: false, updateFailure: false, summary: null, finishReason: "stop", beforeModel: null, beforeEventLookup: null };
  const failed = source => state.failSource === source || state.failSources.includes(source);
  async function fetch(input, options = {}) {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    calls.push(url.href);
    const headers = new Headers(options.headers);
    if (url.hostname === "geocoding-api.open-meteo.com") {
      assert.equal(url.searchParams.get("name"), "Warszawa");
      assert.equal(url.searchParams.get("countryCode"), "PL");
      if (failed("weather")) throw new Error("private-source-error");
      return Response.json({ results: [{ name: "Warszawa", latitude: 52.23, longitude: 21.01, country: "Polska", timezone: "Europe/Warsaw" }] });
    }
    if (url.hostname === "api.open-meteo.com") {
      assert.equal(options.cache, "no-store");
      return Response.json({ daily: { time: [url.searchParams.get("start_date")], temperature_2m_min: [2], temperature_2m_max: [8], precipitation_sum: [1], weather_code: [3] } });
    }
    if (url.hostname === "api.nbp.pl") {
      const code = url.pathname.split("/").at(-2);
      if (failed(code)) throw new Error("private-source-error");
      return Response.json({ code, rates: [{ effectiveDate: "2026-11-27", mid: code === "EUR" ? 4.25 : 3.75 }] });
    }
    if (url.hostname === "news.google.com") {
      if (state.hangSource === "news") return new Promise(() => {});
      if (failed("news")) throw new Error("private-source-error");
      return new Response(rss(state.emptyNews ? "" : [2, 0, 1].map(i => newsItem(`AI w małej firmie ${i}`, Date.now() - (i + 1) * 3600000, `https://news.google.com/rss/articles/test-${i}?oc=5&amp;hl=pl`)).join("")));
    }
    if (url.hostname === "openrouter.ai") {
      const body = JSON.parse(options.body);
      modelCalls.push(body);
      await state.beforeModel?.();
      if (state.modelFailure) return Response.json({ error: { code: 400, message: "private-model-error" } }, { status: 400 });
      const facts = JSON.parse(body.messages.find(message => message.role === "user").content);
      const summary = state.summary ?? (facts.event_id ? eventReaction : [
        facts.weather ? `W Warszawie temperatura wyniesie od ${facts.weather.minC} do ${facts.weather.maxC} stopni.` : "Brak pogody na dziś dla Warszawy.",
        facts.weather ? `Prognozowane opady to ${facts.weather.precipitationMm} milimetr.` : "Brak danych o opadach.",
        facts.rates.EUR && facts.rates.USD ? "Dostępne są średnie kursy euro i dolara opublikowane przez NBP." : `Brak kursu ${!facts.rates.EUR ? "EUR" : "USD"}.`,
        facts.news.articles.length ? "Prasówka obejmuje wiadomości o sztucznej inteligencji w małych firmach." : "Brak wiadomości na ten temat z ostatnich 7 dni.",
      ].join(" "));
      return Response.json({ id: "briefing-test", object: "chat.completion", created: 1, model: body.model, choices: [{ index: 0, message: { role: "assistant", content: summary }, finish_reason: state.finishReason }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
    }
    assert.equal(url.hostname, "database.example.test");
    assert.equal(url.pathname, "/rest/v1/briefings", "Klucz secret służy wyłącznie do tabeli briefings w tej funkcji");
    assert.equal(headers.get("apikey"), "test-secret");
    if (state.databaseFailure) return Response.json({ code: "42501", message: "private-database-error" }, { status: 403 });
    if (options.method === "POST") {
      if (state.claimFailure) return Response.json({ code: "42501", message: "private-claim-error" }, { status: 403 });
      const body = JSON.parse(options.body);
      assert.equal(Object.hasOwn(body, "user_id"), false);
      const id = body.id ?? nextId++;
      if (rows.some(row => row.id === id)) return Response.json({ code: "23505", message: "duplicate primary key" }, { status: 409 });
      const row = { ...body, id, created_at: body.created_at ?? new Date().toISOString() };
      rows.push(row);
      return Response.json(row, { status: 201 });
    }
    if (options.method === "PATCH") {
      assert.equal(url.searchParams.get("trigger_type"), "eq.webhook");
      assert.equal(url.searchParams.get("status"), "eq.w trakcie");
      if (state.updateFailure) return Response.json({ code: "42501", message: "private-update-error" }, { status: 403 });
      const row = rows.find(row => `eq.${row.id}` === url.searchParams.get("id") && row.status === "w trakcie" && row.trigger_type === "webhook");
      if (!row) return Response.json({ code: "PGRST116", message: "no matching reservation" }, { status: 406 });
      Object.assign(row, JSON.parse(options.body));
      return Response.json(row);
    }
    if (url.searchParams.has("sources->>event_id")) {
      assert.equal(url.searchParams.get("trigger_type"), "eq.webhook");
      assert.equal(url.searchParams.get("limit"), "1");
      assert.equal(url.searchParams.get("order"), "created_at.asc,id.asc");
      const found = rows.filter(row => row.trigger_type === "webhook" && `eq.${row.sources?.event_id}` === url.searchParams.get("sources->>event_id"))
        .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id).slice(0, 1);
      await state.beforeEventLookup?.();
      return Response.json(found);
    }
    if (url.searchParams.has("trigger_type")) {
      assert.equal(url.searchParams.get("trigger_type"), "eq.cron");
      assert.equal(url.searchParams.get("limit"), "1");
      const filters = url.searchParams.getAll("created_at");
      assert.equal(filters.length, 2);
      const start = Date.parse(filters.find(value => value.startsWith("gte.")).slice(4));
      const end = Date.parse(filters.find(value => value.startsWith("lt.")).slice(3));
      return Response.json(rows.filter(row => row.trigger_type === "cron" && Date.parse(row.created_at) >= start && Date.parse(row.created_at) < end)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 1));
    }
    assert.equal(url.searchParams.get("order"), "created_at.desc,id.desc");
    assert.equal(url.searchParams.get("limit"), "20");
    return Response.json([...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id).slice(0, 20));
  }
  return { fetch, rows, calls, modelCalls, state };
}
