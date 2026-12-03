import { BriefingError, createMorningBriefing } from "../../../../lib/briefings.ts";
import { briefingResponse, briefingErrorResponse } from "../../../../lib/briefing-response.ts";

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
  // Nagłówek opisuje wyzwalacz, ale nigdy nie zastępuje sprawdzenia sekretu.
  const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  try {
    return briefingResponse(await createMorningBriefing(trigger, request.signal));
  } catch (error) {
    return briefingErrorResponse(error instanceof BriefingError ? error.message : "Nie udało się przygotować briefingu. Sprawdź konfigurację serwera.", error instanceof BriefingError ? error.status : 500, trigger);
  }
}
