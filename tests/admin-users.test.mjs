import test from "node:test";
import assert from "node:assert/strict";
import { authCookie, authResponse, googleUser, mockAuth, otherUser, testUser } from "./auth-fixtures.mjs";
import { createUsageService } from "./fixtures/api-usage.mjs";
import { authenticateRequest } from "../lib/auth.ts";
import { changeAccountStatus, loadAdminUsers } from "../lib/admin-users.ts";

const created_at = "2026-09-10T12:00:00Z";
const future = "2126-01-01T00:00:00Z";
const target = { ...googleUser, created_at, user_metadata: { private: "prywatne dane" } };
const ban = { id: target.id, action: "ban" };
const usersPath = "/auth/v1/admin/users";
const auditPath = "/rest/v1/security_events";

function service(t, respond) {
  const usage = createUsageService(), calls = [];
  t.mock.method(globalThis, "fetch", mockAuth(async (input, options) => {
    const url = new URL(input.url ?? input);
    const call = { path: url.pathname, params: url.searchParams, method: options.method,
      body: options.body ? JSON.parse(options.body) : undefined };
    calls.push(call);
    assert.equal(url.origin, process.env.SUPABASE_URL);
    assert.equal(new Headers(options.headers).get("apikey"), process.env.SUPABASE_SECRET_KEY);
    return respond(call);
  }, usage));
  return { calls, usage };
}

test("Lista i zmiana blokady wymagają administratora przed pierwszym odczytem", async t => {
  const { calls, usage } = service(t, () => assert.fail("Niedozwolony odczyt lub zapis"));
  for (const actor of [null, { ...target, user_metadata: { email: testUser.email, role: "admin" } },
    { ...testUser, is_anonymous: true }, { ...testUser, banned_until: future }]) {
    assert.deepEqual(await loadAdminUsers(actor), { status: "denied" });
    assert.equal((await changeAccountStatus(actor, ban)).ok, false);
  }
  assert.deepEqual(calls, []);
  assert.equal(usage.reads, 0);
  assert.ok(usage.events.filter(event => event.user_id === target.id && event.kind === "brak dostępu").length >= 2);
});

test("Lista pobiera kolejną stronę Auth, łączy liczniki po UUID i pomija prywatne metadane", async t => {
  const users = [{ ...testUser, created_at }, { ...otherUser, created_at, email: "JAN@EXAMPLE.TEST" },
    ...Array.from({ length: 98 }, (_, i) => ({ created_at, email: `konto${i}@example.test`,
      id: `abcdefff-1111-4111-8111-${String(i).padStart(12, "0")}` })), { ...target, banned_until: future }];
  const { calls } = service(t, ({ path, params }) => {
    if (path === "/rest/v1/rpc/admin_user_stats") return Response.json([{ user_id: target.id,
      tokens_week: 350, tokens_today: 45, unknown_week: 0, unknown_today: 0, conversations: 3, blocked_attempts: 2 }]);
    assert.equal(path, usersPath);
    const page = Number(params.get("page"));
    assert.equal(params.get("per_page"), "100");
    const headers = { "x-total-count": "101", link: page === 1 ? '<?page=2>; rel="next"' : '<?page=1>; rel="prev"' };
    return Response.json({ users: users.slice((page - 1) * 100, page * 100) }, { headers });
  });
  const result = await loadAdminUsers(testUser);
  assert.equal(result.status, "ok");
  assert.equal(result.data.length, 101);
  assert.deepEqual(calls.filter(call => call.path === usersPath).map(call => call.params.get("page")), ["1", "2"]);
  const find = id => result.data.find(row => row.id === id);
  assert.equal(find(testUser.id).protectedAccount, true);
  assert.equal(find(otherUser.id).protectedAccount, true);
  assert.equal(find(otherUser.id).tokens_week, 0);
  const row = find(target.id);
  assert.equal(row.email, target.email);
  assert.equal(row.protectedAccount, false);
  assert.equal(row.banned, true);
  assert.deepEqual([row.tokens_week, row.tokens_today, row.conversations, row.blocked_attempts], [350, 45, 3, 2]);
  assert.doesNotMatch(JSON.stringify(result), /prywatne dane|user_metadata|app_metadata|identities/);
});

test("Błędny UUID, nieznana akcja i dodatkowe pola nie trafiają do Auth", async t => {
  const { calls } = service(t, () => assert.fail("Żądanie nie powinno dotrzeć do Auth"));
  for (const input of [null, { ...ban, id: "../users" }, { ...ban, id: [target.id] },
    { ...ban, action: "delete" }, { ...ban, email: target.email }, { ...ban, ban_duration: "none" }]) {
    assert.equal((await changeAccountStatus(testUser, input)).ok, false);
  }
  assert.deepEqual(calls, []);
});

