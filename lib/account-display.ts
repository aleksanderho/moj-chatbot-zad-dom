import "server-only";
import type { User } from "@supabase/supabase-js";
import { isAdmin } from "./admin.ts";

export type AccountDisplay = { email: string; name: string | null; avatarUrl: string | null; isAdmin: boolean };

// Call only with the user returned by the server's auth.getUser().
// full_name and avatar_url were verified in a real Google identity on 2026-11-29.
// These are presentation fields only; authorization always uses the verified user.id.
export function accountDisplay(user: User): AccountDisplay {
  const google = user.identities?.find(identity => identity.provider === "google")?.identity_data;
  const name = typeof google?.full_name === "string" ? google.full_name.trim().slice(0, 200) || null : null;
  let avatarUrl: string | null = null;
  if (typeof google?.avatar_url === "string" && google.avatar_url.length <= 2048) {
    try {
      const url = new URL(google.avatar_url);
      if (url.protocol === "https:" && !url.username && !url.password &&
        (url.hostname === "googleusercontent.com" || url.hostname.endsWith(".googleusercontent.com"))) avatarUrl = url.toString();
    } catch { /* A missing or invalid avatar must not prevent login. */ }
  }
  return { email: user.email ?? "", name, avatarUrl, isAdmin: isAdmin(user) };
}
