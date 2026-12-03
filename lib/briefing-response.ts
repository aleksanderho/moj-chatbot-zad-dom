import type { BriefingResult, BriefingTrigger } from "./briefings.ts";
import { formatBriefingTime } from "./briefing-time.ts";

const headers = { "Cache-Control": "private, no-store" };

export function briefingResponse({ briefing, alreadyExists }: BriefingResult) {
  const summary = { trigger_type: briefing.trigger_type, status: briefing.status, time: formatBriefingTime(briefing.created_at) };
  // Vercel nie zapisuje automatycznie całej odpowiedzi HTTP w logach funkcji.
  // Logujemy tylko krótkie metadane; bez treści, danych źródłowych i sekretów.
  console.info("[briefing]", JSON.stringify({ ...summary, alreadyExists }));
  return Response.json({
    summary, alreadyExists,
    message: alreadyExists ? "Briefing cron na dzisiaj już istnieje. Nie utworzono drugiego." : "Briefing został zapisany.",
    briefing,
    ...(!alreadyExists && briefing.status === "błąd" ? { error: briefing.content } : {}),
  }, { status: !alreadyExists && briefing.status === "błąd" ? 502 : 200, headers });
}

export function briefingErrorResponse(error: string, status: number, trigger: BriefingTrigger) {
  const summary = { trigger_type: trigger, status: "błąd", time: formatBriefingTime(new Date()) };
  console.info("[briefing]", JSON.stringify({ ...summary, saved: false }));
  return Response.json({ summary, error }, { status, headers });
}
