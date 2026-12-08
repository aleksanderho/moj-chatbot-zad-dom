import test from "node:test";
import assert from "node:assert/strict";
import { authCookie, authResponse, cookieName, testSession, testUser, googleUser } from "./auth-fixtures.mjs";
import { accountDisplay } from "../lib/account-display.ts";
import { authenticateRequest } from "../lib/auth.ts";
import { authErrorMessage } from "../lib/auth-errors.ts";
import { safeReturnTo, loginHref } from "../lib/auth-navigation.ts";
import { GET as confirmEmail } from "../app/login/confirm/route.ts";
import { POST as googleLogin } from "../app/auth/google/route.ts";
import { GET as googleCallback } from "../app/auth/callback/route.ts";
import { createHash } from "node:crypto";

const routes = await Promise.all(["agent", "conversations", "documents", "profile", "travel", "travel/session", "misje", "email-triage"].map(async name => ({ name, handlers: await import(`../app/api/${name}/route.ts`) })));

test("każda metoda API odrzuca brak, starą i sfałszowaną sesję przed bazą, modelem i JSON", async () => {
  const original = globalThis.fetch;
  let serviceCalls = 0, authCalls = 0;
  const session = testSession();
  session.access_token = session.access_token.slice(0, -4) + "fake";
  session.user = { ...testUser, id: "attacker", email: "attacker@example.test" };
  const forgedCookie = `${cookieName}=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  globalThis.fetch = async (input, options) => {
    const result = authResponse(input, options);
    if (result) { authCalls++; return result; }
    serviceCalls++;
    throw new Error("Baza i model nie mogą być wywołane bez użytkownika");
  };
  try {
    for (const { name, handlers } of routes) {
      for (const method of ["GET", "POST", "PATCH", "DELETE"].filter(method => handlers[method])) {
        for (const cookie of ["", "travel_session=old; chat_owner=" + "a".repeat(64), `${cookieName}=fake`, forgedCookie]) {
          const request = new Request(`https://app.example.test/api/${name}?user_id=attacker`, {
            method, headers: { cookie, "x-user-id": "attacker", "content-type": "application/json" },
            ...(method !== "GET" ? { body: "invalid json" } : {}),
          });
          const response = await handlers[method](request);
          assert.equal(response.status, 401, `${method} /api/${name}`);
          assert.match(response.headers.get("cache-control"), /no-store/);
          assert.equal(response.headers.get("location"), null);
        }
      }
    }
    assert.ok(authCalls > 0, "Sfałszowany token był weryfikowany przez Auth");
    assert.equal(serviceCalls, 0);
  } finally { globalThis.fetch = original; }
});

test("tożsamość pochodzi z Auth; weryfikacja jest współdzielona tylko w jednym żądaniu", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (input, options) => { calls++; return authResponse(input, options); };
  try {
    const request = new Request("https://app.example.test/?user_id=attacker", { headers: { cookie: authCookie(), "x-user-id": "attacker" } });
    const [first, second] = await Promise.all([authenticateRequest(request), authenticateRequest(request)]);
    assert.equal(first.user.id, testUser.id);
    assert.equal(first, second);
    assert.equal(calls, 1);
    assert.equal((await authenticateRequest(new Request("https://app.example.test"))).user, null);
    globalThis.fetch = async () => Response.json({ code: "bad_jwt", message: "Session revoked" }, { status: 401 });
    assert.equal((await authenticateRequest(new Request("https://app.example.test", { headers: { cookie: authCookie() } }))).user, null);
  } finally { globalThis.fetch = original; }
});

test("odświeżenie sesji zwraca nowe ciasteczka i nagłówki bez cache", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options) => authResponse(input, options);
  try {
    const { POST } = routes.find(route => route.name === "travel/session").handlers;
    const response = await POST(new Request("https://app.example.test/api/travel/session", { method: "POST", headers: { cookie: authCookie(1) } }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie"), /sb-auth-test-auth-token=/);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal(response.headers.get("pragma"), "no-cache");
    assert.equal(response.headers.get("expires"), "0");
  } finally { globalThis.fetch = original; }
});

