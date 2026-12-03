import { BriefingError, createMorningBriefing } from "../../../../lib/briefings.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret?.trim()) return Response.json({ error: "Brak zmiennej WEBHOOK_SECRET." }, { status: 401, headers });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Brak dostępu: nieprawidłowy nagłówek Authorization." }, { status: 401, headers });
  }
  try {
    const briefing = await createMorningBriefing("webhook", request.signal);
    return Response.json({ briefing, ...(briefing.status === "błąd" ? { error: briefing.content } : {}) }, { status: briefing.status === "błąd" ? 502 : 200, headers });
  } catch (error) {
    return Response.json({ error: error instanceof BriefingError ? error.message : "Nie udało się przygotować briefingu. Sprawdź konfigurację serwera." }, { status: error instanceof BriefingError ? error.status : 500, headers });
  }
}
