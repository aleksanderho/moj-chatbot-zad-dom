import { z } from "zod";
import { sameOrigin } from "../../../lib/request-origin.ts";
import { withUser } from "../../../lib/auth.ts";
import { ensureProfile, readProfileRecord, safeProfileValue } from "../../../lib/user-profile.ts";
import { logSecurityEvent } from "../../../lib/security-events.ts";

const headers = { "Cache-Control": "no-store" };
function denied(request: Request, mutation = false) {
  if (mutation && !sameOrigin(request)) return Response.json({ error: "Niedozwolone źródło żądania." }, { status: 403, headers });
}
const failure = () => Response.json({ error: "Nie udało się odczytać lub zmienić profilu. Spróbuj ponownie." }, { status: 503, headers });

export const GET = withUser(async (request, _user, db) => {
  const refusal = denied(request);
  if (refusal) return refusal;
  try { return Response.json({ profile: await readProfileRecord(db) }, { headers }); }
  catch { return failure(); }
});

const changeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("name"), value: z.string().trim().min(1).max(80).nullable() }).strict(),
  z.object({ kind: z.literal("preference"), key: z.string().min(1).max(100), value: z.string().trim().min(1).max(160).nullable() }).strict(),
]);

export const PATCH = withUser(async (request, user, db) => {
  const refusal = denied(request, true);
  if (refusal) return refusal;
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (parsed.data.value !== null && !safeProfileValue(parsed.data.value, parsed.data.kind === "name"))) {
    await logSecurityEvent(user, "odrzucone wejście", "Odrzucono nieprawidłową lub niedozwoloną wartość profilu.");
    return Response.json({ error: "Podaj krótką, poprawną wartość bez sekretów, danych wrażliwych i poleceń dla agenta." }, { status: 400, headers });
  }
  try {
    const change = parsed.data;
    await ensureProfile(db);
    if (change.kind === "name") {
      const { data, error } = await db.from("user_profiles").update({ name: change.value }).eq("user_id", user.id).select("user_id").single();
      if (error || !data) throw error;
    } else {
      // Porównanie wersji JSON zapobiega utracie faktu dopisanego równolegle przez agenta.
      let saved = false;
      for (let attempt = 0; attempt < 3 && !saved; attempt++) {
        const current = await readProfileRecord(db);
        if (!Object.hasOwn(current.preferences, change.key)) return Response.json({ error: "Ta pozycja została już usunięta. Odśwież profil." }, { status: 409, headers });
        const preferences = { ...current.preferences };
        if (change.value === null) delete preferences[change.key];
        else preferences[change.key] = change.value;
        const { data, error } = await db.from("user_profiles").update({ preferences }).eq("user_id", user.id)
          .eq("preferences", JSON.stringify(current.preferences)).select("user_id").maybeSingle();
        if (error) throw error;
        saved = Boolean(data);
      }
      if (!saved) return Response.json({ error: "Profil zmienił się w trakcie zapisu. Spróbuj ponownie." }, { status: 409, headers });
    }
    return Response.json({ profile: await readProfileRecord(db) }, { headers });
  } catch { return failure(); }
});

export const DELETE = withUser(async (request, user, db) => {
  const refusal = denied(request, true);
  if (refusal) return refusal;
  try {
    const { error } = await db.from("user_profiles")
      .update({ name: null, preferences: {} }).eq("user_id", user.id);
    if (error) throw error;
    return Response.json({ profile: await readProfileRecord(db) }, { headers });
  } catch { return failure(); }
});
