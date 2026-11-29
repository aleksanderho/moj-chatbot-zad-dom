import "server-only";
import { createServerClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { authConfig } from "./config.ts";

// A separate client and cookie jar for every request, including Route Handlers.
export function createRequestClient(request: Request) {
  const config = authConfig();
  const responseHeaders = new Headers({ "Cache-Control": "private, no-store" });
  const jar = new Map(parseCookieHeader(request.headers.get("cookie") ?? "").map(({ name, value }) => [name, value]));
  const supabase = config ? createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => Array.from(jar, ([name, value]) => ({ name, value })),
      setAll(cookiesToSet, headers) {
        for (const { name, value, options } of cookiesToSet) {
          jar.set(name, value);
          responseHeaders.append("Set-Cookie", serializeCookieHeader(name, value, options));
        }
        Object.entries(headers).forEach(([name, value]) => responseHeaders.set(name, value));
      },
    },
  }) : null;
  function finish(response: Response) {
    responseHeaders.forEach((value, name) => {
      if (name !== "set-cookie") response.headers.set(name, value);
    });
    responseHeaders.getSetCookie().forEach(value => response.headers.append("Set-Cookie", value));
    return response;
  }
  return { supabase, finish };
}
