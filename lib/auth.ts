import "server-only";
import type { User, SupabaseClient } from "@supabase/supabase-js";
import { createRequestClient } from "./supabase/request.ts";
import { withUsageContext } from "./usage-context.ts";
import { isBanned } from "./account-status.ts";

async function verifyRequest(request: Request) {
  const { supabase, finish } = createRequestClient(request);
  let user: User | null = null;
  if (supabase) {
    try {
      // getUser verifies the token with Supabase Auth, including revoked sessions.
      const { data, error } = await supabase.auth.getUser();
      if (!error && data.user?.email && !data.user.is_anonymous && !isBanned(data.user)) user = data.user;
    } catch { /* Fail closed: never continue to the database or model. */ }
  }
  return { user, supabase: user ? supabase : null, finish };
}

const requests = new WeakMap<Request, ReturnType<typeof verifyRequest>>();
export function authenticateRequest(request: Request) {
  let result = requests.get(request);
  if (!result) { result = verifyRequest(request); requests.set(request, result); }
  return result;
}

export function withUser(handler: (request: Request, user: User, supabase: SupabaseClient) => Promise<Response>) {
  return async (request: Request) => {
    const { user, supabase, finish } = await authenticateRequest(request);
    if (!user || !supabase) return finish(Response.json({ error: "Sesja wygasła. Zaloguj się ponownie." }, { status: 401 }));
    return finish(await withUsageContext(request, () => handler(request, user, supabase)));
  };
}
