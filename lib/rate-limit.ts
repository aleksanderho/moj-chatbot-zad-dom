import "server-only";
import { z } from "zod";
import { authenticateRequest } from "./auth.ts";
import { getSupabase } from "./supabase.ts";
import { isAdmin } from "./admin.ts";

const resultSchema = z.discriminatedUnion("allowed", [
  z.object({ allowed: z.literal(true), usage_id: z.string().regex(/^\d+$/), retry_after_seconds: z.number().int().nonnegative() }),
  z.object({ allowed: z.literal(false), kind: z.enum(["limit godzinowy", "limit dzienny"]), retry_after_seconds: z.number().int().positive(), resets_at: z.iso.datetime({ offset: true }) }),
]);
type Reservation = { response: Response | null; id?: string; claimed?: boolean };
const reservations = new WeakMap<Request, Promise<Reservation>>();
const headers = { "Cache-Control": "private, no-store" };

export function dailyTokenLimit() { return configuredLimit("DAILY_TOKEN_LIMIT", 10000); }
function configuredLimit(name: string, fallback: number) {
  const configured = process.env[name]?.trim();
  const limit = configured ? Number(configured) : fallback;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2147483647) throw new Error("Invalid limit");
  return limit;
}

export class UsageLimitError extends Error {
  response: Response;
  constructor(response: Response, message: string) { super(message); this.response = response; }
}

// The initial reservation also counts rejected input, as in the hourly guard.
export async function checkRateLimit(request: Request, endpoint: string, model = process.env.OPENROUTER_MODEL?.trim() || "unconfigured", separateInvocation = false): Promise<Response | null> {
  if (separateInvocation) return (await reserve(request, endpoint, model)).response;
  let pending = reservations.get(request);
  if (!pending) { pending = reserve(request, endpoint, model); reservations.set(request, pending); }
  return (await pending).response?.clone() ?? null;
}

// Claim the initial row once, including under parallel calls within one request.
// Subsequent SDK invocations get independent rows and both limit checks.
export async function startModelUsage(request: Request, endpoint: string, model: string) {
  const initial = await reservations.get(request);
  let reservation: Reservation;
  if (initial && !initial.claimed) {
    initial.claimed = true;
    if (initial.response) reservation = initial;
    else reservation = await reserve(request, endpoint, model, initial.id);
  } else reservation = await reserve(request, endpoint, model);
  if (reservation.response) {
    const body = await reservation.response.clone().json();
    throw new UsageLimitError(reservation.response, body.error);
  }
  const { user } = await authenticateRequest(request);
  if (!user || !reservation.id) throw new Error("Usage unavailable");
  return { id: reservation.id, userId: user.id };
}

async function reserve(request: Request, endpoint: string, model: string, existingId?: string): Promise<Reservation> {
  const { user } = await authenticateRequest(request);
  if (!user) return { response: Response.json({ error: "Sesja wygasła. Zaloguj się ponownie." }, { status: 401, headers }) };
  try {
    const { data, error } = await getSupabase().rpc("reserve_api_usage", {
      p_user_id: user.id, p_user_email: user.email, p_endpoint: endpoint, p_model: model,
      p_limit: configuredLimit("RATE_LIMIT_PER_HOUR", 50), p_daily_limit: dailyTokenLimit(),
      p_existing_id: existingId ?? null,
    }).abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(10000)]));
    if (error?.code === "PGRST202") {
      return { response: Response.json({
        error: isAdmin(user)
          ? "Baza danych wymaga aktualizacji limitów. W Supabase → SQL Editor uruchom plik supabase/migrations/20261208_tokens_security.sql, a następnie spróbuj ponownie."
          : "Usługa AI jest chwilowo niedostępna. Administrator musi zaktualizować bazę danych.",
      }, { status: 503, headers }) };
    }
    const parsed = resultSchema.safeParse(data);
    if (error || !parsed.success) throw new Error("Usage unavailable");
    if (parsed.data.allowed) return { response: null, id: parsed.data.usage_id };
    const { retry_after_seconds: seconds, kind, resets_at: resetsAt } = parsed.data;
    const reset = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "short" }).format(new Date(resetsAt));
    return { response: Response.json({
      error: kind === "limit dzienny"
        ? `Dzienny limit tokenów został wyczerpany. Odnowi się ${reset} (czas polski, Europe/Warsaw).`
        : `Osiągnięto limit wywołań. Spróbuj ponownie za ${Math.ceil(seconds / 60)} min.`,
      kind, resetsAt, retryAfterMinutes: Math.ceil(seconds / 60),
    }, { status: 429, headers: { ...headers, "Retry-After": String(seconds) } }) };
  } catch {
    return { response: Response.json({ error: "Nie udało się sprawdzić limitu wywołań. Proszę spróbować ponownie za chwilę." }, { status: 503, headers }) };
  }
}
