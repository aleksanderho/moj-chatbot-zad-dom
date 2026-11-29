import test from "node:test";
import assert from "node:assert/strict";
import { mockAuth, issueSession, testUser, otherUser } from "./auth-fixtures.mjs";
import { createUserDataService } from "./fixtures/user-data.mjs";
import { POST } from "../app/api/agent/route.ts";
import { GET, DELETE } from "../app/api/conversations/route.ts";
import { authenticateRequest } from "../lib/auth.ts";
import { messageText, openConversation, saveTurn, loadMessages } from "../lib/chat-store.ts";

const request = (path, user = testUser, method = "GET", body) => new Request(`http://localhost${path}`, {
  method, headers: { cookie: `sb-auth-test-auth-token=${issueSession(undefined, user)}; chat_owner=${"a".repeat(64)}`, "content-type": "application/json" },
  ...(body ? { body: JSON.stringify(body) } : {}),
});

test("RLS: zapis user_id przez bazę, dwa konta, ponowienie, odmowa cudzej rozmowy i usuwanie", async () => {
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  const original = globalThis.fetch;
  let failSave = false, modelCalls = 0;
  const db = createUserDataService({ beforeWrite: ({ table, method }) => table === "messages" && method === "POST" && failSave
    ? Response.json({ message: "Save failed" }, { status: 400 }) : null });
  globalThis.fetch = mockAuth(async (input, options) => {
    const stored = await db.fetch(input, options);
    if (stored) return stored;
    assert.equal(new URL(String(input)).hostname, "openrouter.ai");
    modelCalls++;
    const chunk = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "reply", object: "chat.completion.chunk", model: "test/model", created: 1, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    return new Response(chunk({ role: "assistant", content: "Dzień dobry!" }) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  });
  const first = "00000000-0000-4000-8000-000000000001", second = "00000000-0000-4000-8000-000000000002";
  const send = (conversationId, user = testUser, id = "u1") => POST(request("/api/agent", user, "POST", {
    mode: "chat", conversationId, user_id: otherUser.id,
    messages: [{ id, role: "user", parts: [{ type: "text", text: "Cześć" }] }],
  }));
  try {
    assert.equal((await GET(new Request("http://localhost/api/conversations"))).status, 401);
    assert.equal(db.requests.length, 0);
    const response = await send(first);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /reply-u1/);
    assert.equal(db.tables.conversations[0].user_id, testUser.id);
    assert.equal(db.tables.messages.length, 2);
    assert.ok(db.tables.messages.every(row => row.user_id === testUser.id && Array.isArray(row.knowledge_sources)));
    assert.doesNotMatch(response.headers.get("set-cookie") ?? "", /chat_owner/);
    const restored = (await (await GET(request("/api/conversations"))).json()).conversation;
    assert.deepEqual(restored.messages.map(message => message.parts[0].text), ["Cześć", "Dzień dobry!"]);
    await (await send(first)).text();
    assert.equal(db.tables.messages.length, 2);
    assert.equal(modelCalls, 1);
    assert.equal((await GET(request(`/api/conversations?id=${first}`, otherUser))).status, 404);
    assert.deepEqual((await (await GET(request("/api/conversations?list=1", otherUser))).json()).conversations, []);
    const denied = await send(first, otherUser);
    assert.equal(denied.status, 404);
    assert.equal(await denied.text(), "Nie znaleziono rozmowy.");
    assert.equal((await DELETE(request(`/api/conversations?id=${first}`, otherUser, "DELETE"))).status, 404);
    assert.equal(modelCalls, 1, "Cudzy identyfikator nie może wywołać modelu");
    await (await send(second, otherUser)).text();
    assert.equal(db.tables.conversations[1].user_id, otherUser.id);
    assert.equal((await (await GET(request("/api/conversations", otherUser))).json()).conversation.id, second);
    assert.deepEqual((await (await GET(request("/api/conversations?list=1"))).json()).conversations.map(row => row.id), [first]);
    failSave = true;
    assert.match(await (await send(first, testUser, "u2")).text(), /Nie udało się odczytać lub zapisać rozmowy/);
    assert.equal(db.tables.messages.length, 4);
    assert.equal((await DELETE(request(`/api/conversations?id=${first}`, testUser, "DELETE"))).status, 204);
    assert.equal(db.tables.conversations.length, 1);
    assert.ok(db.tables.messages.every(row => row.user_id === otherUser.id));
    assert.equal(messageText({ id: "image", role: "assistant", parts: [{ type: "file", mediaType: "image/png", url: "data:image/png;base64,SECRET" }] }), "[obraz]");
  } finally { globalThis.fetch = original; }
});

test("zapis kopii źródeł jest atomowy z odpowiedzią i używa sesji także po odświeżeniu", async () => {
  const original = globalThis.fetch;
  const db = createUserDataService();
  globalThis.fetch = mockAuth(async (input, options) => db.fetch(input, options));
  const source = { sourceId: "source-0", title: "Cennik", content: "Dokładny tekst.", similarity: 0.6789 };
  try {
    const { supabase } = await authenticateRequest(new Request("http://localhost/api/agent", { headers: { cookie: `sb-auth-test-auth-token=${issueSession(1)}` } }));
    await openConversation(supabase, "conversation", "Cena?");
    await saveTurn(supabase, "conversation", { id: "u1", role: "user", parts: [{ type: "text", text: "Cena?" }] }, { id: "a", role: "assistant", parts: [
      { type: "tool-searchKnowledge", toolCallId: "s", state: "output-available", input: {}, output: { ok: true, fragments: [source] } },
      { type: "text", text: "Odpowiedź [[kb:source-0]]" },
    ] });
    const writes = db.requests.filter(row => row.table === "messages" && row.method === "POST");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.length, 2);
    assert.equal(writes[0].userId, testUser.id);
    assert.deepEqual((await loadMessages(supabase, "conversation"))[1].metadata.knowledgeSources, [source]);
  } finally { globalThis.fetch = original; }
});
