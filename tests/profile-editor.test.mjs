import { mockAuth } from "./auth-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { GET, PATCH, DELETE } from "../app/api/profile/route.ts";
import { issueSession } from "./auth-fixtures.mjs";
import { testUser } from "./auth-fixtures.mjs";
import { createUserDataService } from "./fixtures/user-data.mjs";

test("edycja profilu: sesja, jeden wiersz i zachowanie równoległego zapisu", async () => {
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-only";

  const realFetch = globalThis.fetch;
  const profile = { id: 10, user_id: testUser.id, name: "Ola", preferences: { miasto: "Warszawa" } };
  let calls = 0, simulateConcurrentWrite = true;
  const db = createUserDataService({ beforeWrite: ({ method, body, url }) => {
    if (method === "PATCH") {
      assert.equal(url.searchParams.get("user_id"), `eq.${testUser.id}`);
      if (body.preferences && simulateConcurrentWrite) {
        simulateConcurrentWrite = false;
        profile.preferences.hobby = "rower";
      }
    }
  } });
  db.tables.user_profiles.push(profile);
  globalThis.fetch = mockAuth(async (input, options) => { calls++; return db.fetch(input, options); });
  const request = (method, body, origin) => new Request("http://localhost/api/profile", {
    method, headers: { cookie: `sb-auth-test-auth-token=${issueSession()}`, ...(origin ? { origin } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  try {
    for (const handler of [GET, PATCH, DELETE]) assert.equal((await handler(new Request("http://localhost/api/profile"))).status, 401);
    assert.equal((await PATCH(request("PATCH", { kind: "name", value: "Anna" }, "https://other.example"))).status, 403);
    assert.equal(calls, 0);
    assert.equal((await PATCH(request("PATCH", { kind: "name", value: "Alicja" }))).status, 200);
    assert.equal(profile.name, "Alicja");
    assert.equal(profile.preferences.miasto, "Warszawa");
    assert.equal((await PATCH(request("PATCH", { kind: "preference", key: "miasto", value: "Kraków" }))).status, 200);
    assert.deepEqual(profile.preferences, { miasto: "Kraków", hobby: "rower" });
    assert.equal((await PATCH(request("PATCH", { kind: "preference", key: "miasto", value: null }))).status, 200);
    assert.deepEqual(profile.preferences, { hobby: "rower" });
    const before = calls;
    assert.equal((await PATCH(request("PATCH", { kind: "name", value: "password-secret" }))).status, 400);
    assert.equal(calls, before);
    assert.equal((await DELETE(request("DELETE"))).status, 200);
    assert.deepEqual(await (await GET(request("GET"))).json(), { profile: { name: null, preferences: {} } });
    assert.equal(db.tables.user_profiles.length, 1);
  } finally { globalThis.fetch = realFetch; }
});
