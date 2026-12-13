import { createRequestClient } from "../../../lib/supabase/request.ts";
import { loginHref, safeReturnTo } from "../../../lib/auth-navigation.ts";
import { requestOrigin } from "../../../lib/request-origin.ts";
import { isBanned } from "../../../lib/account-status.ts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = requestOrigin(request);
  const returnTo = safeReturnTo(url.searchParams.get("next"));
  const code = url.searchParams.get("code");
  const flowId = url.searchParams.get("sb_flow_id");
  const { supabase, finish } = createRequestClient(request);
  if (code && supabase && !url.searchParams.has("error") && !url.searchParams.has("error_code")) {
    try {
      const { error } = await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
      if (!error) {
        const { data: { user }, error: verificationError } = await supabase.auth.getUser();
        if (!verificationError && user?.email && !user.is_anonymous && !isBanned(user)) {
          return finish(new Response(null, { status: 303, headers: { Location: new URL(returnTo, origin).toString() } }));
        }
      }
    } catch { /* Return only a fixed, Polish error through /login. */ }
  }
  const failed = new URL(loginHref(returnTo), origin);
  failed.searchParams.set("error", "google");
  return finish(new Response(null, { status: 303, headers: { Location: failed.toString() } }));
}
