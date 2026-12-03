import { loadEnvFile } from "node:process";
import { formatBriefingSources } from "../lib/briefing-content.ts";
import { formatBriefingTime } from "../lib/briefing-time.ts";

function productionUrl() {
  const value = process.env.APP_URL?.trim();
  if (!value) throw new Error("Brak zmiennej APP_URL. Dopisz w .env.local adres produkcyjnej aplikacji, np. APP_URL=https://twoja-aplikacja.vercel.app.");
  let url;
  try { url = new URL(value); }
  catch { throw new Error("Nieprawidłowy APP_URL. Podaj pełny adres aplikacji zaczynający się od https://."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Nieprawidłowy APP_URL. Podaj sam adres https:// aplikacji, bez loginu, hasła, ścieżki, parametrów i fragmentu.");
  }
  return url.origin;
}

async function main() {
  try { loadEnvFile(new URL("../.env.local", import.meta.url)); }
  catch { throw new Error("Nie udało się wczytać pliku .env.local. Sprawdź, czy istnieje w katalogu projektu."); }
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) throw new Error("Brak zmiennej CRON_SECRET w konfiguracji.");
  const production = process.argv.includes("--prod");
  const baseUrl = production ? productionUrl() : "http://localhost:3000";
  let response;
  try {
    response = await fetch(`${baseUrl}/api/cron/morning`, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` },
      redirect: "error",
      signal: AbortSignal.timeout(65000),
    });
  } catch {
    throw new Error(production
      ? "Nie udało się wywołać aplikacji z APP_URL. Sprawdź adres, dostępność wdrożenia i czy adres nie przekierowuje. Serwer mógł też przekroczyć czas odpowiedzi."
      : "Serwer http://localhost:3000 nie odpowiada lub nie zwrócił odpowiedzi na czas. Uruchom npm run dev i spróbuj ponownie.");
  }
  console.log(`Status odpowiedzi: ${response.status}`);
  const result = await response.json().catch(() => null);
  if (!response.ok && !result?.briefing) throw new Error(typeof result?.error === "string" ? result.error : "Endpoint zwrócił błąd bez czytelnego opisu.");
  if (typeof result?.briefing?.content !== "string") throw new Error("Odpowiedź serwera nie zawiera treści briefingu.");
  if (result.briefing.status) console.log(`Status briefingu: ${result.briefing.status}`);
  if (result.briefing.trigger_type) console.log(`Wyzwalacz: ${result.briefing.trigger_type}`);
  if (result.summary?.time) console.log(`Godzina: ${result.summary.time}`);
  else if (result.briefing.created_at) console.log(`Godzina: ${formatBriefingTime(result.briefing.created_at)}`);
  if (result.alreadyExists) console.log(result.message);
  console.log(result.briefing.content);
  if (result.briefing.sources?.schemaVersion === 2) console.log(`\nDane źródłowe\n${formatBriefingSources(result.briefing.sources)}`);
  if (!response.ok || result.briefing.status === "błąd") process.exitCode = 1;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
