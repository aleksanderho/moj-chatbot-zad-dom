import "server-only";
import { z } from "zod";
import { splitCriteria, type ComparisonResult, type MissionResult } from "../app/misje/schema.ts";
import type { MissionDefinition } from "./missions.ts";

export const companyKeys = ["firma_1", "firma_2", "firma_3"] as const;
export function comparisonInput(mission: MissionDefinition, input: Record<string, string>) {
  if (!mission.comparison) throw new Error("Nie zdefiniowano porównania.");
  return { companies: mission.comparison.companyFields.map(key => input[key]), criteria: splitCriteria(input[mission.comparison.criteriaField]) };
}
export type CompanyResearch = { company: string; notes: string; sources: (MissionResult["sources"][number] & { id: string })[] };

// Every criterion and every company is a required key. Labels come from input, never from the model.
export function comparisonOutputSchema(criteria: string[]) {
  const cell = z.strictObject({ wartosc: z.string().trim().min(1).max(1000).nullable(), zrodla: z.array(z.string().min(1)).max(10) });
  const columns = z.strictObject({ firma_1: cell, firma_2: cell, firma_3: cell });
  return z.strictObject({
    kryteria: z.strictObject(Object.fromEntries(criteria.map((criterion, index) => [`kryterium_${index + 1}`, columns.describe(criterion)]))),
    rekomendacja: z.strictObject({ firma: z.enum(companyKeys).nullable(), uzasadnienie: z.string().trim().min(1).max(1000), zrodla: z.array(z.string().min(1)).max(10) }),
  });
}
type ComparisonOutput = z.infer<ReturnType<typeof comparisonOutputSchema>>;

export function comparisonResult(mission: MissionDefinition, companies: string[], criteria: string[], research: CompanyResearch[], output?: ComparisonOutput): ComparisonResult {
  const sources = [...new Map(research.flatMap(item => item.sources).map(({ url, title }) => [url, { url, title }])).values()];
  const knownIds = new Set(research.flatMap(item => item.sources.map(source => source.id)));
  const cellIds = new Set<string>();
  const rows = criteria.map((criterion, rowIndex) => ({
    criterion,
    values: companyKeys.map((key, companyIndex) => {
      const cell = output?.kryteria[`kryterium_${rowIndex + 1}`][key];
      const allowed = new Set(research[companyIndex].sources.map(source => source.id));
      if (!cell?.wartosc || /^brak danych[.!]?$/i.test(cell.wartosc) || !cell.zrodla.length || !cell.zrodla.every(id => allowed.has(id))) return "brak danych";
      cell.zrodla.forEach(id => cellIds.add(id));
      return cell.wartosc;
    }),
  }));
  const recommendation = output?.rekomendacja;
  // Do not rank missing data as zero or let an unsupported recommendation survive sanitization.
  const complete = rows.every(row => row.values.every(value => value !== "brak danych"));
  const supported = recommendation?.firma && complete && recommendation.zrodla.length && recommendation.zrodla.every(id => knownIds.has(id) && cellIds.has(id));
  return {
    kind: "comparison", missionId: mission.id, name: mission.name, companies, rows, sources, noSources: !sources.length,
    recommendation: supported ? { company: companies[companyKeys.indexOf(recommendation.firma!)], reason: recommendation.uzasadnienie } : {
      company: null,
      reason: !sources.length ? "Wyszukiwanie nie zwróciło źródeł, więc nie ma podstaw do wskazania najlepszej firmy lub produktu."
        : !complete ? "Brakuje potwierdzonych informacji dla części kryteriów, więc przed wyborem należy uzupełnić dane."
        : "Zebrane informacje nie wskazują jednoznacznego zwycięzcy, więc przed wyborem należy ustalić znaczenie poszczególnych kryteriów.",
    },
  };
}
