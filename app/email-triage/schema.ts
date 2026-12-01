import { z } from "zod";

export const MAX_EMAILS = 10;
export const MAX_EMAIL_LENGTH = 20000;
export const MAX_BATCH_LENGTH = MAX_EMAILS * MAX_EMAIL_LENGTH + 100;
export const SIGNATURE = "Zespół obsługi";

export const emailTriageSchema = z.strictObject({
  nadawca: z.string().trim().min(1).max(500),
  temat: z.string().trim().min(1).max(500),
  kategoria: z.enum(["oferta i ceny", "problem techniczny", "płatności", "reklamacja", "inne"]),
  priorytet: z.enum(["wysoki", "średni", "niski"]),
  uzasadnienie: z.string().trim().min(1).max(1000),
  szkic: z.string().trim().min(1).max(6000),
});

function sentenceCount(text: string) {
  // Punctuation in a missing fact (e.g. "termin dla zamówienia nr. 123")
  // is part of the marker, not another sentence of the reply.
  const prose = text.replace(/\[DO UZUPEŁNIENIA: [^\]\n]+\]/g, "informacja do uzupełnienia");
  const segments = new Intl.Segmenter("pl", { granularity: "sentence" }).segment(prose);
  return Array.from(segments).filter(segment => segment.segment.trim()).length;
}

// Validate prose separately from the JSON Schema sent to the provider.
export const validatedEmailTriageSchema = emailTriageSchema.superRefine((value, context) => {
  if (sentenceCount(value.uzasadnienie) !== 1 || !/[.!?]$/.test(value.uzasadnienie)) {
    context.addIssue({ code: "custom", path: ["uzasadnienie"], message: "Uzasadnienie musi być jednym zdaniem." });
  }
  const signature = new RegExp(`\\n[ \\t]*${SIGNATURE}$`);
  const body = value.szkic.replace(signature, "").trim();
  const count = sentenceCount(body);
  if (!signature.test(value.szkic) || count < 3 || count > 5 || !/[.!?]$/.test(body)) {
    context.addIssue({ code: "custom", path: ["szkic"], message: "Szkic musi mieć 3–5 zdań i podpis Zespół obsługi w osobnej linii." });
  }
});

export const triageCardSchema = z.discriminatedUnion("ok", [
  z.strictObject({ index: z.number().int().min(0).max(MAX_EMAILS - 1), ok: z.literal(true), result: validatedEmailTriageSchema,
    sources: z.array(z.strictObject({ sourceId: z.string().min(1), title: z.string().min(1) })).max(3),
    knowledgeWarning: z.string().nullable(),
  }),
  z.strictObject({ index: z.number().int().min(0).max(MAX_EMAILS - 1), ok: z.literal(false), error: z.string().min(1) }),
]);
export const triageResponseSchema = z.strictObject({ results: z.array(triageCardSchema).min(1).max(MAX_EMAILS) });
export type TriageCard = z.infer<typeof triageCardSchema>;
