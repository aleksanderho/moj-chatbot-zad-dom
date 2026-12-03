import type { BriefingResult, BriefingTrigger } from "./briefings.ts";
import { formatBriefingTime } from "./briefing-time.ts";

const headers = { "Cache-Control": "private, no-store" };

export function briefingResponse({ briefing, alreadyExists, modelInvoked }: BriefingResult) {
  const summary = { trigger_type: briefing.trigger_type, status: briefing.status, time: formatBriefingTime(briefing.created_at) };
  const event = briefing.trigger_type === "webhook" && briefing.sources && "event_id" in briefing.sources;
  const inProgress = Boolean(event && briefing.status === "w trakcie");
  const modelInfo = modelInvoked === undefined ? {} : { modelInvoked };
  const message = inProgress ? "Zdarzenie jest już przetwarzane. Nie uruchomiono modelu ponownie. Odśwież historię za chwilę."
    : alreadyExists ? (event ? "Zdarzenie już obsłużone. Zwrócono zapisany wynik bez wywołania modelu i bez nowego wpisu." : "Briefing cron na dzisiaj już istnieje. Nie utworzono drugiego.")
    : "Briefing został zapisany.";
  // Vercel nie zapisuje automatycznie całej odpowiedzi HTTP w logach funkcji.
  // Logujemy tylko krótkie metadane; bez treści, danych źródłowych i sekretów.
  console.info("[briefing]", JSON.stringify({ ...summary, alreadyExists, ...modelInfo }));
  return Response.json({
    summary, alreadyExists, inProgress, ...modelInfo, message,
    briefing,
    ...(!alreadyExists && briefing.status === "błąd" ? { error: briefing.content } : {}),
  }, { status: inProgress ? 202 : !alreadyExists && briefing.status === "błąd" ? 502 : 200, headers });
}

export function briefingErrorResponse(error: string, status: number, trigger: BriefingTrigger) {
  const summary = { trigger_type: trigger, status: "błąd", time: formatBriefingTime(new Date()) };
  console.info("[briefing]", JSON.stringify({ ...summary, saved: false }));
  return Response.json({ summary, error }, { status, headers });
}