test("Serwer chroni własny UUID i adresy administratorów oraz sprawdza UUID zwrócony przez Auth", async t => {
  const actor = { ...testUser, id: "abcdefab-1111-4111-8111-111111111111" };
  const { calls } = service(t, ({ path }) => {
    if (path === `${usersPath}/${otherUser.id}`) return Response.json({ ...otherUser, email: "JaN@eXaMpLe.TeSt" });
    if (path === `${usersPath}/${target.id}`) return Response.json({ ...target, id: "44444444-4444-4444-8444-444444444444" });
    return Response.json({ ...target, id: actor.id });
  });
  for (const id of [actor.id, actor.id.toUpperCase(), otherUser.id, target.id]) {
    assert.equal((await changeAccountStatus(actor, { ...ban, id })).ok, false);
  }
  assert.ok(calls.every(call => call.method === "GET"));
  for (const id of [otherUser.id, target.id]) assert.ok(calls.some(call => call.path === `${usersPath}/${id}`));
});

for (const [action, duration, kind] of [["ban", "876000h", "blokada konta"], ["unban", "none", "odblokowanie konta"]]) {
  test(`Auth i audyt administratora oraz konta docelowego – ${kind}`, async t => {
    const { calls } = service(t, ({ path, method }) => {
      if (path === auditPath) return Response.json({ id: 17 });
      assert.equal(path, `${usersPath}/${target.id}`);
      const banned = method === "GET" ? action === "unban" : action === "ban";
      return Response.json({ ...target, banned_until: banned ? future : null });
    });
    const result = await changeAccountStatus(testUser, { id: target.id, action });
    assert.equal(result.ok, true);
    assert.deepEqual(calls.map(call => call.method), ["GET", "POST", "PUT", "PATCH"]);
    const [, insert, update, finish] = calls;
    assert.equal(insert.path, auditPath);
    assert.equal(insert.body.user_id, testUser.id);
    assert.equal(insert.body.user_email, testUser.email);
    assert.equal(insert.body.target_user_id, target.id);
    assert.equal(insert.body.target_email, target.email);
    assert.deepEqual(update.body, { ban_duration: duration });
    assert.equal(finish.path, auditPath);
    assert.equal(finish.params.get("id"), "eq.17");
    assert.equal(finish.params.get("user_id"), `eq.${testUser.id}`);
    assert.equal(finish.params.get("target_user_id"), `eq.${target.id}`);
    assert.equal(finish.body.kind, kind);
    assert.doesNotMatch(JSON.stringify([result, insert.body, finish.body]), /prywatne dane|test-secret/);
  });
}

test("Brak potwierdzenia zapisu audytu zatrzymuje zmianę w Auth", async t => {
  const { calls } = service(t, ({ method }) => method === "GET" ? Response.json(target)
    : Response.json({ message: "wewnętrzny błąd bazy" }, { status: 403 }));
  const result = await changeAccountStatus(testUser, ban);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.message, /wewnętrzny błąd bazy/);
  assert.deepEqual(calls.map(call => call.method), ["GET", "POST"]);
  assert.equal(calls[1].path, auditPath);
});

for (const banned_until of [null, "błędna data"]) {
  test(`Auth nie potwierdza blokady, gdy banned_until to ${banned_until}`, async t => {
    const { calls } = service(t, ({ method }) => {
      if (method === "POST") return Response.json({ id: 17 });
      return Response.json(method === "GET" ? target : { ...target, banned_until });
    });
    assert.equal((await changeAccountStatus(testUser, ban)).ok, false);
    assert.deepEqual(calls.map(call => call.method), ["GET", "POST", "PUT"]);
    assert.equal(calls[1].body.kind, "żądanie blokady");
  });
}

test("Awaria końcowego zapisu audytu nie powoduje ponownej zmiany konta ani komunikatu sukcesu", async t => {
  const { calls } = service(t, ({ method }) => {
    if (method === "POST") return Response.json({ id: 17 });
    if (method === "PATCH") return Response.json({ message: "wewnętrzny błąd bazy" }, { status: 403 });
    return Response.json(method === "GET" ? target : { ...target, banned_until: future });
  });
  const result = await changeAccountStatus(testUser, ban);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.message, /wewnętrzny błąd bazy/);
  assert.deepEqual(calls.map(call => call.method), ["GET", "POST", "PUT", "PATCH"]);
});

test("Ważne ciasteczko nie wystarcza po blokadzie w Auth, a wygasła blokada pozwala wrócić", async t => {
  let banned_until = future;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const response = authResponse(input, options);
    return Response.json({ ...await response.json(), banned_until });
  });
  const headers = { cookie: authCookie() };
  const verify = () => authenticateRequest(new Request("https://example.test/api/chat", { headers }));
  const blocked = await verify();
  assert.equal(blocked.user, null);
  assert.equal(blocked.supabase, null);
  banned_until = "2020-01-01T00:00:00Z";
  assert.equal((await verify()).user?.id, testUser.id);
});
