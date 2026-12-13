// Only the Playwright server imports this file. No real Auth accounts or model calls.
import assert from "node:assert/strict";
import { authResponse, testUser, otherUser } from "../auth-fixtures.mjs";

export function createAdminService(events) {
  const member = {
    ...testUser, id: "44444444-4444-4444-8444-444444444444", email: "panel-private@example.test",
    last_sign_in_at: "2026-12-13T10:01:00Z", user_metadata: { marker: "DO_NOT_EXPOSE_AUTH_METADATA" },
  };
  const accounts = [testUser, otherUser, member].map(user => ({ ...user, created_at: "2026-12-07T10:00:00Z" }));
  const target = accounts[2];
  const days = [0, 3, 5, 0, 1, 0, 9].map((conversations, i) => ({
    date: new Date(Date.UTC(2026, 11, 7 + i)).toISOString().slice(0, 10),
    users: i === 0 ? accounts.length : 0, conversations,
    usage: conversations ? [{
      model: "google/gemini-3.8-flash", input_tokens: 7000, output_tokens: 1000, unknown_usage: 0, metered_calls: 1,
    }] : [],
  }));
  const earlier = Array.from({ length: 23 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 14 + i)).toISOString().slice(0, 10),
    users: i % 5 === 0 ? 1 : 0, conversations: i % 2 === 0 ? 2 : 0,
    usage: i % 2 === 0 ? [{
      model: i === 4 ? "test-unpriced" : "google/gemini-3.8-flash",
      input_tokens: 1000, output_tokens: 500, unknown_usage: i === 4 ? 1 : 0, metered_calls: 3,
    }] : [],
  }));
  return async (input, options) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const auth = authResponse(input, options);
    if (auth) {
      if (!auth.ok || !target.banned_until || url.pathname !== "/auth/v1/user") return auth;
      const verified = await auth.json();
      return Response.json(verified.id === target.id ? { ...verified, banned_until: target.banned_until } : verified);
    }
    if (url.hostname !== "database.example.test") return null;
    const path = url.pathname;
    if (!path.startsWith("/auth/v1/admin/") && !["/rest/v1/rpc/admin_dashboard", "/rest/v1/rpc/admin_user_stats", "/rest/v1/security_events"].includes(path)) return null;
    assert.equal(new Headers(options.headers).get("apikey"), "test-secret");
    const body = options.body ? JSON.parse(options.body) : {};
    if (path === "/rest/v1/rpc/admin_dashboard") {
      assert.ok(body.p_days === undefined || [7, 30].includes(body.p_days));
      return Response.json(body.p_days === 30 ? [...earlier, ...days] : days);
    }
    if (path === "/rest/v1/rpc/admin_user_stats") return Response.json([{
      user_id: target.id, conversations: 18, tokens_week: 32000, tokens_today: 8000,
      unknown_week: 0, unknown_today: 0, blocked_attempts: 7,
    }]);
    if (path === "/auth/v1/admin/users") {
      assert.equal(options.method, "GET");
      const size = Number(url.searchParams.get("per_page"));
      const start = (Number(url.searchParams.get("page")) - 1) * size;
      return Response.json({ users: accounts.slice(start, start + size) });
    }
    if (path === "/rest/v1/security_events") {
      if (options.method === "POST") {
        assert.equal(body.user_id, testUser.id);
        assert.equal(body.user_email, testUser.email);
        assert.equal(body.target_user_id, target.id);
        assert.equal(body.target_email, target.email);
        const id = String(events.length + 1);
        events.push({ id, ...body, created_at: new Date().toISOString() });
        return Response.json({ id }, { status: 201 });
      }
      assert.equal(options.method, "PATCH");
      const event = events.find(row => url.searchParams.get("id") === "eq." + row.id);
      assert.equal(event?.target_user_id, target.id);
      Object.assign(event, body);
      return Response.json({ id: event.id });
    }
    assert.equal(path, "/auth/v1/admin/users/" + target.id);
    if (options.method === "PUT") {
      assert.equal(events.at(-1)?.target_user_id, target.id, "Require a durable audit record before Auth");
      assert.deepEqual(body, { ban_duration: target.banned_until ? "none" : "876000h" });
      target.banned_until = target.banned_until ? null : "2126-12-13T10:00:00Z";
    } else assert.equal(options.method, "GET");
    return Response.json(target);
  };
}
