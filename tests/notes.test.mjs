import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cookieName, issueSession, mockAuth, testUser, otherUser } from "./auth-fixtures.mjs";
import { createUserDataService } from "./fixtures/user-data.mjs";
import { authenticateRequest } from "../lib/auth.ts";
import { createTools } from "../app/api/chat/tools.mjs";
import { POST } from "../app/api/agent/route.ts";

const headersFor = user => ({ cookie: `${cookieName}=${issueSession(undefined, user)}; chat_owner=shared-legacy-cookie` });
async function notesFor(user = testUser, options = {}) {
  const request = new Request("http://localhost/api/agent", { headers: headersFor(user) });
  const { supabase: db } = await authenticateRequest(request);
  return createTools({ model: "test/model", db, ...options }).notatki;
}

test("notatki przez agenta: dwa konta, trwały odczyt i właściciel wyłącznie z sesji", async () => {
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SECRET_KEY = "must-not-be-used";
  const privateData = createUserDataService();
  const previous = globalThis.fetch;
  let nextInput;
  let modelCalls = 0;
  globalThis.fetch = mockAuth(async (input, options = {}) => {
    const privateResponse = await privateData.fetch(input, options);
    if (privateResponse) return privateResponse;
    assert.equal(new URL(String(input)).hostname, "openrouter.ai");
    modelCalls++;
    const body = JSON.parse(options.body);
    const schema = body.tools.find(item => item.function?.name === "notatki").function.parameters;
    assert.doesNotMatch(JSON.stringify(schema), /user_id|owner|session/);
    const useTool = body.messages.at(-1).role !== "tool";
    const delta = useTool ? { tool_calls: [{ index: 0, id: `notes-${modelCalls}`, type: "function",
      function: { name: "notatki", arguments: JSON.stringify(nextInput) } }] } : { content: "Gotowe." };
    const chunk = (delta, finish_reason) => `data: ${JSON.stringify({ id: "reply", object: "chat.completion.chunk", created: 1,
      model: "test/model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    return new Response(chunk(delta, null) + chunk({}, useTool ? "tool_calls" : "stop") + "data: [DONE]\n\n",
      { headers: { "Content-Type": "text/event-stream" } });
  });
  async function ask(user, input) {
    nextInput = input;
    const forgedOwner = user.id === testUser.id ? otherUser.id : testUser.id;
    const response = await POST(new Request(`http://localhost/api/agent?user_id=${forgedOwner}`, {
      method: "POST", headers: { ...headersFor(user), "x-user-id": forgedOwner },
      body: JSON.stringify({ mode: "chat", conversationId: randomUUID(), user_id: forgedOwner, owner: forgedOwner,
        messages: [{ id: randomUUID(), role: "user", parts: [{ type: "text", text: input.akcja === "zapisz" ? "Zapisz notatkę." : "Pokaż notatki." }] }] }),
    }));
    assert.equal(response.status, 200);
    const stream = await response.text();
    const events = stream.split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)));
    const output = events.find(event => event.type === "tool-output-available")?.output;
    assert.equal(output?.ok, true, stream);
    assert.equal(output.tymczasowe, false);
    return output.notatki;
  }
  try {
    const savedA = await ask(testUser, { akcja: "zapisz", tresc: "Prywatna notatka Oli", user_id: otherUser.id, owner: otherUser.id });
    assert.deepEqual(savedA.map(note => note.tresc), ["Prywatna notatka Oli"]);
    assert.equal(savedA[0].zapisano, privateData.tables.notes[0].created_at);
    assert.deepEqual(await ask(otherUser, { akcja: "pokaz", user_id: testUser.id }), []);
    const savedB = await ask(otherUser, { akcja: "zapisz", tresc: "Prywatna notatka Jana", user_id: testUser.id });
    assert.deepEqual(savedB.map(note => note.tresc), ["Prywatna notatka Jana"]);
    assert.deepEqual(await ask(testUser, { akcja: "pokaz", user_id: otherUser.id }), savedA);
    assert.equal(modelCalls, 8);
    assert.deepEqual(privateData.tables.notes.map(note => note.user_id), [testUser.id, otherUser.id]);
    const writes = privateData.requests.filter(item => item.table === "notes" && item.method === "POST");
    assert.deepEqual(writes.map(item => item.body), [{ content: "Prywatna notatka Oli" }, { content: "Prywatna notatka Jana" }]);
    for (const user of [testUser, otherUser]) {
      assert.ok(privateData.requests.some(item => item.table === "user_profiles" && item.userId === user.id));
      assert.ok(privateData.requests.some(item => item.table === "notes" && item.userId === user.id));
    }
    // A new tool/client reads rows that already exist in the database.
    privateData.tables.notes[0].content = "Treść zmieniona w bazie";
    assert.deepEqual((await (await notesFor()).execute({ akcja: "pokaz" })).notatki.map(note => note.tresc), ["Treść zmieniona w bazie"]);
  } finally { globalThis.fetch = previous; }
});

