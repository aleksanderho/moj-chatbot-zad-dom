import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { authConfig } from "./config";
import { loginHref } from "../auth-navigation";
import { isBanned } from "../account-status";

export async function createClient() {
  const cookieStore = await cookies();
  const config = authConfig();
  if (!config) return null;
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies. proxy.ts refreshes them.
        }
      },
    },
  });
}

export const getPageSession = cache(async () => {
  const supabase = await createClient();
  if (!supabase) return null;
  try {
    const { data: { user }, error } = await supabase.auth.getUser();
    return error || !user?.email || user.is_anonymous || isBanned(user) ? null : { user, supabase };
  } catch { return null; }
});

export async function getPageUser() {
  return (await getPageSession())?.user ?? null;
}

export async function requirePageSession() {
  const session = await getPageSession();
  if (!session) redirect(loginHref((await headers()).get("x-app-return-to")));
  return session;
}

export async function requirePageUser() {
  return (await requirePageSession()).user;
}
