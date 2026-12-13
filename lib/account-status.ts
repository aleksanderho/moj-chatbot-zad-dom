import "server-only";
import type { User } from "@supabase/supabase-js";

// Use the current Auth response, never a cached JWT claim or user metadata.
export function isBanned(user: Pick<User, "banned_until">) {
  if (user.banned_until == null) return false;
  const until = Date.parse(user.banned_until);
  return !Number.isFinite(until) || until > Date.now();
}
