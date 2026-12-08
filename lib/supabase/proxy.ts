import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "./config";
import { loginHref, safeReturnTo } from "../auth-navigation";

export async function updateSession(request: NextRequest) {
  const returnTo = safeReturnTo(request.nextUrl.pathname + request.nextUrl.search);
  function nextResponse() {
    const headers = new Headers(request.headers);
    // Overwrite any incoming value; used only for a safe navigation destination.
    headers.set("x-app-return-to", returnTo);
    return NextResponse.next({ request: { headers } });
  }
  let response = nextResponse();
  const config = authConfig();
  let signedIn = false;
  if (config) {
    const supabase = createServerClient(config.url, config.key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          const previous = response;
          response = nextResponse();
          previous.cookies.getAll().forEach(cookie => response.cookies.set(cookie));
          for (const name of ["cache-control", "expires", "pragma"]) {
            const value = previous.headers.get(name);
            if (value) response.headers.set(name, value);
          }
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });
    try {
      const { data, error } = await supabase.auth.getClaims();
      signedIn = !error && Boolean(data?.claims.sub) && data?.claims.is_anonymous !== true;
    } catch { /* Invalid or expired credentials never grant access. */ }
  }
  const path = request.nextUrl.pathname;
  // API handlers return 401 themselves; a redirect would hide that status.
  const isApi = path === "/api" || path.startsWith("/api/");
  const isLogin = path === "/login" || path === "/login/confirm" || path === "/auth/google" || path === "/auth/callback";
  // Only the furniture/welcome pages and authentication routes are public.
  const isWelcome = path === "/" || path === "/meble";
  if (!signedIn && !isApi && !isLogin && !isWelcome) {
    const redirect = NextResponse.redirect(new URL(loginHref(returnTo), request.url));
    response.cookies.getAll().forEach(cookie => redirect.cookies.set(cookie));
    for (const name of ["cache-control", "expires", "pragma"]) {
      const value = response.headers.get(name);
      if (value) redirect.headers.set(name, value);
    }
    response = redirect;
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
