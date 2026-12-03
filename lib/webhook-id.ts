import { createHash } from "node:crypto";

/** Osobny zakres kluczy: poza dodatnią sekwencją i ujemnymi datami crona. */
export function webhookBriefingId(eventId: string): number {
  // 52 bity + przesunięcie mieszczą się dokładnie w Number i PostgreSQL bigint.
  // Przy konflikcie zawsze porównujemy pełny event_id; kolizja nie daje cudzej notatki.
  const hash = createHash("sha256").update(eventId, "utf8").digest("hex");
  return -1_000_000_000 - Number.parseInt(hash.slice(0, 13), 16);
}
