import "server-only";
import { z } from "zod";
import { isWebsiteUrl, websiteHost, type ReportResult } from "../app/misje/schema.ts";
import { missionSections, sectionsFor, type MissionDefinition } from "./missions.ts";

export type WebsiteSource = ReportResult["sources"][number] & { id: string };
export function websiteSources(url: string, sources: ReportResult["sources"]): WebsiteSource[] {
  const host = websiteHost(url);
  return sources.filter(source => isWebsiteUrl(source.url) && websiteHost(source.url) === host)
    .map((source, index) => ({ ...source, id: `s${index + 1}` }));
}

export function websiteOutputSchema(mission: MissionDefinition) {
  const item = z.strictObject({
    tekst: z.string().trim().min(1).max(2400).nullable(),
    zrodla: z.array(z.string().min(1)).max(10),
    brak: z.string().trim().min(1).max(600).nullable(),
  });
  return z.strictObject(Object.fromEntries(sectionsFor(mission).map(section => [section.key,
    z.array(item).min(section.minItems).max(section.maxItems),
  ])));
}
type WebsiteOutput = z.infer<ReturnType<typeof websiteOutputSchema>>;

export function websiteResult(mission: MissionDefinition, sources: WebsiteSource[], output?: WebsiteOutput): ReportResult {
  const knownIds = new Set(sources.map(source => source.id));
  const sections = !output ? missionSections(mission) : sectionsFor(mission).map(section => ({
    title: section.title, kind: section.kind,
    items: output[section.key].map(item => {
      if (!item.tekst) return `brak danych${item.brak ? ` — ${item.brak}` : ""}`;
      if (item.brak || !item.zrodla.length || !item.zrodla.every(id => knownIds.has(id))) return "brak danych — nie znaleziono źródła potwierdzającego tę informację na wskazanej stronie.";
      return item.tekst;
    }),
  }));
  return { kind: "report", sourceMode: "web", missionId: mission.id, name: mission.name,
    sources: sources.map(({ url, title }) => ({ url, title })), noSources: !sources.length, sections };
}
