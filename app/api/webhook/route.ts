import { BriefingError, createEventBriefing } from "../../../lib/briefings.ts";
import { briefingResponse, briefingErrorResponse } from "../../../lib/briefing-response.ts";
import { webhookEventSchema } from "../../../lib/webhook-event.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret?.trim()) return Response.json({ error: "Brak zmiennej WEBHOOK_SECRET." }, { status: 401, headers });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Brak dostępu: nieprawidłowy nagłówek Authorization." }, { status: 401, headers });
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return Response.json({ error: "Nieprawidłowy JSON. Prześlij obiekt z polami event_id, type i data." }, { status: 400, headers }); }
  const parsed = webhookEventSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Nieprawidłowe zdarzenie: event_id i type muszą być niepustym tekstem, a data obiektem JSON (nie tablicą ani null)." }, { status: 400, headers });
  }

  try {
    return briefingResponse(await createEventBriefing(parsed.data, request.signal));
  } catch (error) {
    return briefingErrorResponse(error instanceof BriefingError ? error.message : "Nie udało się obsłużyć zdarzenia. Sprawdź konfigurację serwera.", error instanceof BriefingError ? error.status : 500, "webhook");
  }
}
