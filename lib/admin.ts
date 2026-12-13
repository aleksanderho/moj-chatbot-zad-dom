import "server-only";
import type { User } from "@supabase/supabase-js";
import { logSecurityEvent } from "./security-events.ts";
import { isBanned } from "./account-status.ts";

// Only pass the identity verified by Supabase Auth, never form data or metadata.
export function isAdmin(user: Pick<User, "email">) {
  const email = user.email?.trim().toLowerCase();
  return Boolean(email && (process.env.ADMIN_EMAILS ?? "").split(",")
    .map(value => value.trim().toLowerCase()).filter(Boolean).includes(email));
}
export const adminDenied = "Brak dostępu. Dokumenty może dodawać tylko administrator.";

export async function authorizeAdmin(user: User | null, area: "panel bezpieczeństwa" | "baza wiedzy" | "panel administratora" | "zarządzanie kontami") {
  if (user && !user.is_anonymous && !isBanned(user) && isAdmin(user)) return true;
  await logSecurityEvent(user, "brak dostępu", `Odmowa dostępu: ${area}. Wymagane konto administratora.`);
  return false;
}
