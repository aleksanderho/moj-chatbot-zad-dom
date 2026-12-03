// Wyłącznie lokalny serwer testowy; żadnych prawdziwych źródeł, modelu ani bazy.
import "./history-services.mjs";
import { createBriefingService } from "./briefing-service.mjs";

const previous = globalThis.fetch;
const briefings = createBriefingService();
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  const isSource = ["geocoding-api.open-meteo.com", "api.open-meteo.com", "api.nbp.pl", "news.google.com"].includes(url.hostname);
  // Kolejne uruchomienia scenariusza strony: dwa kompletne, częściowe i awaria.
  if (isSource) briefings.state.failSources = briefings.rows.length === 2 ? ["EUR"] : briefings.rows.length >= 3 ? ["weather", "EUR", "USD", "news"] : [];
  if (url.hostname === "database.example.test" && url.pathname === "/rest/v1/briefings" && options.method !== "POST" && briefings.rows.length === 4) {
    briefings.rows.unshift({ id: 0, created_at: "2026-01-01T07:00:00Z", status: "ok", trigger_type: "cron", content: "Starszy briefing w poprzednim formacie.\nPodsumowanie\nTreść sprzed rozdzielenia danych.", sources: null });
  }
  if (isSource
    || (url.hostname === "database.example.test" && url.pathname === "/rest/v1/briefings")) return briefings.fetch(input, options);
  if (url.hostname === "openrouter.ai" && typeof options.body === "string" && (options.body.includes("podsumowanie porannego briefingu") || options.body.includes("reakcję na zdarzenie"))) return briefings.fetch(input, options);
  return previous(input, options);
};
