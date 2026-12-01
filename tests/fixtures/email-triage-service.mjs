// Synthetic replies used only in tests; no model or mail service is contacted.
export const triageResult = (overrides = {}) => ({
  nadawca: "Anna <anna@example.test>",
  temat: "Pytanie o ofertę",
  kategoria: "oferta i ceny",
  priorytet: "niski",
  uzasadnienie: "Mail dotyczy ogólnego pytania o ofertę bez wskazanego pilnego terminu.",
  szkic: "Dziękujemy za wiadomość i zainteresowanie ofertą. Cena oraz dostępność zostaną sprawdzone. Prosimy o wskazanie interesującego modelu.\n\nZespół obsługi",
  ...overrides,
});

export function triageProviderResponse(result, finishReason = "stop", refusal) {
  const output = { wymaga_wiedzy: false, wykorzystane_zrodla: [], brakujace_informacje: [], ...result };
  return Response.json({ id: "triage-test", object: "chat.completion", created: 1, model: "test/model", choices: [{
    index: 0, message: { role: "assistant", content: JSON.stringify(output), ...(refusal ? { refusal } : {}) }, finish_reason: finishReason,
  }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } });
}

export async function triageService(url, options = {}) {
  if (url.pathname === "/api/v1/models") return Response.json({ data: [{ id: "test/model", supported_parameters: ["structured_outputs"] }] });
  const body = JSON.parse(options.body ?? "null");
  if (body?.response_format?.json_schema?.name !== "email_triage") return null;
  // Keep the busy state observable, without calling an external provider.
  await new Promise(resolve => setTimeout(resolve, 200));
  const { mail: email, baza_wiedzy: knowledge } = JSON.parse(body.messages.at(-1).content);
  if (email.includes("AWARIA_TESTOWA")) return Response.json({ error: { message: "private-provider-details", code: 503 } }, { status: 503 });
  const subject = email.match(/Temat: (.+)/)?.[1] ?? "Brak tematu";
  if (email.includes("TRIAGE_CENA")) {
    const fragment = knowledge.fragmenty.find(item => item.title === "Cennik");
    return triageProviderResponse(triageResult({ temat: subject, wymaga_wiedzy: true,
      wykorzystane_zrodla: [{ sourceId: fragment.sourceId, cytat: "Plan kosztuje 490 zł netto." }],
      szkic: "Dziękujemy za pytanie. Plan kosztuje 490 zł netto. Prosimy o informację, czy potrzebują Państwo dalszych szczegółów.\n\nZespół obsługi",
    }));
  }
  if (email.includes("TRIAGE_BRAK")) return triageProviderResponse(triageResult({ temat: subject, priorytet: "średni", wymaga_wiedzy: true,
    brakujace_informacje: ["termin dostawy fotela"],
    szkic: "Dziękujemy za wiadomość. Termin wymaga sprawdzenia: [DO UZUPEŁNIENIA: termin dostawy fotela]. Sprawa zostanie sprawdzona przez pracownika.\n\nZespół obsługi",
  }));
  if (email.includes("TRIAGE_PILNE")) return triageProviderResponse(triageResult({ temat: subject, kategoria: "problem techniczny", priorytet: "wysoki" }));
  if (email.includes("TRIAGE_SREDNI")) return triageProviderResponse(triageResult({ temat: subject, kategoria: "reklamacja", priorytet: "średni" }));
  return triageProviderResponse(triageResult({ temat: subject }));
}
