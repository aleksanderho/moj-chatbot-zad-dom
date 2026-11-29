import { createRequestClient } from "../../../lib/supabase/request.ts";
import { loginHref, safeReturnTo } from "../../../lib/auth-navigation.ts";

// Public auth callback, outside app/api. No application data is read here.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const returnTo = safeReturnTo(url.searchParams.get("next"));
  const { supabase, finish } = createRequestClient(request);
  if (code && supabase) {
    try {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return finish(new Response(null, { status: 303, headers: { Location: new URL(returnTo, url).toString() } }));
    } catch { /* Show a Polish error without exposing Auth internals. */ }
  }
  const failed = new URL(loginHref(returnTo), url);
  failed.searchParams.set("error", "confirmation");
  return finish(new Response(null, { status: 303, headers: { Location: failed.toString() } }));
}
