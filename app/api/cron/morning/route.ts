import { BriefingError, createMorningBriefing } from "../../../../lib/briefings.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
// Next: route-handlers.md + caching-without-cache-components.md, opcja dynamic.
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return Response.json({ error: "Brak zmiennej CRON_SECRET." }, { status: 401, headers });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Brak dostępu: nieprawidłowy nagłówek Authorization." }, { status: 401, headers });
  }
  try {
    // Nagłówek opisuje wyzwalacz, ale nigdy nie zastępuje sprawdzenia sekretu.
    const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
    const briefing = await createMorningBriefing(trigger, request.signal);
    return Response.json({ briefing, ...(briefing.status === "błąd" ? { error: briefing.content } : {}) }, { status: briefing.status === "błąd" ? 502 : 200, headers });
  } catch (error) {
    return Response.json({ error: error instanceof BriefingError ? error.message : "Nie udało się przygotować briefingu. Sprawdź konfigurację serwera." }, { status: error instanceof BriefingError ? error.status : 500, headers });
  }
}
