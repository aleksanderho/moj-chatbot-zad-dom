import { sameOrigin } from "../../../../lib/request-origin.ts";
import { withUser } from "../../../../lib/auth.ts";

// Kept for the chat's preflight check. It no longer issues anonymous sessions.
export const POST = withUser(async (request: Request) => {
  if (!sameOrigin(request)) return new Response("Niedozwolone źródło żądania.", { status: 403 });
  return Response.json({ ok: true });
});
