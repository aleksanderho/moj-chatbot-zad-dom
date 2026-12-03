import { loadEnvFile } from "node:process";
import { randomUUID } from "node:crypto";
import { formatBriefingTime } from "../lib/briefing-time.ts";

const event = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

async function main() {
  const mode = process.argv[2];
  if (process.argv.length > 3 || (mode && !["--bad-secret", "--bad-data", "--repeat"].includes(mode))) {
    throw new Error("Nieznany tryb testu. Użyj webhook:test, webhook:test:bad-secret, webhook:test:bad-data lub webhook:test:repeat.");
  }
  const expectedStatus = mode === "--bad-secret" ? 401 : mode === "--bad-data" ? 400 : null;
  try { loadEnvFile(new URL("../.env.local", import.meta.url)); }
  catch { throw new Error("Nie udało się wczytać pliku .env.local. Sprawdź, czy istnieje w katalogu projektu."); }
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret?.trim()) throw new Error("Brak zmiennej WEBHOOK_SECRET w konfiguracji.");
  // Celowo inna wartość niż skonfigurowana; prawdziwego sekretu nie wypisujemy.
  const sentSecret = mode === "--bad-secret"
    ? (secret === "invalid-webhook-test" ? "another-invalid-webhook-test" : "invalid-webhook-test") : secret;
  const payload = mode === "--bad-data" ? { event_id: event.event_id, data: event.data }
    : mode === "--repeat" ? { ...event, event_id: `evt-repeat-${randomUUID()}` } : event;
  let firstBriefing;
  console.log(`event_id: ${payload.event_id}`);
  for (let attempt = 1; attempt <= (mode === "--repeat" ? 2 : 1); attempt++) {
    if (mode === "--repeat") console.log(`\nPróba ${attempt}/2 — to samo zdarzenie`);
    let response;
    try {
      response = await fetch("http://localhost:3000/api/webhook", {
        method: "POST",
        headers: { Authorization: `Bearer ${sentSecret}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(65000),
      });
    } catch {
      throw new Error("Serwer http://localhost:3000 nie odpowiada lub nie zwrócił odpowiedzi na czas. Uruchom npm run dev i spróbuj ponownie.");
    }
    console.log(`Status odpowiedzi: ${response.status}`);
    const result = await response.json().catch(() => null);
    if (expectedStatus !== null) {
      if (response.status !== expectedStatus) throw new Error(`Test nie przeszedł: oczekiwano HTTP ${expectedStatus}, otrzymano HTTP ${response.status}. Sprawdź konfigurację i odpowiedź endpointu.`);
      if (typeof result?.error === "string") console.log(result.error);
      console.log(`Test przeszedł: żądanie ${mode === "--bad-secret" ? "z błędnym sekretem" : "bez pola type"} zostało odrzucone.`);
      return;
    }
    if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Endpoint zwrócił błąd bez czytelnego opisu.");
    if (typeof result?.briefing?.content !== "string") throw new Error("Odpowiedź serwera nie zawiera treści notatki.");
    console.log(`ID wpisu: ${result.briefing.id}`);
    console.log(`Powtórzenie: ${result.alreadyExists ? "tak" : "nie"}`);
    if (typeof result.modelInvoked === "boolean") console.log(`Model wywołany w tej próbie: ${result.modelInvoked ? "tak" : "nie"}`);
    if (result.message) console.log(result.message);
    console.log(`Status notatki: ${result.briefing.status}`);
    console.log(`Wyzwalacz: ${result.briefing.trigger_type}`);
    console.log(`Godzina: ${formatBriefingTime(result.briefing.created_at)}`);
    if (mode !== "--repeat") console.log(result.briefing.content);
    if (result.briefing.status === "błąd") throw new Error("Zwrócono zapisany błąd obsługi zdarzenia. Model nie jest automatycznie ponawiany dla tego event_id.");
    if (mode === "--repeat") {
      if (response.status !== 200 || result.briefing.status !== "ok") throw new Error("Test powtórzenia wymaga zakończonej notatki ze statusem ok.");
      if (attempt === 1) {
        if (result.alreadyExists !== false || result.modelInvoked !== true) throw new Error("Pierwsza próba nie potwierdziła utworzenia nowej notatki. Sprawdź wersję serwera.");
        firstBriefing = result.briefing;
      } else {
        if (result.alreadyExists !== true || result.modelInvoked !== false || result.briefing.id !== firstBriefing.id || result.briefing.created_at !== firstBriefing.created_at || result.briefing.content !== firstBriefing.content) {
          throw new Error("Test nie przeszedł: drugie wywołanie nie zwróciło tego samego wyniku z pominięciem modelu.");
        }
        console.log("\nTest przeszedł: dwa wywołania, ten sam wpis; drugie bez modelu i bez nowego zapisu.");
      }
    }
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
