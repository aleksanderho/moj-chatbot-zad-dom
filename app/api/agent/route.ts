import { z } from "zod";
import { sameOrigin } from "../../../lib/request-origin.ts";
import { withUser } from "../../../lib/auth.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import { handleChat } from "../chat/chat-handler.ts";
import { handleAnalyze } from "../analyze/analyze-handler.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const modeSchema = z.object({ mode: z.enum(["chat", "analyze"]) });
const headers = { "Cache-Control": "no-store" };

export const POST = withUser(async (request: Request) => {
  const limited = await checkRateLimit(request, "/api/agent (rozmowa/analiza)");
  if (limited) return limited;
  // Authenticate before reading the body, checking configuration or calling any service.
  if (!sameOrigin(request)) return Response.json({ error: { code: "origin", message: "Niedozwolone źródło żądania." } }, { status: 403, headers });
  const body = await request.json().catch(() => null);
  const parsed = modeSchema.safeParse(body);
  if (!parsed.success) return Response.json({ error: { code: "invalid_mode", message: "Wybierz tryb chat lub analyze." } }, { status: 400, headers });
  if (parsed.data.mode === "chat") return handleChat(request, body);
  const { mode: _mode, ...input } = body;
  return handleAnalyze(request, input);
});
