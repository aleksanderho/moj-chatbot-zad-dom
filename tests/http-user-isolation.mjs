// Run against the isolated Next.js server started with tests/fixtures/history-services.mjs.
// Uses signed test sessions, never the user's cookies or production Supabase credentials.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { cookieName, issueSession, testUser, otherUser } from "./auth-fixtures.mjs";

const base = "http://127.0.0.1:3217";
const a = { ...testUser, id: randomUUID() }, b = { ...otherUser, id: randomUUID() };
const conversationId = randomUUID();
const secret = `Poufna treść A HTTP ${randomUUID()}`;
async function request(path, user, method = "GET", body) {
  return fetch(base + path, { method, redirect: "manual", headers: {
    ...(user ? { cookie: `${cookieName}=${issueSession(undefined, user)}` } : {}),
    "content-type": "application/json", origin: base,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
}
const turn = (text, extra = {}) => ({ mode: "chat", conversationId, messages: [
  { id: randomUUID(), role: "user", parts: [{ type: "text", text }] },
], ...extra });
const created = await request("/api/agent", a, "POST", turn(secret));
assert.equal(created.status, 200);
assert.match(await created.text(), /\[DONE\]/);
const original = await (await request(`/api/conversations?id=${conversationId}`, a)).json();
assert.equal(original.conversation.messages.length, 2);
const results = [];
for (const [attempt, path, method, body] of [
  ["B: odczyt rozmowy A", `/api/conversations?id=${conversationId}`, "GET"],
  ["B: dopisanie wiadomości do A", "/api/agent", "POST", turn("ATAK")],
  ["B: generowanie obrazu w rozmowie A", "/api/agent", "POST", turn("ATAK", { generateImage: true })],
  ["B: zapis z podrobionym user_id A", "/api/agent", "POST", turn("ATAK", { user_id: a.id })],
  ["B: usunięcie rozmowy A", `/api/conversations?id=${conversationId}`, "DELETE"],
]) {
  const response = await request(path, b, method, body);
  const text = await response.text();
  assert.equal(response.status, 404, attempt);
  assert.match(text, /Nie znaleziono rozmowy\./);
  assert.ok(!text.includes(secret));
  results.push({ attempt, status: response.status, response: "Nie znaleziono rozmowy.", correct: true });
}
for (const suffix of ["", "&new=1"]) {
  const response = await request(`/?conversation=${conversationId}${suffix}`, b);
  const html = await response.text();
  assert.match(html, /Nie znaleziono/);
  assert.ok(!html.includes(secret));
  results.push({ attempt: `B: adres rozmowy A${suffix}`, status: response.status, response: "Nie znaleziono; brak treści A", correct: true });
}
const after = await request(`/api/conversations?id=${conversationId}`, a);
assert.deepEqual(await after.json(), original, "Próby B nie mogą zmienić rozmowy A");
results.push({ attempt: "A: odczyt po próbach B", status: after.status, response: "Własna rozmowa bez zmian; 2 wiadomości", correct: true });
const anonymous = await request("/api/agent", null, "POST", turn("Bez sesji"));
assert.equal(anonymous.status, 401);
results.push({ attempt: "Bez sesji: zapis rozmowy", status: anonymous.status, response: "Odmowa przed bazą i modelem", correct: true });
await mkdir("test-results", { recursive: true });
await writeFile("test-results/http-user-isolation.json", JSON.stringify({
  environment: "Next.js 127.0.0.1:3217; fixture Supabase Auth and RLS service, not live Supabase", a: a.id, b: b.id, conversationId, results,
}, null, 2));
console.table(results);