test("błędy Auth są po polsku i nie ujawniają odpowiedzi dostawcy", () => {
  assert.match(authErrorMessage({ code: "invalid_credentials" }), /Nieprawidłowy e-mail lub hasło/);
  assert.match(authErrorMessage({ code: "user_already_exists" }), /już istnieje/);
  assert.match(authErrorMessage({ code: "weak_password" }), /8 znaków/);
  assert.match(authErrorMessage({ code: "email_not_confirmed" }), /Potwierdź adres/);
  assert.doesNotMatch(authErrorMessage({ code: "private_error" }), /private_error/);
});

test("nagłówek: tylko sprawdzone pola tożsamości Google, bez tokenów i niebezpiecznych avatarów", () => {
  assert.deepEqual(accountDisplay(googleUser), { email: "google@example.test", name: "Anna Testowa", avatarUrl: "https://lh3.googleusercontent.com/a/test-avatar", isAdmin: false });
  assert.deepEqual(accountDisplay({ ...testUser, user_metadata: { full_name: "Podszycie", avatar_url: "https://evil.example/avatar" } }), { email: testUser.email, name: null, avatarUrl: null, isAdmin: true });
  for (const avatar of ["javascript:alert(1)", "data:image/svg+xml,example", "http://lh3.googleusercontent.com/a/test", "https://googleusercontent.com.evil.example/avatar", "https://user:secret@lh3.googleusercontent.com/avatar"]) {
    const user = { ...googleUser, identities: [{ provider: "google", identity_data: { full_name: "Anna Testowa", avatar_url: avatar } }] };
    assert.equal(accountDisplay(user).avatarUrl, null);
  }
});

test("potwierdzenie e-maila wymienia kod PKCE na sesję; błędny kod wraca do logowania", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options) => authResponse(input, options);
  try {
    const verifier = `base64-${Buffer.from(JSON.stringify("test-code-verifier")).toString("base64url")}`;
    const response = await confirmEmail(new Request("https://app.example.test/login/confirm?code=test-confirmation-code&next=%2Fupload%3Fsource%3Demail", {
      headers: { cookie: `${cookieName}-code-verifier=${verifier}` },
    }));
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "https://app.example.test/upload?source=email");
    assert.match(response.headers.get("set-cookie"), /sb-auth-test-auth-token=/);
    assert.match(response.headers.get("cache-control"), /no-store/);
    const denied = await confirmEmail(new Request("https://app.example.test/login/confirm?code=bad"));
    assert.equal(denied.headers.get("location"), "https://app.example.test/login?next=%2F&error=confirmation");
    const unsafe = await confirmEmail(new Request("https://app.example.test/login/confirm?code=test-confirmation-code&next=https%3A%2F%2Fevil.example", {
      headers: { cookie: `${cookieName}-code-verifier=${verifier}` },
    }));
    assert.equal(unsafe.headers.get("location"), "https://app.example.test/");
  } finally { globalThis.fetch = original; }
});

test("powrót zachowuje adres wewnętrzny, odrzuca przekierowania zewnętrzne i pętle logowania", () => {
  for (const path of ["/", "/upload", "/history?sort=new#rozmowy", "/?conversation=abc&new=1"]) {
    assert.equal(safeReturnTo(path), path);
    assert.equal(new URL(loginHref(path), "https://app.example.test").searchParams.get("next"), path);
  }
  for (const path of [undefined, ["/upload"], "https://evil.example", "javascript:alert(1)", "//evil.example", "/\\evil.example", "/%2Fevil.example", "/%5Cevil.example", "/%252Fevil.example", "/%255Cevil.example", "/%0a/evil.example", "/\n/evil.example", "/bad%", "/login", "/login/confirm", "/upload/../login", "/%6cogin", "/auth/google", "/auth/callback", "/%61uth/callback", "/api/agent", "/_next/static/file", "/" + "a".repeat(2048)]) {
    assert.equal(safeReturnTo(path), "/", String(path));
  }
});

