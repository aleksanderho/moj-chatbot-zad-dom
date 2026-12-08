import assert from "node:assert/strict";

// Test-only REST equivalent; production SQL is verified separately with PGlite.
const day = value => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date(value));
function bounds(now = Date.now()) {
  const start = new Date(`${day(now)}T00:00:00Z`).getTime();
  const midnight = stamp => {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Warsaw", timeZoneName: "longOffset" }).formatToParts(new Date(stamp)).find(p => p.type === "timeZoneName").value;
    return stamp - Number(offset.match(/GMT\+(\d+)/)[1]) * 3600000;
  };
  return { starts_at: new Date(midnight(start)).toISOString(), resets_at: new Date(midnight(start + 86400000)).toISOString() };
}
export function createUsageService() {
  const rows = [], events = [];
  const state = { fail: false, malformed: false, failUpdate: false, rows, events, calls: 0, reads: 0 };
  const record = (user_id, user_email, kind, reason) => {
    if (kind.startsWith("limit ") && events.some(event => event.user_id === user_id && event.kind === kind && Date.parse(event.created_at) > Date.now() - 600000)) return;
    events.push({ id: String(events.length + 1), created_at: new Date().toISOString(), user_id, user_email, kind, reason });
  };
  state.fetch = (input, options = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
    const resource = url.pathname.split("/").at(-1);
    if (!["reserve_api_usage", "record_security_event", "api_usage", "security_dashboard"].includes(resource)) return null;
    assert.equal(new Headers(options.headers).get("apikey"), process.env.SUPABASE_SECRET_KEY);
    if (state.fail) return Response.json({ message: "private failure" }, { status: 503 });
    const body = options.body ? JSON.parse(options.body) : {};
    if (resource === "record_security_event") {
      record(body.p_user_id, body.p_user_email, body.p_kind, body.p_reason);
      return new Response(null, { status: 204 });
    }
    if (resource === "api_usage") {
      if (state.failUpdate) return Response.json({ message: "private failure" }, { status: 503 });
      assert.equal(options.method, "PATCH");
      const row = rows.find(row => String(row.id) === url.searchParams.get("id")?.slice(3) && row.user_id === url.searchParams.get("user_id")?.slice(3));
      assert.ok(row, "Update only the reserved row of the authenticated user");
      Object.assign(row, body);
      return Response.json({ id: row.id });
    }
    if (resource === "security_dashboard") {
      state.reads++;
      const today = bounds();
      const todayEvents = events.filter(row => day(row.created_at) === day(Date.now()));
      const alerts = new Map(), ranking = new Map();
      for (const event of todayEvents) if (event.kind.startsWith("limit ")) alerts.set(`${event.user_id}:${event.kind}`, { ...event, last_at: event.created_at });
      for (const row of rows.filter(row => day(row.created_at) === day(Date.now()))) {
        const item = ranking.get(row.user_id) ?? { user_id: row.user_id, user_email: row.user_email, input_tokens: 0, output_tokens: 0, total_tokens: 0, unknown_usage: 0 };
        item.input_tokens += row.input_tokens ?? 0; item.output_tokens += row.output_tokens ?? 0;
        item.total_tokens = item.input_tokens + item.output_tokens;
        if (row.input_tokens === null || row.output_tokens === null) item.unknown_usage++;
        ranking.set(row.user_id, item);
      }
      const sorted = [...ranking.values()].sort((a,b) => b.total_tokens-a.total_tokens);
      return Response.json({ ...today, generated_at: new Date().toISOString(), daily_token_limit: body.p_daily_limit,
        token_alerts: sorted.filter(row => row.total_tokens >= Math.ceil(body.p_daily_limit * 0.8)),
        logs: events.toReversed().slice(0, 50), alerts: [...alerts.values()], ranking: sorted.slice(0,20) });
    }
    state.calls++;
    if (state.malformed) return Response.json({ allowed: "yes" });
    const own = rows.filter(row => row.user_id === body.p_user_id && row.created_at > Date.now() - 3600000).sort((a,b) => a.created_at-b.created_at);
    const tokens = rows.filter(row => row.user_id === body.p_user_id && day(row.created_at) === day(Date.now())).reduce((sum, row) => sum + (row.input_tokens ?? 0) + (row.output_tokens ?? 0), 0);
    const kind = tokens >= body.p_daily_limit ? "limit dzienny" : !body.p_existing_id && own.length >= body.p_limit ? "limit godzinowy" : null;
    if (kind) {
      const resets_at = kind === "limit dzienny" ? bounds().resets_at : new Date(own[own.length - body.p_limit].created_at + 3600000).toISOString();
      record(body.p_user_id, body.p_user_email, kind, "Wyczerpano limit.");
      return Response.json({ allowed: false, kind, resets_at, retry_after_seconds: Math.max(1, Math.ceil((Date.parse(resets_at) - Date.now()) / 1000)) });
    }
    let row = rows.find(row => String(row.id) === body.p_existing_id && row.user_id === body.p_user_id);
    if (!row) {
      row = { id: String(rows.length + 1), user_id: body.p_user_id, user_email: body.p_user_email, input_tokens: 0, output_tokens: 0, created_at: Date.now() };
      rows.push(row);
    }
    Object.assign(row, { endpoint: body.p_endpoint, model: body.p_model });
    return Response.json({ allowed: true, usage_id: row.id, retry_after_seconds: 0 });
  };
  return state;
}
