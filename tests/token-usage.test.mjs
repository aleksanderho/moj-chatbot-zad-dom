import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mockAuth, testUser, otherUser, cookieName, issueSession } from "./auth-fixtures.mjs";
import { createUsageService } from "./fixtures/api-usage.mjs";
import { createUserDataService } from "./fixtures/user-data.mjs";
import { POST as agent } from "../app/api/agent/route.ts";
import { POST as triage } from "../app/api/email-triage/route.ts";
import { triageResult, triageProviderResponse } from "./fixtures/email-triage-service.mjs";
import { loadSecurityDashboard } from "../lib/security-dashboard.ts";
import { checkRateLimit } from "../lib/rate-limit.ts";

const request = (body, path = "agent", user = testUser) => new Request(`http://localhost/api/${path}`, { method: "POST", headers: { cookie: `${cookieName}=${issueSession(undefined, user)}` }, body: JSON.stringify(body) });
const chat = text => ({ mode: "chat", conversationId: randomUUID(), messages: [{ id: randomUUID(), role: "user", parts: [{ type: "text", text }] }] });
const completion = (content, usage = { prompt_tokens: 123, completion_tokens: 45 }) => Response.json({ id: "test", model: "test/actual-model", created: 1, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens } });
function stream(delta, finish_reason, usage) {
  const chunk = (delta, finish_reason, usage) => `data: ${JSON.stringify({ id: "test", model: "test/actual-stream-model", created: 1, choices: [{ index: 0, delta, finish_reason }], ...(usage ? { usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens } } : {}) })}\n\n`;
  return new Response(chunk(delta, null) + chunk({}, finish_reason, usage) + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
}
process.env.OPENROUTER_API_KEY = "test-key";
process.env.OPENROUTER_MODEL = "test/model";
process.env.OPENROUTER_EMBEDDING_MODEL = "openai/text-embedding-3-small";

test("brak migracji: czytelna instrukcja dla administratora, odmowa przed modelem", async () => {
  const previous = globalThis.fetch;
  let paid = 0;
  globalThis.fetch = mockAuth(async () => { paid++; throw new Error("Nie wolno wywołać dostawcy"); }, {
    fetch: input => String(input).includes("/rpc/reserve_api_usage")
      ? Response.json({ code: "PGRST202", message: "private-schema-details" }, { status: 404 }) : null,
  });
  try {
    for (const [user, admin] of [[testUser, true], [{ ...otherUser, email: "zwykly@example.test" }, false]]) {
      const response = await agent(request(chat("Cześć"), "agent", user));
      assert.equal(response.status, 503);
      const { error } = await response.json();
      if (admin) assert.match(error, /SQL Editor.*20261208_tokens_security\.sql/);
      else { assert.match(error, /Administrator musi zaktualizować/); assert.doesNotMatch(error, /supabase\/migrations/); }
      assert.doesNotMatch(error, /private-schema-details/);
    }
    assert.equal(paid, 0);
  } finally { globalThis.fetch = previous; }
});

test("rozmowa: suma rzeczywistych tokenów dwóch kroków w jednym wierszu", async () => {
  const previous = globalThis.fetch, usage = createUsageService(), db = createUserDataService();
  let calls = 0;
  globalThis.fetch = mockAuth(async (input, options) => {
    const stored = await db.fetch(input, options); if (stored) return stored;
    calls++;
    if (calls === 1) return stream({ tool_calls: [{ index: 0, id: "calc", type: "function", function: { name: "kalkulator", arguments: JSON.stringify({ dzialanie: "dodaj", a: 2, b: 2 }) } }] }, "tool_calls", { prompt_tokens: 123, completion_tokens: 17 });
    return stream({ content: "Wynik to 4." }, "stop", { prompt_tokens: 234, completion_tokens: 28 });
  }, usage);
  try {
    const response = await agent(request(chat("Oblicz 2 plus 2.")));
    assert.equal(response.status, 200); assert.match(await response.text(), /Wynik to 4/);
    assert.equal(calls, 2); assert.equal(usage.rows.length, 1);
    assert.equal(usage.rows[0].input_tokens, 357); assert.equal(usage.rows[0].output_tokens, 45);
    assert.equal(usage.rows[0].model, "test/actual-stream-model");
  } finally { globalThis.fetch = previous; }
});

test("zablokowana i niepoprawna analiza nadal zapisuje tokeny, log bez treści", async () => {
  const previous = globalThis.fetch, usage = createUsageService();
  let content = "LABA-TEST-01 prywatna treść";
  globalThis.fetch = mockAuth(async input => String(input).endsWith("/models") ? Response.json({ data: [{ id: "test/model", supported_parameters: ["structured_outputs"] }] }) : completion(content), usage);
  try {
    for (const text of [content, '{"category":"wrong"}']) {
      content = text;
      const response = await agent(request({ mode: "analyze", message: "Prywatna wiadomość klienta" }));
      assert.equal(response.status, 502);
      assert.equal(usage.rows.at(-1).input_tokens, 123); assert.equal(usage.rows.at(-1).output_tokens, 45);
      assert.equal(usage.rows.at(-1).model, "test/actual-model");
    }
    assert.equal(usage.events[0].kind, "zatrzymana odpowiedź");
    assert.doesNotMatch(JSON.stringify(usage.events), /LABA|prywatna|Prywatna/);
  } finally { globalThis.fetch = previous; }
});

test("dzienny limit: domyślne 10000, 429 przed walidacją i modelem, reset i deduplikacja", async () => {
  const previous = globalThis.fetch, oldDaily = process.env.DAILY_TOKEN_LIMIT, usage = createUsageService();
  delete process.env.DAILY_TOKEN_LIMIT;
  let paid = 0;
  globalThis.fetch = mockAuth(async () => { paid++; throw new Error("Nie wolno wywołać dostawcy"); }, usage);
  try {
    usage.rows.push({ id: "1", user_id: testUser.id, user_email: testUser.email, input_tokens: 8000, output_tokens: 2000, created_at: Date.now() });
    for (let i = 0; i < 3; i++) {
      const response = await agent(request({}));
      assert.equal(response.status, 429); assert.ok(Number(response.headers.get("retry-after")) > 0);
      const body = await response.json();
      assert.match(body.error, /Dzienny limit.*Odnowi się.*00:00.*czas polski/);
      assert.equal(body.kind, "limit dzienny");
    }
    assert.equal(usage.events.length, 1);
    assert.equal((await agent(request({}, "agent", otherUser))).status, 400);
    process.env.DAILY_TOKEN_LIMIT = "10001";
    assert.equal((await agent(request({}))).status, 400);
    process.env.DAILY_TOKEN_LIMIT = "bad";
    assert.equal((await agent(request({}))).status, 503);
    assert.equal(paid, 0);
  } finally { globalThis.fetch = previous; if (oldDaily === undefined) delete process.env.DAILY_TOKEN_LIMIT; else process.env.DAILY_TOKEN_LIMIT = oldDaily; }
});

test("odmowa odczytu panelu przed zapytaniem, po e-mailu Auth, log próby", async () => {
  const previous = globalThis.fetch, usage = createUsageService();
  globalThis.fetch = mockAuth(async () => { throw new Error("Nieoczekiwane żądanie"); }, usage);
  try {
    for (const user of [null, { ...otherUser, email: "obcy@example.test", user_metadata: { email: testUser.email } }]) assert.equal((await loadSecurityDashboard(user)).status, "denied");
    assert.equal(usage.reads, 0); assert.equal(usage.events.length, 2);
    assert.ok(usage.events.every(event => event.kind === "brak dostępu"));
    assert.equal((await loadSecurityDashboard(testUser)).status, "ok"); assert.equal(usage.reads, 1);
  } finally { globalThis.fetch = previous; }
});

test("błąd zapisu zużycia nie ginie w callbacku SDK", async () => {
  const previous = globalThis.fetch, usage = createUsageService(), db = createUserDataService();
  usage.failUpdate = true;
  globalThis.fetch = mockAuth(async (input, options) => {
    const stored = await db.fetch(input, options); if (stored) return stored;
    if (String(input).endsWith("/models")) return Response.json({ data: [{ id: "test/model", supported_parameters: ["structured_outputs"] }] });
    return JSON.parse(options.body).stream ? stream({ content: "Dzień dobry" }, "stop", { prompt_tokens: 8, completion_tokens: 4 }) : completion(JSON.stringify({ category: "sales", priority: "normal", draft: "Dziękuję za wiadomość.", needs_review: true }));
  }, usage);
  try {
    for (const body of [chat("Cześć"), { mode: "analyze", message: "Dzień dobry" }]) {
      const response = await agent(request(body));
      assert.equal(response.status, 503); assert.match((await response.json()).error, /zapisać zużycia tokenów/);
    }
    assert.equal(db.tables.messages.length, 0);
  } finally { globalThis.fetch = previous; }
});

test("triage: równoległe maile i embeddingi mają osobne wiersze z tokenami", async () => {
  const previous = globalThis.fetch, usage = createUsageService();
  globalThis.fetch = mockAuth(async (input, options) => {
    const url = String(input);
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "test/model", supported_parameters: ["structured_outputs"] }] });
    if (url.includes("/embeddings")) return Response.json({ object: "list", model: "openai/text-embedding-3-small", data: [{ object: "embedding", index: 0, embedding: Array(1536).fill(0.1) }], usage: { prompt_tokens: 7, total_tokens: 7 } });
    if (url.includes("/match_chunks")) return Response.json([{ title: "Cennik", content: "Plan kosztuje 490 zł netto.", similarity: 0.9 }]);
    return triageProviderResponse(triageResult());
  }, usage);
  try {
    const response = await triage(request({ text: "Mail pierwszy\n---\nMail drugi" }, "email-triage"));
    assert.equal(response.status, 200); assert.equal((await response.json()).results.length, 2);
    assert.equal(usage.rows.length, 4); assert.equal(new Set(usage.rows.map(row => row.id)).size, 4);
    assert.equal(usage.rows.filter(row => row.endpoint.endsWith(":embed") && row.input_tokens === 7 && row.output_tokens === 0).length, 2);
    assert.equal(usage.rows.filter(row => row.endpoint.endsWith(":generateText") && row.input_tokens > 0 && row.output_tokens > 0).length, 2);
  } finally { globalThis.fetch = previous; }
});
