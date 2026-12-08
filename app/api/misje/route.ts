import { z } from "zod";
import { withUser } from "../../../lib/auth.ts";
import { checkRateLimit, UsageLimitError } from "../../../lib/rate-limit.ts";
import { sameOrigin } from "../../../lib/request-origin.ts";
import { getMission, missionInputSchema } from "../../../lib/missions.ts";
import { MissionError, runMission } from "./run-mission.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const requestSchema = z.strictObject({ missionId: z.string().min(1).max(100), input: z.record(z.string(), z.string()) });

export const POST = withUser(async (request: Request) => {
  const limited = await checkRateLimit(request, "/api/misje");
  if (limited) return limited;
  if (!sameOrigin(request)) return Response.json({ error: "Niedozwolone źródło żądania." }, { status: 403, headers });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Wybierz misję i wypełnij jej formularz." }, { status: 400, headers });
  const mission = getMission(parsed.data.missionId);
  if (!mission) return Response.json({ error: "Nie znaleziono wybranej misji." }, { status: 400, headers });
  const input = missionInputSchema(mission).safeParse(parsed.data.input);
  if (!input.success) return Response.json({ error: input.error.issues.find(issue => issue.code === "custom")?.message ?? "Sprawdź, czy wszystkie pola formularza zostały prawidłowo wypełnione." }, { status: 400, headers });
  if (!process.env.OPENROUTER_API_KEY?.trim() || !process.env.OPENROUTER_MODEL?.trim()) return Response.json({ error: "Brak konfiguracji modelu na serwerze. Uzupełnij konfigurację OpenRouter." }, { status: 503, headers });
  try {
    const result = await runMission(mission, input.data, request.signal);
    return Response.json({ result }, { headers });
  } catch (error) {
    if (error instanceof UsageLimitError) return error.response;
    return Response.json({ error: error instanceof MissionError ? error.message : "Nie udało się wykonać misji. Spróbuj ponownie." }, { status: error instanceof MissionError ? error.status : 500, headers });
  }
});
