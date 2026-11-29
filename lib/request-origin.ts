// Next may construct request.url with its internal server hostname. Host retains
// the address used by this browser (including the port); forwarded hosts are not trusted here.
export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host");
  if (host && /^(?:\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i.test(host)) return new URL(`${url.protocol}//${host}`).origin;
  return url.origin;
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const source = new URL(origin);
    const destination = new URL(request.url);
    return source.host === (request.headers.get("host") ?? destination.host) && source.protocol === destination.protocol;
  } catch { return false; }
}
