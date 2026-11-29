import { sameOrigin } from "../../../lib/request-origin.ts";
import { withUser } from "../../../lib/auth.ts";
import { getConversation, latestConversation, listConversations, storageError } from "../../../lib/chat-store.ts";
import { z } from "zod";

export const runtime = "nodejs";

export const DELETE = withUser(async (request, _user, db) => {
  const headers = { "Cache-Control": "no-store" };
  if (!sameOrigin(request)) return Response.json({ error: "Niedozwolone źródło żądania." }, { status: 403, headers });
  const id = new URL(request.url).searchParams.get("id");
  if (!z.string().uuid().safeParse(id).success) return Response.json({ error: "Nieprawidłowy identyfikator rozmowy." }, { status: 400, headers });
  try {
    // RLS checks ownership; the existing FK cascades deletion to messages.
    const { data, error } = await db.from("conversations").delete().eq("id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ error: "Nie znaleziono rozmowy." }, { status: 404, headers });
    return new Response(null, { status: 204, headers });
  } catch {
    return Response.json({ error: "Nie udało się usunąć rozmowy. Spróbuj ponownie." }, { status: 503, headers });
  }
});

export const GET = withUser(async (request, _user, db) => {
  const headers = { "Cache-Control": "no-store" };
  const query = new URL(request.url).searchParams;
  const id = query.get("id");
  if (id !== null && !z.string().uuid().safeParse(id).success) return Response.json({ error: "Nieprawidłowy identyfikator rozmowy." }, { status: 400, headers });
  try {
    if (query.get("list") === "1") return Response.json({ conversations: await listConversations(db) }, { headers });
    const conversation = id ? await getConversation(db, id) : await latestConversation(db);
    if (id && !conversation) return Response.json({ error: "Nie znaleziono rozmowy." }, { status: 404, headers });
    return Response.json({ conversation }, { headers });
  } catch {
    return Response.json({ error: storageError }, { status: 503, headers });
  }
});
