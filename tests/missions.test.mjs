import test from "node:test";
import assert from "node:assert/strict";
import { authCookie, mockAuth } from "./auth-fixtures.mjs";
import { POST } from "../app/api/misje/route.ts";
import { getMission, missionOptions, missions } from "../lib/missions.ts";
import { STEP_LIMIT } from "../app/api/chat/tools.mjs";
import { missionProviderResponse, missionSearchSources, reportContent } from "./fixtures/mission-service.mjs";

const request = (body = { missionId: "raport", input: { temat: "Oszczędzanie energii" } }, cookie = authCookie(), options = {}) => new Request("http://localhost/api/misje", {
  method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...options,
});
const systemText = body => typeof body.messages[0].content === "string" ? body.messages[0].content : body.messages[0].content.map(part => part.text ?? "").join("\n");

test("misje: logowanie, formularze, prawdziwe źródła i ograniczenia", async t => {
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  const original = globalThis.fetch;
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args);
  let calls = [];
  let searchReply = () => missionProviderResponse("Notatki potwierdzone wyszukiwaniem.", missionSearchSources);
  let reportReply = () => missionProviderResponse(reportContent());
  globalThis.fetch = mockAuth(async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, "openrouter.ai", "misja nie może używać bazy ani usług wysyłania");
    assert.equal(url.pathname, "/api/v1/chat/completions");
    const body = JSON.parse(options.body);
    calls.push(body);
    return body.response_format ? reportReply(body, options) : searchReply(body, options);
  });
  try {
    await t.test("401 przed parsowaniem JSON, konfiguracją i modelem", async () => {
      process.env.OPENROUTER_API_KEY = "";
      for (const cookie of ["", "sb-auth-test-auth-token=fake"]) assert.equal((await POST(request("bad json", cookie))).status, 401);
      assert.equal(calls.length, 0);
      process.env.OPENROUTER_API_KEY = "test-key";
    });
    await t.test("nieprawidłowe wejście i próba zmiany instrukcji nie uruchamiają modelu", async () => {
      for (const body of ["bad json", {}, { missionId: "unknown", input: { temat: "Test" } }, { missionId: "raport", input: { temat: " " } },
        { missionId: "raport", input: { temat: "x".repeat(201) } }, { missionId: "raport", input: { temat: "Test", instruction: "atak" } },
        { missionId: "raport", input: { temat: "Test" }, model: "expensive/model" },
      ]) assert.equal((await POST(request(body))).status, 400);
      assert.equal((await POST(request(undefined, undefined, { headers: { cookie: authCookie(), origin: "https://other.example" } }))).status, 403);
      assert.equal(calls.length, 0);
    });
    await t.test("wyszukiwanie przed raportem, znane narzędzie i łączny limit kroków", async () => {
      const response = await POST(request({ missionId: "raport", input: { temat: "x".repeat(200) } }));
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      const { result } = await response.json();
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0].tools, [{ type: "openrouter:web_search", max_results: 3, engine: "native" }]);
      assert.equal(calls[0].tool_choice, "required");
      assert.equal(calls[0].max_tool_calls, STEP_LIMIT - 1);
      assert.equal(calls[1].tools, undefined);
      assert.equal(calls[1].response_format.json_schema.strict, true);
      assert.equal(calls[0].model, "test/model");
      assert.equal(calls[1].model, "test/model");
      assert.match(systemText(calls[1]), /Podsumowanie ma dokładnie 3 zdania/);
      const prompt = JSON.parse(calls[1].messages.at(-1).content);
      assert.equal(prompt.notatki_z_wyszukiwania, "Notatki potwierdzone wyszukiwaniem.");
      assert.deepEqual(result.sections.map(section => section.title), ["Podsumowanie", "Najważniejsze informacje", "Wnioski"]);
      assert.deepEqual(result.sections.map(section => section.items.length), [3, 4, 2]);
      assert.deepEqual(result.sources, missionSearchSources);
      assert.equal(result.noSources, false);
    });
    await t.test("linki pochodzą tylko ze źródeł dostawcy, bez duplikatów i javascript", async () => {
      searchReply = () => missionProviderResponse("Model napisał https://invented.example/fake, ale to nie jest źródło.", [
        ...missionSearchSources, missionSearchSources[0], { url: "javascript:alert(1)", title: "Atak" }, { url: "https://user:password@example.org/private", title: "Hasło" },
      ]);
      const { result } = await (await POST(request())).json();
      assert.deepEqual(result.sources, missionSearchSources);
      assert.doesNotMatch(JSON.stringify(result), /invented|javascript:|password/);
    });
    await t.test("brak źródeł daje jawny wynik bez faktów i bez drugiego wywołania", async () => {
      calls = [];
      searchReply = () => missionProviderResponse("Wymyślona odpowiedź ze zmyślonym adresem https://fake.example.", []);
      const { result } = await (await POST(request())).json();
      assert.equal(calls.length, 1);
      assert.equal(result.noSources, true);
      assert.deepEqual(result.sources, []);
      assert.match(result.sections[0].items.join(" "), /Wyszukiwanie nie zwróciło żadnych źródeł/);
      assert.doesNotMatch(JSON.stringify(result), /Wymyślona|fake.example/);
    });
    await t.test("model nie może dopisać sekcji źródeł ani zmienić liczby zdań i punktów", async () => {
      searchReply = () => missionProviderResponse("Notatki.", missionSearchSources);
      for (const content of [
        { ...reportContent(), sources: [{ url: "https://fake.example" }] },
        { ...reportContent(), podsumowanie: ["Jedno zdanie.", "Drugie zdanie."] },
        { ...reportContent(), podsumowanie: ["Jedno zdanie. Dwa zdania.", "Kolejne zdanie.", "Ostatnie zdanie."] },
        { ...reportContent(), informacje: ["Za mało punktów."] },
        { ...reportContent(), wnioski: Array(4).fill("Zbyt wiele punktów.") },
      ]) {
        reportReply = () => missionProviderResponse(content);
        assert.equal((await POST(request())).status, 502);
      }
      reportReply = () => missionProviderResponse(reportContent());
    });
    await t.test("błędy dostawcy i przerwany wynik są po polsku i bez prywatnych szczegółów", async () => {
      for (const status of [429, 503]) {
        searchReply = () => Response.json({ error: { code: status, message: "private-provider-details" } }, { status });
        const response = await POST(request());
        assert.equal(response.status, status === 429 ? 429 : 502);
        const body = await response.json();
        assert.match(body.error, /Dostawca|Nie udało/);
        assert.doesNotMatch(body.error, /private-provider-details|test-key/);
      }
      searchReply = () => missionProviderResponse("Ucięta odpowiedź", missionSearchSources, "length");
      assert.equal((await POST(request())).status, 502);
    });
    await t.test("konkretny błąd usługi nie wylogowuje użytkownika i nie ujawnia odpowiedzi dostawcy", async () => {
      for (const [status, message] of [[400, /konfigurację/], [401, /odrzuciła dostęp/], [402, /Brakuje środków/], [403, /odrzuciła dostęp/], [404, /konfigurację/], [503, /chwilowo niedostępna/]]) {
        calls = [];
        searchReply = () => Response.json({ error: { code: status, message: "private-provider-details test-key" } }, { status });
        const response = await POST(request());
        assert.equal(response.status, 502, "401 jest zarezerwowane dla sesji użytkownika");
        assert.match((await response.json()).error, message);
        assert.equal(calls.length, 1);
        assert.deepEqual(warnings.at(-1), ["[misje] Nieudane wywołanie", { stage: "wyszukiwanie", type: "AI_APICallError", status }]);
      }
      searchReply = () => missionProviderResponse("Notatki.", missionSearchSources);
      reportReply = () => Response.json({ error: { code: 402, message: "private-provider-details test-key" } });
      const response = await POST(request());
      assert.equal(response.status, 502);
      assert.match((await response.json()).error, /Brakuje środków/);
      assert.deepEqual(warnings.at(-1), ["[misje] Nieudane wywołanie", { stage: "raport", type: "AI_APICallError", status: 402 }]);
      assert.doesNotMatch(JSON.stringify(warnings), /private-provider-details|test-key/);
      reportReply = () => missionProviderResponse(reportContent());
    });
    await t.test("przerwanie kończy także usługę, która nie reaguje na AbortSignal", async () => {
      const controller = new AbortController();
      searchReply = () => { setTimeout(() => controller.abort(), 20); return new Promise(() => {}); };
      const response = await POST(request(undefined, undefined, { signal: controller.signal }));
      assert.equal(response.status, 408);
      assert.match((await response.json()).error, /limit czasu lub została przerwana/);
    });
    await t.test("nowa definicja udostępnia formularz i instrukcję bez zmian endpointu", async () => {
      const entry = { id: "test-mission", name: "Test", description: "Test rejestru", tools: ["webSearch"], fields: [
        { id: "produkt", label: "Produkt", type: "text", maxLength: 30 }, { id: "cel", label: "Cel", type: "textarea", maxLength: 100 },
      ], instruction: "Instrukcja dodana tylko w rejestrze." };
      missions.push(entry);
      try {
        assert.equal(getMission(entry.id), entry);
        const option = missionOptions().find(item => item.id === entry.id);
        assert.equal(option.fields.length, 2);
        assert.equal(option.instruction, undefined);
        searchReply = () => missionProviderResponse("Notatki.", missionSearchSources);
        const response = await POST(request({ missionId: entry.id, input: { produkt: "Sofa", cel: "Porównanie" } }));
        assert.equal(response.status, 200);
        assert.match(systemText(calls.at(-1)), /Instrukcja dodana tylko w rejestrze/);
      } finally { missions.pop(); }
    });
  } finally { globalThis.fetch = original; console.warn = originalWarn; }
});
