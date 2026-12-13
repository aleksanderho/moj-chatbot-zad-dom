import "server-only";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { authorizeAdmin, isAdmin } from "./admin.ts";
import { isBanned } from "./account-status.ts";
import { getSupabase } from "./supabase.ts";

const count = z.int().nonnegative();
const stats = z.array(z.object({
  user_id: z.uuid(), conversations: count, blocked_attempts: count,
  tokens_week: count, tokens_today: count, unknown_week: count, unknown_today: count,
}));
const emptyStats = {
  conversations: 0, blocked_attempts: 0, tokens_week: 0, tokens_today: 0, unknown_week: 0, unknown_today: 0,
};

function protectedAccount(actor: User, target: User) {
  return actor.id.toLowerCase() === target.id.toLowerCase() || isAdmin(target);
}

async function listAccounts(actor: User) {
  const auth = getSupabase().auth.admin;
  const accounts = [];
  const seen = new Set<string>();
  const perPage = 100;
  for (let page = 1; ; page++) {
    const { data, error } = await auth.listUsers({ page, perPage });
    if (error) throw new Error("Auth unavailable");
    const previousSize = seen.size;
    for (const user of data.users) {
      if (seen.has(user.id)) continue;
      seen.add(user.id);
      if (user.deleted_at) continue;
      accounts.push({
        id: user.id, email: user.email ?? null, createdAt: user.created_at,
        lastSignIn: user.last_sign_in_at ?? null, banned: isBanned(user),
        protectedAccount: protectedAccount(actor, user),
      });
    }
    if (!data.users.length || (data.users.length < perPage && !data.nextPage && seen.size >= data.total)) break;
    if (previousSize === seen.size) throw new Error("Repeated Auth page");
  }
  return accounts;
}

export async function loadAdminUsers(user: User | null) {
  if (!await authorizeAdmin(user, "zarządzanie kontami") || !user) return { status: "denied" as const };
  try {
    const [accounts, result] = await Promise.all([
      listAccounts(user),
      getSupabase().rpc("admin_user_stats").abortSignal(AbortSignal.timeout(10000)),
    ]);
    if (result.error) throw new Error("Usage unavailable");
    const byId = new Map(stats.parse(result.data).map(({ user_id, ...row }) => [user_id, row]));
    const data = accounts.map(account => ({ ...account, ...(byId.get(account.id) ?? emptyStats) }));
    return { status: "ok" as const, data };
  } catch {
    return { status: "error" as const };
  }
}

export type AdminAccount = Extract<Awaited<ReturnType<typeof loadAdminUsers>>, { status: "ok" }>["data"][number];

const change = z.strictObject({ id: z.uuid().toLowerCase(), action: z.enum(["ban", "unban"]) });
const failed = (message: string) => ({ ok: false, message });

// Called only with the actor from requirePageUser(). The browser supplies no identities
// other than the target UUID. Resolve its current email and status directly from Auth.
export async function changeAccountStatus(actor: User | null, input: unknown) {
  if (!await authorizeAdmin(actor, "zarządzanie kontami") || !actor) return failed("Brak dostępu");
  const request = change.safeParse(input);
  if (!request.success) return failed("Nieprawidłowe konto lub działanie.");
  const { id, action } = request.data;
  const ban = action === "ban";
  const protectedMessage = "Nie można zmieniać blokady konta administratora.";
  if (actor.id.toLowerCase() === id) return failed(protectedMessage);
  let auditStarted = false;
  try {
    const db = getSupabase();
    const { data, error } = await db.auth.admin.getUserById(id);
    const target = data.user;
    if (error || !target || target.deleted_at || target.id.toLowerCase() !== id) {
      return failed("Nie udało się potwierdzić konta w Supabase Auth.");
    }
    if (protectedAccount(actor, target)) return failed(protectedMessage);
    if (isBanned(target) === ban) return failed("Stan konta już się zmienił. Sprawdź listę ponownie.");

    // Auth and PostgREST cannot share a transaction. Record both participants first,
    // so even a timeout after Auth commits leaves a durable, explicitly unconfirmed event.
    const pending = await db.from("security_events").insert({
      user_id: actor.id, user_email: actor.email,
      target_user_id: target.id, target_email: target.email ?? null,
      kind: ban ? "żądanie blokady" : "żądanie odblokowania",
      reason: "Brak potwierdzenia zmiany w Supabase Auth.",
    }).select("id").abortSignal(AbortSignal.timeout(10000)).single();
    const eventId = z.coerce.number().int().positive().safeParse(pending.data?.id);
    if (pending.error || !eventId.success) return failed("Dziennik jest niedostępny. Nie zmieniono stanu konta.");
    auditStarted = true;
    const updated = await db.auth.admin.updateUserById(id, { ban_duration: ban ? "876000h" : "none" });
    const account = updated.data.user;
    if (updated.error || !account || account.id.toLowerCase() !== id ||
        (account.banned_until != null && !Number.isFinite(Date.parse(account.banned_until))) ||
        isBanned(account) !== ban) {
      return failed("Supabase Auth nie potwierdził zmiany. Sprawdź stan konta.");
    }
    const reason = ban ? "Administrator zablokował konto." : "Administrator odblokował konto.";
    const saved = await db.from("security_events")
      .update({ kind: ban ? "blokada konta" : "odblokowanie konta", reason })
      .eq("id", eventId.data).eq("user_id", actor.id).eq("target_user_id", id)
      .select("id").abortSignal(AbortSignal.timeout(10000)).single();
    if (saved.error || !saved.data) return failed("Zmieniono stan konta. W dzienniku pozostało niepotwierdzone żądanie.");
    return { ok: true, message: ban ? "Zablokowano konto." : "Odblokowano konto." };
  } catch {
    return failed(auditStarted
      ? "Nie udało się potwierdzić wyniku. Sprawdź stan konta i dziennik."
      : "Nie udało się rozpocząć zmiany. Spróbuj ponownie.");
  }
}
