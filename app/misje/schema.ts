import { z } from "zod";

export type MissionField = {
  id: string;
  label: string;
  type: "text" | "textarea" | "url";
  maxLength: number;
  minLength?: number;
  missingInputHint?: string;
  placeholder?: string;
  rows?: number;
  commaList?: { minItems: number; maxItems: number; itemMaxLength: number };
};
export type MissionOption = {
  id: string; name: string; description: string; fields: MissionField[];
  details?: { goal: string; tools: string; output: string; review: string };
};

export function splitCriteria(value: string) { return value.split(",").map(item => item.trim()); }
export function missionFieldError(field: MissionField, value: string) {
  const text = value.trim();
  if (!text) return field.missingInputHint ?? `Uzupełnij pole „${field.label}”.`;
  if (field.minLength && text.length < field.minLength) return `Pole „${field.label}” jest za krótkie: wpisz co najmniej ${field.minLength} znaków. ${field.missingInputHint ?? ""}`.trim();
  if (text.length > field.maxLength) return `Pole „${field.label}” może mieć najwyżej ${field.maxLength} znaków.`;
  if (field.type === "url" && !isWebsiteUrl(text)) return "Podaj pełny link do publicznej strony, zaczynający się od https:// lub http://, bez danych logowania.";
  if (field.commaList) {
    const items = splitCriteria(text);
    const { minItems, maxItems, itemMaxLength } = field.commaList;
    if (items.length < minItems || items.length > maxItems || items.some(item => !item)) return `Wpisz od ${minItems} do ${maxItems} kryteriów, oddzielonych przecinkami, bez pustych pozycji.`;
    if (items.some(item => item.length > itemMaxLength)) return `Każde kryterium może mieć najwyżej ${itemMaxLength} znaków.`;
    if (new Set(items.map(item => item.toLocaleLowerCase("pl"))).size !== items.length) return "Każde kryterium wpisz tylko raz.";
  }
  return "";
}

export function isSourceUrl(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}

export function websiteHost(value: string) { return new URL(value).hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, ""); }
export function isWebsiteUrl(value: string) {
  if (!isSourceUrl(value)) return false;
  const url = new URL(value);
  const host = websiteHost(value);
  // Only public website names are sent to the search provider. The app does not fetch arbitrary URLs.
  return !url.port && host.includes(".") && !/^[\d.]+$/.test(host) && !host.includes(":")
    && !/(^|\.)(localhost|local|internal|test|invalid|example|home|lan|onion)$/.test(host);
}

const resultBase = {
  missionId: z.string().min(1),
  name: z.string().min(1),
  sources: z.array(z.strictObject({ title: z.string().min(1), url: z.string().refine(isSourceUrl) })),
  noSources: z.boolean(),
};
export const reportResultSchema = z.strictObject({
  ...resultBase,
  kind: z.literal("report"),
  sourceMode: z.enum(["web", "input"]).default("web"),
  sections: z.array(z.strictObject({
    title: z.string().min(1), kind: z.enum(["paragraph", "bullets"]), items: z.array(z.string().min(1)),
  })).min(1),
});
export const comparisonResultSchema = z.strictObject({
  ...resultBase,
  kind: z.literal("comparison"),
  companies: z.array(z.string().min(1)).length(3),
  rows: z.array(z.strictObject({ criterion: z.string().min(1), values: z.array(z.string().min(1)).length(3) })).min(2).max(5),
  recommendation: z.strictObject({ company: z.string().nullable(), reason: z.string().min(1) }),
});
const clarificationResultSchema = z.strictObject({
  ...resultBase,
  kind: z.literal("clarification"),
  message: z.string().min(1),
  missing: z.array(z.string().min(1)).min(1).max(5),
});
export const missionResultSchema = z.discriminatedUnion("kind", [reportResultSchema, comparisonResultSchema, clarificationResultSchema]);
export type MissionResult = z.infer<typeof missionResultSchema>;
export type ReportResult = z.infer<typeof reportResultSchema>;
export type ComparisonResult = z.infer<typeof comparisonResultSchema>;
