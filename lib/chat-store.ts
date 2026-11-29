import { knowledgeSources, parseKnowledgeSources } from "../app/knowledge-sources.ts";
import "server-only";
import type { UIMessage } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";

export const storageError = "Nie udało się odczytać lub zapisać rozmowy. Spróbuj ponownie.";
export class ConversationNotFoundError extends Error {
  constructor() { super("Nie znaleziono rozmowy."); }
}

export function messageText(message: UIMessage): string {
  return message.parts.map(part => {
    if (part.type === "text") return part.text.replace(/data:image\/[^\s)]+/g, "[obraz]");
    if (part.type === "file") return "[obraz]";
    if (part.type === "tool-generujObraz" && "output" in part &&
      (part.output as { ok?: boolean } | undefined)?.ok) return "[obraz]";
    return "";
  }).filter(Boolean).join("\n");
}

// Only pass the request-scoped client authenticated with the user's cookies.
// RLS scopes every query; user_id is assigned by the database default auth.uid().
export async function openConversation(db: SupabaseClient, id: string, title: string) {
  const { data, error } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
  if (error) throw new Error(storageError);
  if (data) {
    return;
  }
  const { error: inserted } = await db.from("conversations").insert({ id, title: title.slice(0, 100) || "Nowa rozmowa" });
  if (inserted) {
    // Równoległe ponowienie pierwszego żądania może już utworzyć rozmowę.
    const { data: existing, error: lookup } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
    if (lookup) throw new Error(storageError);
    // Konflikt klucza, którego RLS nie pozwala odczytać: żadnych danych ani modelu.
    if (!existing && inserted.code === "23505") throw new ConversationNotFoundError();
    if (!existing) throw new Error(storageError);
  }
}

export async function loadMessages(db: SupabaseClient, id: string): Promise<UIMessage[]> {
  const result: UIMessage[] = [];
  // PostgREST ogranicza liczbę wierszy; pobieraj też dłuższe rozmowy.
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from("messages")
      .select("id,role,content,knowledge_sources").eq("conversation_id", id)
      .order("position", { ascending: true }).range(offset, offset + 499);
    if (error) throw new Error(storageError);
    for (const row of data ?? []) {
      if (row.role !== "user" && row.role !== "assistant") throw new Error(storageError);
      result.push({ id: row.id.startsWith(`${id}:`) ? row.id.slice(id.length + 1) : row.id,
        role: row.role, parts: [{ type: "text", text: row.content }],
        ...(row.role === "assistant" ? { metadata: { knowledgeSources: parseKnowledgeSources(row.knowledge_sources ?? []) } } : {}) });
    }
    if (!data || data.length < 500) return result;
  }
}

export async function latestConversation(db: SupabaseClient) {
  const { data, error } = await db.from("conversations").select("id,title")
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(storageError);
  return data ? { ...data, messages: await loadMessages(db, data.id) } : null;
}

export async function getConversation(db: SupabaseClient, id: string) {
  const { data, error } = await db.from("conversations").select("id,title")
    .eq("id", id).maybeSingle();
  if (error) throw new Error(storageError);
  return data ? { ...data, messages: await loadMessages(db, data.id) } : null;
}

export async function listConversations(db: SupabaseClient) {
  const result: { id: string; title: string; created_at: string; messageCount: number }[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from("conversations")
      .select("id,title,created_at,messages(count)")
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + 499);
    if (error) throw new Error(storageError);
    for (const row of data ?? []) result.push({
      id: row.id, title: row.title, created_at: row.created_at,
      messageCount: row.messages[0]?.count ?? 0,
    });
    if (!data || data.length < 500) return result;
  }
}

export async function saveTurn(db: SupabaseClient, id: string, user: UIMessage, assistant: UIMessage) {
  // Jeden atomowy INSERT obu wierszy. Stałe klucze chronią także przed ponowieniem żądania.
  const { error } = await db.from("messages").upsert([
    { id: `${id}:${user.id}`, conversation_id: id, role: "user", content: messageText(user), knowledge_sources: [] },
    { id: `${id}:reply-${user.id}`, conversation_id: id, role: "assistant", content: messageText(assistant), knowledge_sources: knowledgeSources(assistant.parts) },
  ], { onConflict: "id", ignoreDuplicates: true, defaultToNull: false });
  if (error) throw new Error(storageError);
}


