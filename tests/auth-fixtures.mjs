// Test-only Supabase Auth service. Production imports none of these helpers.
import { createHmac, timingSafeEqual } from "node:crypto";
import { createUsageService } from "./fixtures/api-usage.mjs";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://auth-test.example.test";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_only";
process.env.SUPABASE_URL = "https://database.example.test";
process.env.SUPABASE_SECRET_KEY = "test-secret";
process.env.ADMIN_EMAILS = "ola@example.test, jan@example.test";
export const cookieName = "sb-auth-test-auth-token";
export const testUser = { id: "11111111-1111-4111-8111-111111111111", email: "ola@example.test", aud: "authenticated", role: "authenticated", is_anonymous: false, identities: [{ id: "email", provider: "email" }] };
export const otherUser = { ...testUser, id: "22222222-2222-4222-8222-222222222222", email: "jan@example.test" };
// Field names verified in the real Google response; values here are synthetic test data.
export const googleUser = { ...testUser, id: "33333333-3333-4333-8333-333333333333", email: "google@example.test",
  app_metadata: { provider: "google", providers: ["google"] },
  identities: [{ id: "google-test", provider: "google", identity_data: {
    full_name: "Anna Testowa", avatar_url: "https://lh3.googleusercontent.com/a/test-avatar",
  } }],
};
const sign = value => createHmac("sha256", "only-a-local-test-signing-key").update(value).digest("base64url");
export function testSession(expiresAt = Math.floor(Date.now() / 1000) + 3600, user = testUser) {
  const encoded = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const jwt = `${encoded({ alg: "HS256", typ: "JWT" })}.${encoded({ sub: user.id, email: user.email, aud: "authenticated", role: "authenticated", exp: expiresAt, is_anonymous: false })}`;
  return { access_token: `${jwt}.${sign(jwt)}`, refresh_token: "test-refresh-token", expires_in: 3600, expires_at: expiresAt, token_type: "bearer", user };
}
export function issueSession(expiresAt, user) {
  return `base64-${Buffer.from(JSON.stringify(testSession(expiresAt, user))).toString("base64url")}`;
}
export function authCookie(expiresAt) { return `${cookieName}=${issueSession(expiresAt)}`; }

export function authResponse(input, options = {}) {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname !== "auth-test.example.test" || !url.pathname.startsWith("/auth/")) return null;
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    const body = JSON.parse(options.body);
    if (body.auth_code === "google-browser-code" && typeof body.code_verifier === "string" && body.code_verifier.length >= 43) {
      return Response.json(testSession(undefined, googleUser));
    }
    return body.auth_code === "test-confirmation-code" && body.code_verifier === "test-code-verifier"
      ? Response.json(testSession()) : Response.json({ error_code: "bad_code_verifier", message: "Invalid verifier" }, { status: 400 });
  }
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
    const body = JSON.parse(options.body);
    return body.refresh_token === "test-refresh-token" ? Response.json(testSession()) : Response.json({ code: "refresh_token_not_found", message: "Invalid refresh token" }, { status: 400 });
  }
  if (url.pathname !== "/auth/v1/user") throw new Error(`Unexpected Auth test request: ${url.pathname}`);
  const token = new Headers(options.headers ?? input.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
  const [header, claims, signature] = token.split(".");
  const expected = sign(`${header}.${claims}`);
  const valid = signature?.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid || JSON.parse(Buffer.from(claims, "base64url")).exp <= Date.now() / 1000) return Response.json({ code: "bad_jwt", message: "Invalid JWT" }, { status: 401 });
  const verified = JSON.parse(Buffer.from(claims, "base64url"));
  return Response.json({ ...(verified.sub === googleUser.id ? googleUser : testUser), id: verified.sub, email: verified.email });
}
export function mockAuth(fetcher, usage = createUsageService()) {
  return async (input, options) => authResponse(input, options) ?? usage.fetch(input, options) ?? fetcher(input, options);
}
