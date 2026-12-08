import { z } from "zod";
import { withUser } from "../../../lib/auth.ts";
import { checkRateLimit } from "../../../lib/rate-limit.ts";
import { sameOrigin } from "../../../lib/request-origin.ts";
import { MAX_BATCH_LENGTH, MAX_EMAIL_LENGTH, MAX_EMAILS } from "../../email-triage/schema.ts";
import { triageEmails } from "./triage.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const requestSchema = z.strictObject({ text: z.string().trim().min(1).max(MAX_BATCH_LENGTH) });

export const POST = withUser(async (request: Request) => {
  const limited = await checkRateLimit(request, "/api/email-triage");
  if (limited) return limited;
  // withUser verifies the session before body parsing, configuration or any model call.
  if (!sameOrigin(request)) return Response.json({ error: "Niedozwolone źródło żądania." }, { status: 403, headers });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Wklej treść maili. Całość może mieć najwyżej 200 100 znaków." }, { status: 400, headers });
  const emails = parsed.data.text.replace(/\r\n?/g, "\n").split(/^[ \t]*---[ \t]*$/m).map(email => email.trim()).filter(Boolean);
  if (!emails.length || emails.length > MAX_EMAILS) return Response.json({ error: "Wklej od 1 do 10 maili, oddzielając je linią z samymi trzema myślnikami (---)." }, { status: 400, headers });
  if (emails.some(email => email.length > MAX_EMAIL_LENGTH)) return Response.json({ error: "Jeden mail może mieć najwyżej 20 000 znaków. Skróć dłuższą wiadomość." }, { status: 400, headers });
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!apiKey || !model) return Response.json({ error: "Brak konfiguracji modelu na serwerze. Uzupełnij konfigurację OpenRouter." }, { status: 503, headers });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(55000)]);
  const results = await triageEmails(emails, { apiKey, model, signal, request });
  return Response.json({ results }, { headers });
});
