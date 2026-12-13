import "server-only";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { authorizeAdmin } from "./admin.ts";
import { getSupabase } from "./supabase.ts";
import { estimateCost } from "./model-prices.ts";

export type DashboardPeriod = 7 | 30;
const count = z.int().nonnegative();
const dailyReport = z.object({
  date: z.iso.date(), users: count, conversations: count,
  usage: z.array(z.object({
    model: z.string().nullable(), input_tokens: count, output_tokens: count, unknown_usage: count,
    // Older seven-day reports do not count fully metered calls per model.
    metered_calls: count.optional(),
  })),
});

export function summarizeDashboard(input: unknown, period: DashboardPeriod) {
  const rows = z.array(dailyReport).length(period).parse(input);
  const days = rows.map(({ date, users, conversations, usage }) => {
    let inputTokens = 0, outputTokens = 0, unknown = 0, estimate = 0;
    let unpriced: number | null = 0;
    for (const row of usage) {
      inputTokens += row.input_tokens;
      outputTokens += row.output_tokens;
      unknown += row.unknown_usage;
      const price = estimateCost(row.model, row.input_tokens, row.output_tokens);
      // Incomplete calls never occur in metered_calls, even for an unknown model.
      if (unpriced !== null) {
        unpriced += row.unknown_usage;
        if (price === null) unpriced = row.metered_calls === undefined ? null : unpriced + row.metered_calls;
      }
      if (price !== null) estimate += price;
    }
    const tokens = inputTokens + outputTokens;
    const cost = unpriced === 0 ? estimate : null;
    return { date, users, conversations, tokens, inputTokens, outputTokens, unknown, unpriced, cost };
  });
  const total = {
    users: 0, conversations: 0, tokens: 0, inputTokens: 0, outputTokens: 0, unknown: 0,
    unpriced: 0 as number | null, cost: 0 as number | null,
  };
  for (const day of days) {
    total.users += day.users;
    total.conversations += day.conversations;
    total.tokens += day.tokens;
    total.inputTokens += day.inputTokens;
    total.outputTokens += day.outputTokens;
    total.unknown += day.unknown;
    total.unpriced = total.unpriced === null || day.unpriced === null ? null : total.unpriced + day.unpriced;
    total.cost = total.cost === null || day.cost === null ? null : total.cost + day.cost;
  }
  if (!total.tokens) total.cost = null;
  return { days, total };
}

export type AdminDay = ReturnType<typeof summarizeDashboard>["days"][number];

export async function loadAdminDashboard(user: User | null, period: DashboardPeriod = 7) {
  if (!await authorizeAdmin(user, "panel administratora")) return { status: "denied" as const };
  try {
    // The database defaults to seven days, including before the periods migration.
    const params = period === 7 ? {} : { p_days: period };
    const { data, error } = await getSupabase().rpc("admin_dashboard", params).abortSignal(AbortSignal.timeout(10000));
    if (error?.code === "PGRST202" && period === 30) return { status: "migration" as const };
    if (error) throw new Error("Dashboard unavailable");
    return { status: "ok" as const, data: summarizeDashboard(data, period) };
  } catch {
    return { status: "error" as const };
  }
}
