import "server-only";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { authorizeAdmin } from "./admin.ts";
import { getSupabase } from "./supabase.ts";
import { dailyTokenLimit } from "./rate-limit.ts";

const identity = { user_id: z.string().nullable(), user_email: z.string().nullable() };
const usage = z.object({ ...identity, input_tokens: z.number(), output_tokens: z.number(), total_tokens: z.number(), unknown_usage: z.number() });
const timestamp = z.iso.datetime({ offset: true });
const schema = z.object({
  starts_at: timestamp, resets_at: timestamp, generated_at: timestamp,
  daily_token_limit: z.number().int().positive(),
  logs: z.array(z.object({
    ...identity, id: z.string(), created_at: z.string(), kind: z.string(), reason: z.string(),
    target_user_id: z.string().nullish(), target_email: z.string().nullish(),
  })),
  alerts: z.array(z.object({ ...identity, kind: z.string(), last_at: z.string() })),
  token_alerts: z.array(usage),
  ranking: z.array(usage),
});

// The caller obtains this identity from Supabase Auth; check before any read.
export async function loadSecurityDashboard(user: User | null) {
  if (!await authorizeAdmin(user, "panel bezpieczeństwa")) return { status: "denied" as const };
  try {
    const { data, error } = await getSupabase().rpc("security_dashboard", { p_daily_limit: dailyTokenLimit() }).abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error("Dashboard unavailable");
    return { status: "ok" as const, data: schema.parse(data) };
  } catch { return { status: "error" as const }; }
}
