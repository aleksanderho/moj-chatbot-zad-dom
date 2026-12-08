import "server-only";
import type { User } from "@supabase/supabase-js";
import { getSupabase } from "./supabase.ts";
import { authenticateRequest } from "./auth.ts";
import { usageRequest } from "./usage-context.ts";

export type SecurityKind = "odrzucone wejście" | "odrzucony dokument" | "zatrzymana odpowiedź" | "limit godzinowy" | "limit dzienny" | "brak dostępu";

// Reasons must be fixed application messages, never user input or provider errors.
export async function logSecurityEvent(user: Pick<User, "id" | "email"> | null, kind: SecurityKind, reason: string) {
  try {
    const { error } = await getSupabase().rpc("record_security_event", {
      p_user_id: user?.id ?? null, p_user_email: user?.email ?? null, p_kind: kind, p_reason: reason,
    }).abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error("Event unavailable");
  } catch {
    console.warn("[security] Nie udało się zapisać zdarzenia bezpieczeństwa.");
  }
}

export async function logCurrentSecurityEvent(kind: SecurityKind, reason: string) {
  const request = usageRequest();
  if (request) await logSecurityEvent((await authenticateRequest(request)).user, kind, reason);
}
