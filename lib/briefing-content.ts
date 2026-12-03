import type { BriefingSources } from "./briefings.ts";

const localTime = (value: string) => new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "medium", timeStyle: "medium" });

/** Wyłącznie dane zapisane przy pobieraniu. Podsumowanie modelu jest w osobnym polu content. */
export function formatBriefingSources(sources: BriefingSources) {
  const lines = [`Dzień briefingu: ${sources.day}. Godziny w strefie Europe/Warsaw.`, "", "Pogoda"];
  const metadata = (source: BriefingSources["weather"] | BriefingSources["rates"]["EUR"] | BriefingSources["news"]) => {
    lines.push(`Źródło: ${source.provider} (${source.sourceUrl}).`);
    lines.push(source.ok ? `Pobrano: ${localTime(source.fetchedAt)}.` : `Próba pobrania zakończona: ${localTime(source.checkedAt)}. Nie pobrano danych.`);
  };
  if (sources.weather.ok) {
    const weather = sources.weather.data;
    lines.push(`Warszawa: od ${weather.minC} do ${weather.maxC} °C, opady ${weather.opadMm} mm.`, `Dzień prognozy: ${sources.weather.dataDate}.`);
  } else lines.push(sources.weather.message);
  metadata(sources.weather);
  lines.push("", "Kursy walut");
  for (const [code, rate] of Object.entries(sources.rates)) {
    lines.push(rate.ok ? `1 ${code} = ${rate.data.kursPLN.toLocaleString("pl-PL", { maximumFractionDigits: 4 })} PLN — średni kurs NBP, data publikacji: ${rate.dataDate}.` : rate.message);
    metadata(rate);
  }
  const news = sources.news;
  lines.push("", `Prasówka${news.ok ? ` — ${news.data.topic}` : ""}`);
  if (!news.ok) lines.push(news.message);
  else if (!news.data.articles.length) lines.push("Brak wiadomości na ten temat z ostatnich 7 dni.");
  else {
    if (news.data.articles.length < 3) lines.push(`Z ostatnich 7 dni dostępne są tylko ${news.data.articles.length} z 3 wiadomości.`);
    for (const article of news.data.articles) {
      // Dokładny link zapisany z RSS; model nie bierze udziału w tworzeniu tej sekcji.
      lines.push(`${article.title} — ${article.source}, ${localTime(article.publishedAt)}`, article.link);
    }
  }
  metadata(news);
  return lines.join("\n");
}