test("notatki: brak lub fałszywa sesja daje 401 przed bazą i modelem", async () => {
  const previous = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = mockAuth(async () => { calls++; throw new Error("Nie wolno wywołać usługi"); });
  try {
    for (const cookie of ["", "chat_owner=shared-legacy-cookie", `${cookieName}=fake`]) {
      const response = await POST(new Request("http://localhost/api/agent", {
        method: "POST", headers: { cookie, "x-user-id": testUser.id },
        body: JSON.stringify({ mode: "chat", user_id: testUser.id, messages: [{ id: "notes", role: "user", parts: [{ type: "text", text: "Pokaż notatki" }] }] }),
      }));
      assert.equal(response.status, 401);
    }
    assert.equal(calls, 0);
  } finally { globalThis.fetch = previous; }
});

test("notatki: walidacja, błędy bazy bez sukcesu i bez awaryjnej pamięci serwera", async () => {
  let failingMethod;
  const privateData = createUserDataService({ beforeWrite: ({ table, method }) =>
    table === "notes" && method === failingMethod ? Response.json({ message: "private database details" }, { status: 403 }) : null });
  const previous = globalThis.fetch;
  globalThis.fetch = mockAuth((input, options) => privateData.fetch(input, options));
  try {
    const tool = await notesFor();
    for (const input of [{ akcja: "zapisz", tresc: " " }, { akcja: "zapisz", tresc: "a".repeat(2001) }, { akcja: "usun" }]) {
      assert.equal((await tool.execute(input)).ok, false);
    }
    assert.equal(privateData.requests.length, 0);
    failingMethod = "POST";
    const failedWrite = await tool.execute({ akcja: "zapisz", tresc: "Nie zapisuj w pamięci" });
    assert.equal(failedWrite.ok, false);
    assert.doesNotMatch(JSON.stringify(failedWrite), /private database details/);
    assert.equal(privateData.tables.notes.length, 0);
    assert.deepEqual((await tool.execute({ akcja: "pokaz" })).notatki, []);
    failingMethod = undefined;
    assert.equal((await tool.execute({ akcja: "zapisz", tresc: "  Zapisana  " })).ok, true);
    assert.equal(privateData.tables.notes[0].content, "Zapisana");
    failingMethod = "GET";
    const failedRead = await tool.execute({ akcja: "pokaz" });
    assert.equal(failedRead.ok, false);
    assert.equal(failedRead.notatki, undefined);
    assert.doesNotMatch(JSON.stringify(failedRead), /private database details/);
    const partial = await tool.execute({ akcja: "zapisz", tresc: "Zapis udany, odczyt nie" });
    assert.equal(partial.ok, false);
    assert.match(partial.message, /została zapisana/);
    assert.equal(privateData.tables.notes.length, 2);
    failingMethod = undefined;
    const aborted = await notesFor(testUser, { signal: AbortSignal.abort() });
    const before = privateData.requests.length;
    assert.equal((await aborted.execute({ akcja: "zapisz", tresc: "Anulowana" })).ok, false);
    assert.equal(privateData.requests.length, before);
  } finally { globalThis.fetch = previous; }
});

test("notatki: odczyt 100 najnowszych własnych wierszy z istniejącej bazy", async () => {
  const privateData = createUserDataService();
  for (let id = 1; id <= 105; id++) privateData.tables.notes.push({ id, user_id: testUser.id,
    content: `Notatka ${id}`, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString() });
  privateData.tables.notes.push({ id: 106, user_id: otherUser.id, content: "Cudza", created_at: "2026-12-01T00:00:00.000Z" });
  const previous = globalThis.fetch;
  globalThis.fetch = mockAuth((input, options) => privateData.fetch(input, options));
  try {
    const result = await (await notesFor()).execute({ akcja: "pokaz" });
    assert.equal(result.ok, true);
    assert.equal(result.notatki.length, 100);
    assert.equal(result.notatki[0].tresc, "Notatka 105");
    assert.equal(result.notatki.at(-1).tresc, "Notatka 6");
    assert.equal(result.notatki.some(note => note.tresc === "Cudza"), false);
  } finally { globalThis.fetch = previous; }
});