test("Google: serwerowy PKCE, ciasteczko verifiera, bieżący adres i bezpieczny powrót", async () => {
  const original = globalThis.fetch;
  let expectedChallenge, exchangeCalls = 0, verificationCalls = 0;
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "auth-test.example.test");
    if (url.pathname === "/auth/v1/token") {
      exchangeCalls++;
      const body = JSON.parse(options.body);
      assert.equal(body.auth_code, "google-test-code");
      assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"), expectedChallenge);
      return Response.json(testSession());
    }
    assert.equal(url.pathname, "/auth/v1/user");
    verificationCalls++;
    return authResponse(input, options);
  };
  try {
    for (const [origin, next, expected] of [
      ["https://chat.example.test", "/upload?from=google", "/upload?from=google"],
      ["http://127.0.0.1:4567", "https://evil.example", "/"],
      ["https://chat.example.test", "/auth/google", "/"],
    ]) {
      const start = await googleLogin(new Request(`${new URL(origin).protocol}//internal:3000/auth/google`, {
        method: "POST", headers: { host: new URL(origin).host, origin,
          "content-type": "application/x-www-form-urlencoded", "x-forwarded-host": "evil.example" },
        body: new URLSearchParams({ next, provider: "attacker" }),
      }));
      // Protocol comes from the HTTP request, never from an untrusted forwarded host.
      const actualOrigin = origin;
      const provider = new URL(start.headers.get("location"));
      assert.equal(start.status, 303);
      assert.equal(provider.origin, "https://auth-test.example.test");
      assert.equal(provider.searchParams.get("provider"), "google");
      assert.equal(provider.searchParams.get("code_challenge_method"), "s256");
      expectedChallenge = provider.searchParams.get("code_challenge");
      assert.ok(expectedChallenge);
      const callback = new URL(provider.searchParams.get("redirect_to"));
      assert.equal(callback.origin, actualOrigin);
      assert.equal(callback.pathname, "/auth/callback");
      assert.equal(callback.searchParams.get("next"), expected);
      const cookies = start.headers.getSetCookie().map(cookie => cookie.split(";")[0]).join("; ");
      assert.match(cookies, /code-verifier=/);
      assert.match(start.headers.get("cache-control"), /no-store/);
      callback.searchParams.set("code", "google-test-code");
      const response = await googleCallback(new Request(callback, { headers: { cookie: cookies } }));
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("location"), new URL(expected, actualOrigin).toString());
      assert.match(response.headers.get("set-cookie"), /sb-auth-test-auth-token=/);
      assert.match(response.headers.get("cache-control"), /no-store/);
    }
    assert.equal(exchangeCalls, 3);
    assert.equal(verificationCalls, 3, "Callback niezależnie weryfikuje użytkownika na serwerze");
  } finally { globalThis.fetch = original; }
});

test("Google: odmowa, brak verifiera, błąd Auth i próba cross-site wracają bezpiecznie na login", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json({ code: "bad_code_verifier", message: "PRIVATE_ERROR_DETAIL" }, { status: 400 }); };
  try {
    for (const query of ["error=access_denied&error_description=PRIVATE_ERROR_DETAIL", "", "code=bad-code", "code=bad&error_code=provider_error"]) {
      const response = await googleCallback(new Request(`https://chat.example.test/auth/callback?${query}&next=%2Fupload`));
      assert.equal(response.status, 303);
      assert.equal(response.headers.get("location"), "https://chat.example.test/login?next=%2Fupload&error=google");
      assert.doesNotMatch(response.headers.get("location"), /PRIVATE_ERROR_DETAIL|bad-code/);
    }
    assert.equal(calls, 0, "Bez verifiera i przy odmowie callback nie wymienia kodu");
    const verifier = `base64-${Buffer.from(JSON.stringify("test-code-verifier")).toString("base64url")}`;
    const failed = await googleCallback(new Request("https://chat.example.test/auth/callback?code=bad&next=//evil.example", {
      headers: { cookie: `${cookieName}-code-verifier=${verifier}` },
    }));
    assert.equal(failed.headers.get("location"), "https://chat.example.test/login?next=%2F&error=google");
    assert.equal(calls, 1);
    const forbidden = await googleLogin(new Request("https://chat.example.test/auth/google", {
      method: "POST", headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site", "content-type": "application/x-www-form-urlencoded" }, body: "next=//evil.example",
    }));
    assert.equal(forbidden.headers.get("location"), "https://chat.example.test/login?next=%2F&error=google");
    assert.equal(forbidden.headers.getSetCookie().length, 0);
  } finally { globalThis.fetch = original; }
});
