import { z } from "zod";
import { TOOL_TIMEOUT_MS, withinSignal } from "../app/api/chat/task-budget.mjs";

export const BRIEFING_NEWS_TOPIC = "sztuczna inteligencja w małych firmach";
const number = z.number().finite();
const date = z.iso.date();
const fail = message => ({ ok: false, message });

export function aktualnyCzas(now = new Date()) {
  const strefa = "Europe/Warsaw";
  const parts = new Intl.DateTimeFormat("pl-PL", {
    timeZone: strefa, year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "long", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const value = type => parts.find(part => part.type === type).value;
  return { strefa, data: `${value("year")}-${value("month")}-${value("day")}`, dzienTygodnia: value("weekday"), godzina: `${value("hour")}:${value("minute")}:${value("second")}` };
}

/**
 * @template T
 * @param {(context: {signal: AbortSignal, fetcher: typeof fetch}) => Promise<T>} operation
 * @param {{signal?: AbortSignal, fetcher?: typeof fetch}} [options]
 */
function fromSource(operation, { signal, fetcher = fetch } = {}) {
  const timedSignal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(TOOL_TIMEOUT_MS)]);
  return withinSignal(() => operation({ signal: timedSignal, fetcher }), timedSignal);
}

async function getJson(url, { signal, fetcher }) {
  const response = await fetcher(url, { signal, cache: "no-store", headers: { Accept: "application/json", "User-Agent": "i-sofa-local-chatbot/1.0" } });
  if (response.status === 404 || response.status === 204) return null;
  if (!response.ok) throw new Error("Nie udało się pobrać danych ze źródła.");
  return response.json();
}

export async function resolveCity(miasto, { kraj, ...options } = {}) {
  const query = new URLSearchParams({ name: miasto, count: "1", language: "pl", ...(kraj ? { countryCode: kraj.toUpperCase() } : {}) });
  return fromSource(async context => {
    const geo = z.object({ results: z.array(z.object({ name: z.string(), latitude: number, longitude: number, country: z.string().optional(), country_code: z.string().optional(), timezone: z.string() })).optional() }).parse(await getJson(`https://geocoding-api.open-meteo.com/v1/search?${query}`, context));
    return geo.results?.[0];
  }, options);
}

// Wspólne pobieranie danych dla narzędzi rozmowy i briefingu; bez wywołań modelu.
export async function fetchWeather({ miasto, dzien, kraj }, options = {}) {
  return fromSource(async context => {
    const place = await resolveCity(miasto, { kraj, ...context });
    if (!place) return fail("Nie znaleziono miasta. Podaj pełną nazwę i kod kraju.");
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: place.timezone }).format(new Date());
    const distance = (Date.parse(dzien) - Date.parse(today)) / 86400000;
    if (distance < 0 || distance > 15) return fail("Prognoza jest dostępna od dziś przez najbliższe 16 dni.");
    const params = new URLSearchParams({ latitude: String(place.latitude), longitude: String(place.longitude), timezone: place.timezone, start_date: dzien, end_date: dzien, daily: "temperature_2m_min,temperature_2m_max,precipitation_sum,weather_code" });
    const data = z.object({ daily: z.object({ time: z.array(date), temperature_2m_min: z.array(number), temperature_2m_max: z.array(number), precipitation_sum: z.array(number), weather_code: z.array(number) }) }).parse(await getJson(`https://api.open-meteo.com/v1/forecast?${params}`, context));
    if (data.daily.time[0] !== dzien || [data.daily.temperature_2m_min[0], data.daily.temperature_2m_max[0], data.daily.precipitation_sum[0], data.daily.weather_code[0]].some(value => value === undefined)) return fail("Brak prognozy dla tego dnia.");
    return { miasto: place.name, kraj: place.country, dzien, strefa: place.timezone, minC: data.daily.temperature_2m_min[0], maxC: data.daily.temperature_2m_max[0], opadMm: data.daily.precipitation_sum[0], kodWMO: data.daily.weather_code[0], sourceUrl: "https://open-meteo.com/" };
  }, options);
}

export async function fetchExchangeRate({ waluta, kwota, kierunek }, options = {}) {
  return fromSource(async context => {
    const code = waluta.toUpperCase();
    if (code === "PLN") return { waluta: code, kursPLN: 1, kwota, wynik: kwota, kierunek };
    let raw = await getJson(`https://api.nbp.pl/api/exchangerates/rates/a/${code}/?format=json`, context);
    if (!raw) raw = await getJson(`https://api.nbp.pl/api/exchangerates/rates/b/${code}/?format=json`, context);
    if (!raw) return fail("Nie znaleziono kursu tej waluty w tabelach A i B NBP. Sprawdź trzyliterowy kod waluty.");
    const data = z.object({ code: z.string(), rates: z.array(z.object({ effectiveDate: date, mid: number.positive() })).min(1) }).parse(raw);
    const rate = data.rates[0];
    return { waluta: data.code, kursPLN: rate.mid, dataKursu: rate.effectiveDate, kwota, kierunek, wynik: Math.round((kierunek === "do_PLN" ? kwota * rate.mid : kwota / rate.mid) * 100) / 100, sourceUrl: "https://api.nbp.pl/" };
  }, options);
}

// Parser tylko pól kanału Google News RSS 2.0. Nie wykonuje HTML ani encji zewnętrznych.
function rssField(item, name) {
  const raw = item.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"))?.[1] ?? "";
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>|&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, cdata, entity) => {
    if (cdata !== undefined) return cdata;
    if (!entity.startsWith("#")) return entities[entity.toLowerCase()];
    const value = entity.toLowerCase().startsWith("#x") ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : "";
  }).trim();
}

/**
 * @param {{signal?: AbortSignal, fetcher?: typeof fetch, now?: Date}} [options]
 * @returns {Promise<{topic: string, articles: Array<{title: string, source: string, publishedAt: string, link: string}>}>}
 */
export async function fetchNews({ signal, fetcher = fetch, now = new Date() } = {}) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${BRIEFING_NEWS_TOPIC} when:7d`)}&hl=pl&gl=PL&ceid=PL:pl`;
  return fromSource(async context => {
    const response = await context.fetcher(url, { signal: context.signal, cache: "no-store", headers: { Accept: "application/rss+xml, application/xml, text/xml" } });
    if (!response.ok) throw new Error("Kanał wiadomości nie odpowiada.");
    const xml = await response.text();
    if (xml.length > 2_000_000 || !/<rss\b/i.test(xml) || !/<channel\b/i.test(xml) || !/<\/channel>\s*<\/rss>\s*$/i.test(xml)) throw new Error("Nieprawidłowy kanał wiadomości.");
    const articles = [];
    const seen = new Set();
    for (const [item] of xml.matchAll(/<item\b[^>]*>[\s\S]*?<\/item>/gi)) {
      const title = rssField(item, "title").replace(/\s+/g, " ");
      const source = rssField(item, "source").replace(/\s+/g, " ");
      const published = Date.parse(rssField(item, "pubDate"));
      const link = rssField(item, "link");
      let parsed;
      try { parsed = new URL(link); } catch { continue; }
      if (!title || !source || !Number.isFinite(published) || published < now.getTime() - 7 * 86400000 || published > now.getTime() || !["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password || /\s/.test(link) || seen.has(link)) continue;
      seen.add(link);
      articles.push({ title, source, publishedAt: new Date(published).toISOString(), link });
    }
    articles.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    return { topic: BRIEFING_NEWS_TOPIC, articles: articles.slice(0, 3) };
  }, { signal, fetcher });
}
