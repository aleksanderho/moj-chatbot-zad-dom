import { BriefingError, createMorningBriefing } from "../../../../lib/briefings.ts";
import { briefingResponse, briefingErrorResponse } from "../../../../lib/briefing-response.ts";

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
    return briefingResponse(await createMorningBriefing("webhook", request.signal));
  } catch (error) {
    return briefingErrorResponse(error instanceof BriefingError ? error.message : "Nie udało się przygotować briefingu. Sprawdź konfigurację serwera.", error instanceof BriefingError ? error.status : 500, "webhook");
  }
}
