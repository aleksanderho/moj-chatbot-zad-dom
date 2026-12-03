import { z } from "zod";

// Zachowujemy także dodatkowe pola zdarzenia, bez zmieniania jego treści.
export const webhookEventSchema = z.looseObject({
  event_id: z.string().refine(value => value.trim().length > 0),
  type: z.string().refine(value => value.trim().length > 0),
  data: z.record(z.string(), z.unknown()),
});

export type WebhookEvent = z.infer<typeof webhookEventSchema>;
