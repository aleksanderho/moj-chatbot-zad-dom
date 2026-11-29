const internalOrigin = "https://app.invalid";

// Never pass an untrusted return address to redirects or browser navigation.
export function safeReturnTo(value: unknown): string {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020\u007f]/u.test(value)) return "/";
  try {
    const url = new URL(value, internalOrigin);
    const path = decodeURIComponent(url.pathname);
    if (url.origin !== internalOrigin || path.startsWith("//") || /[\\\u0000-\u0020\u007f]/u.test(path) || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/iu.test(path)) return "/";
    if (/^\/(?:login|auth|api|_next)(?:\/|$)/u.test(path)) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return "/"; }
}

export function loginHref(returnTo: unknown): string {
  return `/login?${new URLSearchParams({ next: safeReturnTo(returnTo) })}`;
}
