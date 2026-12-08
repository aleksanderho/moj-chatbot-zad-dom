// Test-only REST service: models RLS and database defaults, never a production client.
import assert from "node:assert/strict";
import { authResponse } from "../auth-fixtures.mjs";

export function createUserDataService({ beforeWrite } = {}) {
  const tables = { conversations: [], messages: [], user_profiles: [], notes: [] };
  const requests = [];
  async function fetch(input, options = {}) {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    if (!url.pathname.startsWith("/rest/v1/")) return null;
    const table = url.pathname.split("/").at(-1);
    if (!(table in tables)) return null;
    assert.equal(url.hostname, "auth-test.example.test", "Private data must use the user's Supabase client");
    const headers = new Headers(options.headers);
    assert.equal(headers.get("apikey"), "sb_publishable_test_only", "Never use the secret key for private tables");
    const auth = authResponse("https://auth-test.example.test/auth/v1/user", { headers });
    if (auth.status !== 200) return Response.json({ message: "RLS: no user" }, { status: 403 });
    const user = await auth.json();
    const method = options.method ?? "GET";
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({ table, method, userId: user.id, body: structuredClone(body) });
    if (body) for (const row of Array.isArray(body) ? body : [body]) {
      assert.equal(Object.hasOwn(row, "user_id"), false, "user_id must come from auth.uid() in the database");
      assert.equal(Object.hasOwn(row, "owner_id"), false, "Legacy cookie ownership is removed");
    }
    const intercepted = await beforeWrite?.({ table, method, body, user, tables, url });
    if (intercepted) return intercepted;
    const records = tables[table];
    const matches = row => row.user_id === user.id && [...url.searchParams].every(([key, value]) => {
      if (!value.startsWith("eq.")) return true;
      return (typeof row[key] === "object" ? JSON.stringify(row[key]) : String(row[key])) === value.slice(3);
    });
    let selected = records.filter(matches);
    if (method === "POST") {
      const values = Array.isArray(body) ? body : [body];
      for (const row of values) {
        const existing = records.find(record => table === "user_profiles" ? record.user_id === user.id : record.id === row.id);
        if (existing && (existing.user_id !== user.id || !headers.get("prefer")?.includes("resolution=ignore-duplicates"))) {
          return Response.json({ code: "23505", message: "Conflict" }, { status: 409 });
        }
        if (table === "messages" && !tables.conversations.some(conversation => conversation.id === row.conversation_id && conversation.user_id === user.id)) {
          return Response.json({ code: "42501", message: "RLS" }, { status: 403 });
        }
      }
      for (const row of values) {
        if (records.some(record => table === "user_profiles" ? record.user_id === user.id : record.id === row.id)) continue;
        records.push({ id: table === "user_profiles" || table === "notes" ? records.length + 1 : row.id, name: null, preferences: {}, ...row,
          user_id: user.id, created_at: new Date(Date.now() + records.length).toISOString(), position: records.length + 1 });
      }
      return new Response(null, { status: 201 });
    }
    if (method === "PATCH") for (const row of selected) Object.assign(row, body);
    if (method === "DELETE") {
      for (const row of selected) {
        records.splice(records.indexOf(row), 1);
        if (table === "conversations") for (let i = tables.messages.length - 1; i >= 0; i--) {
          if (tables.messages[i].conversation_id === row.id) tables.messages.splice(i, 1);
        }
      }
    }
    if (method !== "GET" && !url.searchParams.has("select")) return new Response(null, { status: 204 });
    const order = url.searchParams.get("order");
    if (order) {
      const [column, direction] = order.split(",")[0].split(".");
      selected = selected.toSorted((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (direction === "desc" ? -1 : 1));
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    selected = selected.slice(offset, url.searchParams.has("limit") ? offset + Number(url.searchParams.get("limit")) : undefined);
    const columns = url.searchParams.get("select");
    selected = selected.map(row => Object.fromEntries((columns?.match(/messages\(count\)|[^,]+/g) ?? Object.keys(row)).map(key =>
      key === "messages(count)" ? ["messages", [{ count: tables.messages.filter(message => message.conversation_id === row.id && message.user_id === user.id).length }]] : [key, row[key]])));
    if (headers.get("accept")?.includes("vnd.pgrst.object")) {
      if (selected.length !== 1) return Response.json({ code: "PGRST116", details: `The result contains ${selected.length} rows`, message: "Not one row" }, { status: 406 });
      return Response.json(selected[0]);
    }
    return Response.json(selected);
  }
  return { tables, requests, fetch };
}
