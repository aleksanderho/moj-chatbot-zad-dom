import { createRequestClient } from "../../../lib/supabase/request.ts";
import { loginHref, safeReturnTo } from "../../../lib/auth-navigation.ts";
import { requestOrigin, sameOrigin } from "../../../lib/request-origin.ts";

export const dynamic = "force-dynamic";

// Public login entry, outside app/api. The provider and callback path are server-controlled.
export async function POST(request: Request) {
  const origin = requestOrigin(request);
  const { supabase, finish } = createRequestClient(request);
  let returnTo = "/";
  try {
    if (!sameOrigin(request) || request.headers.get("sec-fetch-site") === "cross-site") throw new Error("origin");
    const fields = await request.formData();
    returnTo = safeReturnTo(fields.get("next"));
    if (!supabase) throw new Error("configuration");
    const callback = new URL("/auth/callback", origin);
    callback.searchParams.set("next", returnTo);
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callback.toString(), skipBrowserRedirect: true },
    });
    if (!error && data.url) return finish(new Response(null, { status: 303, headers: { Location: data.url } }));
  } catch { /* Never put provider messages or credentials in the URL or response. */ }
  const failed = new URL(loginHref(returnTo), origin);
  failed.searchParams.set("error", "google");
  return finish(new Response(null, { status: 303, headers: { Location: failed.toString() } }));
}
