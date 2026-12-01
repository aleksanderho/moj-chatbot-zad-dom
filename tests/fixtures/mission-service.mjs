// Test-only search and report responses. No external service is contacted.
export const reportContent = () => ({
  podsumowanie: ["Temat został sprawdzony w dostępnych źródłach.", "Zebrane materiały opisują kilka sposobów działania.", "Wybór rozwiązania zależy od potrzeb odbiorcy."],
  informacje: ["Pierwszy materiał opisuje dostępne rozwiązania.", "Drugi materiał podaje przykłady zastosowań.", "Źródła zwracają uwagę na koszty wdrożenia.", "Skuteczność zależy od warunków zastosowania."],
  wnioski: ["Warto porównać opisane możliwości.", "Przed decyzją należy sprawdzić szczegóły w źródłach."],
});
export const missionSearchSources = [
  { url: "https://example.org/report", title: "Przegląd rozwiązań" },
  { url: "https://example.net/data", title: "Dane i przykłady" },
];
export const comparisonContent = (criteria = ["cena", "integracje"]) => ({
  kryteria: Object.fromEntries(criteria.map((criterion, index) => [`kryterium_${index + 1}`, Object.fromEntries([1, 2, 3].map(company => [
    `firma_${company}`, { wartosc: `Potwierdzone informacje: ${criterion}, firma ${company}.`, zrodla: [`f${company}-z1`] },
  ]))])),
  rekomendacja: { firma: "firma_1", uzasadnienie: "Pierwsza firma najlepiej odpowiada wskazanym kryteriom na podstawie zebranych informacji.", zrodla: ["f1-z1"] },
});
export const furnitureUrl = "https://meble.example.org/kategorie/sofy/";
export const furnitureTask = "Znajdź bestseller w tej kategorii, sprawdź opinie klientów i zaproponuj ulepszenia produktu.";
export const furnitureSearchNotes = "Sofa Lipa ma 240 opinii. Klienci chwalą wygodne siedzisko i wskazują nieczytelną instrukcję montażu. Brak danych o sprzedaży, rankingu i konkurencji.";
export const furnitureSearchSources = [{ url: "https://meble.example.org/sofa-lipa", title: "Sofa Lipa — karta produktu i opinie" }];
export const furnitureContent = () => ({
  bestseller: [{ tekst: "Sofa Lipa jest kandydatem do analizy: ma 240 opinii. Ranking sprzedaży, liczba sprzedanych sztuk, okres i zakres danych: brak danych. Nie można potwierdzić statusu bestsellera na podstawie znalezionych danych.", zrodla: ["s1"], brak: null }],
  mocne_strony: [{ tekst: "Klienci chwalą wygodne siedzisko.", zrodla: ["s1"], brak: null }, { tekst: null, zrodla: [], brak: "przewagi nad konkurencją nie są potwierdzone." }],
  slabe_strony: [{ tekst: "Problem z opinii: nieczytelna instrukcja montażu. Propozycja ulepszenia: dodać ponumerowane ilustracje i sprawdzić ich czytelność z klientami.", zrodla: ["s1"], brak: null }],
});

export function missionProviderResponse(content, sources = [], finishReason = "stop") {
  return Response.json({ id: "mission-test", object: "chat.completion", created: 1, model: "test/model", choices: [{
    index: 0, message: { role: "assistant", content: typeof content === "string" ? content : JSON.stringify(content),
      annotations: sources.map(source => ({ type: "url_citation", url_citation: source })),
    }, finish_reason: finishReason,
  }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
}

export async function missionService(_url, options = {}) {
  const body = JSON.parse(options.body ?? "null");
  if (!body?.messages) return null;
  let prompt;
  try { prompt = JSON.parse(body.messages.at(-1).content); } catch { return null; }
  if (!prompt?.misja && !prompt?.strona && !["mission_result", "company_comparison", "website_analysis"].includes(body.response_format?.json_schema?.name)) return null;
  await new Promise(resolve => setTimeout(resolve, 200));
  if (prompt.strona) {
    if (prompt.zadanie.startsWith("AWARIA_TESTOWA")) return Response.json({ error: { code: 503, message: "private-provider-error" } }, { status: 503 });
    return body.response_format?.json_schema?.name === "website_analysis" ? missionProviderResponse(furnitureContent())
      : missionProviderResponse(furnitureSearchNotes, prompt.zadanie.startsWith("BRAK_TESTOWY") ? [] : furnitureSearchSources);
  }
  if (prompt.firma === "AWARIA_TESTOWA") return Response.json({ error: { code: 503, message: "private-provider-error" } }, { status: 503 });
  if (prompt.firma) return missionProviderResponse(`Notatki o firmie ${prompt.firma}.`, prompt.firma === "BRAK_TESTOWY" ? [] : [{ url: `https://example.org/${encodeURIComponent(prompt.firma)}`, title: `Źródło: ${prompt.firma}` }]);
  if (body.response_format?.json_schema?.name === "company_comparison") return missionProviderResponse(comparisonContent(prompt.kryteria));
  if (prompt.dane?.temat === "AWARIA_TESTOWA") return Response.json({ error: { code: 503, message: "private-provider-error" } }, { status: 503 });
  if (prompt.misja) return missionProviderResponse("Notatki ze znalezionych materiałów.", prompt.dane?.temat === "BRAK_TESTOWY" ? [] : missionSearchSources);
  return missionProviderResponse(reportContent());
}
