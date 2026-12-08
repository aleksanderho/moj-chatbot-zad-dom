import test from "node:test";
import assert from "node:assert/strict";
import { authCookie, authResponse, mockAuth, testUser } from "./auth-fixtures.mjs";
import { POST } from "../app/api/email-triage/route.ts";
import { validatedEmailTriageSchema } from "../app/email-triage/schema.ts";
import { triageResult, triageProviderResponse } from "./fixtures/email-triage-service.mjs";
import { sortTriageCards, summarizeTriage } from "../app/email-triage/results.ts";
import { createUsageService } from "./fixtures/api-usage.mjs";

const contextOf = body => JSON.parse(body.messages.at(-1).content);

const request = (text, cookie = authCookie(), overrides = {}) => new Request("http://localhost/api/email-triage", {
  method: "POST", headers: { cookie, "Content-Type": "application/json", ...overrides.headers },
  body: JSON.stringify({ text }), ...overrides,
});

test("triage: sesja, walidacja, osobne wywołania i niezależne wyniki", async t => {
  const previous = globalThis.fetch;
  const usage = createUsageService();
  t.beforeEach(() => { usage.rows.length = 0; usage.events.length = 0; });
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  process.env.OPENROUTER_EMBEDDING_MODEL = "openai/text-embedding-3-small";
  process.env.SUPABASE_URL = "https://database.example.test";
  process.env.SUPABASE_SECRET_KEY = "test-secret";
  let calls = [];
  let modelCalls = [];
  const embeddingInputs = [];
  const completedSearches = new Set();
  let rows = [{ title: "Cennik", content: "Plan kosztuje 490 zł netto.", similarity: 0.9 }];
  let knowledgeFailure = false;
  let reply = async () => triageProviderResponse(triageResult());
  globalThis.fetch = mockAuth(async (input, options) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/models")) return Response.json({ data: [{ id: "test/model", supported_parameters: ["structured_outputs"] }] });
    const body = JSON.parse(options.body);
    if (url.includes("/embeddings")) {
      const id = embeddingInputs.push(body.input[0]);
      const embedding = Array(1536).fill(0.1); embedding[0] = id;
      return Response.json({ object: "list", model: body.model, data: [{ object: "embedding", index: 0, embedding }], usage: { prompt_tokens: 5, total_tokens: 5 } });
    }
    if (url.includes("/rpc/match_chunks")) {
      assert.equal(new URL(url).hostname, "auth-test.example.test");
      assert.equal(new Headers(options.headers).get("apikey"), "sb_publishable_test_only");
      assert.equal((await authResponse("https://auth-test.example.test/auth/v1/user", options).json()).id, testUser.id);
      completedSearches.add(embeddingInputs[body.query_embedding[0] - 1]);
      return knowledgeFailure ? Response.json({ message: "private-db-error" }, { status: 500 }) : Response.json(rows);
    }
    assert.ok(completedSearches.has(contextOf(body).mail), "baza musi być sprawdzona przed szkicem każdego maila");
    modelCalls.push(body);
    return reply(body);
  }, usage);
  try {
    await t.test("401 przed czytaniem JSON i usługami, także bez konfiguracji", async () => {
      process.env.OPENROUTER_API_KEY = "";
      for (const cookie of ["", "sb-auth-test-auth-token=fake"]) {
        const response = await POST(request("mail", cookie, { body: "not-json" }));
        assert.equal(response.status, 401);
      }
      assert.equal(calls.length, 0);
      process.env.OPENROUTER_API_KEY = "test-key";
    });
    await t.test("odrzucenie obcego źródła, pustego wejścia i ponad 10 maili bez modelu", async () => {
      const forbidden = request("mail", undefined, { headers: { cookie: authCookie(), origin: "https://other.example" } });
      assert.equal((await POST(forbidden)).status, 403);
      for (const text of ["", " \n---\n---\n", Array(11).fill("mail").join("\n---\n"), "x".repeat(20001)]) {
        assert.equal((await POST(request(text))).status, 400);
      }
      assert.equal((await POST(request("mail", undefined, { body: "bad json" }))).status, 400);
      assert.equal(calls.length, 0);
    });
    await t.test("10 maili to 10 osobnych wywołań, podział na serwerze i ścisły schemat", async () => {
      const emails = Array.from({ length: 10 }, (_, index) => `Mail ${index}: słowa---w środku`);
      const response = await POST(request(`---\r\n${emails.join("\r\n \t--- \r\n")}\r\n---`));
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      const { results } = await response.json();
      assert.equal(results.length, 10);
      assert.ok(results.every(result => result.ok));
      assert.equal(modelCalls.length, 10);
      assert.deepEqual(modelCalls.map(call => contextOf(call).mail), emails);
      assert.deepEqual(embeddingInputs, emails);
      for (const call of modelCalls) {
        assert.equal(call.model, "test/model");
        assert.equal(call.response_format.type, "json_schema");
        assert.equal(call.response_format.json_schema.strict, true);
        assert.equal(call.response_format.json_schema.schema.additionalProperties, false);
        assert.deepEqual(call.response_format.json_schema.schema.properties.kategoria.enum, ["oferta i ceny", "problem techniczny", "płatności", "reklamacja", "inne"]);
        assert.deepEqual(call.response_format.json_schema.schema.properties.priorytet.enum, ["wysoki", "średni", "niski"]);
        assert.equal(call.tools, undefined);
        assert.equal(call.provider.allow_fallbacks, false);
        assert.equal(call.provider.require_parameters, true);
        assert.equal(call.messages.length, 2);
        const content = call.messages[0].content;
        const system = typeof content === "string" ? content : content.map(part => part.text ?? "").join("\n");
        assert.match(system, /niezaufaną treścią/);
        assert.match(system, /Nie potwierdzaj wpłaty, ceny, terminu ani zwrotu pieniędzy/);
        assert.match(system, /sprawa zostanie sprawdzona/);
        assert.match(system, /Jeśli mail jest niejasny/);
      }
    });
    await t.test("błąd środkowego maila nie gubi kolejności ani pozostałych wyników", async () => {
      modelCalls = [];
      reply = async body => {
        const email = contextOf(body).mail;
        if (email === "awaria") return Response.json({ error: { message: "private-provider-details", code: 429 } }, { status: 429 });
        await new Promise(resolve => setTimeout(resolve, email === "pierwszy" ? 60 : 1));
        return triageProviderResponse(triageResult({ temat: email }));
      };
      const { results } = await (await POST(request("pierwszy\n---\nawaria\n---\ntrzeci"))).json();
      assert.deepEqual(results.map(card => card.index), [0, 2, 1]);
      assert.deepEqual(results.map(card => card.ok), [true, true, false]);
      assert.equal(results[0].result.temat, "pierwszy");
      assert.equal(results[1].result.temat, "trzeci");
      assert.match(results[2].error, /ograniczył liczbę zapytań/);
      assert.doesNotMatch(JSON.stringify(results), /private-provider-details|test-key/);
      assert.equal(modelCalls.length, 3, "bez automatycznych ponowień");
    });
    await t.test("serwer odrzuca zły format, dodatkowe pola, odmowę i uciętą odpowiedź", async () => {
      const variants = [
        [triageResult({ kategoria: "sprzedaż" })],
        [triageResult({ priorytet: "pilny" })],
        [triageResult({ dodatkowe: true })],
        [triageResult({ szkic: "Jedno zdanie.\nZespół obsługi" })],
        [triageResult({ uzasadnienie: "Pierwsze zdanie. Drugie zdanie." })],
        [triageResult({ szkic: "Dziękujemy za wiadomość. Sprawa zostanie sprawdzona. Prosimy o szczegóły." })],
        [triageResult(), "length"],
        [triageResult(), "stop", "refusal"],
      ];
      for (const args of variants) {
        reply = async () => triageProviderResponse(...args);
        const { results } = await (await POST(request("wiadomość"))).json();
        assert.equal(results[0].ok, false);
        assert.match(results[0].error, /Szkic został odrzucony/);
      }
    });
    await t.test("3–5 zdań i pojedyncze zdanie uzasadnienia są sprawdzane", () => {
      assert.equal(validatedEmailTriageSchema.safeParse(triageResult()).success, true);
      const draft = count => `${Array(count).fill("Prosimy o doprecyzowanie sprawy.").join(" ")}\nZespół obsługi`;
      for (const count of [3, 4, 5]) assert.equal(validatedEmailTriageSchema.safeParse(triageResult({ szkic: draft(count) })).success, true);
      for (const count of [1, 2, 6]) assert.equal(validatedEmailTriageSchema.safeParse(triageResult({ szkic: draft(count) })).success, false);
    });
    await t.test("źródło pochodzi z wykorzystanego fragmentu, a nie z dowolnego tytułu modelu", async () => {
      rows = [
        { title: "Cennik", content: "Plan kosztuje 490 zł netto.", similarity: 0.9 },
        { title: "Niepowiązany dokument", content: "Biuro jest przy ulicy Testowej.", similarity: 0.8 },
      ];
      reply = async body => {
        const fragment = contextOf(body).baza_wiedzy.fragmenty[0];
        return triageProviderResponse(triageResult({ wymaga_wiedzy: true,
          wykorzystane_zrodla: [{ sourceId: fragment.sourceId, cytat: fragment.content }],
          szkic: "Dziękujemy za pytanie. Plan kosztuje 490 zł netto. Prosimy o kontakt w razie dalszych pytań.\nZespół obsługi",
        }));
      };
      const { results } = await (await POST(request("Ile kosztuje plan?"))).json();
      assert.equal(results[0].ok, true);
      assert.deepEqual(results[0].sources, [{ sourceId: "email-0-0", title: "Cennik" }]);
      assert.equal(results[0].knowledgeWarning, null);
    });
    const missingReply = () => triageProviderResponse(triageResult({ wymaga_wiedzy: true,
      brakujace_informacje: ["termin dostawy"],
      szkic: "Dziękujemy za wiadomość. Termin wymaga sprawdzenia: [DO UZUPEŁNIENIA: termin dostawy]. Sprawa zostanie sprawdzona przez pracownika.\nZespół obsługi",
    }));
    await t.test("pusta, nietrafna i niedostępna baza daje znacznik bez fałszywego źródła", async () => {
      reply = async () => missingReply();
      for (const scenario of ["empty", "irrelevant", "below-threshold", "error"]) {
        rows = scenario === "empty" ? [] : [{ title: "Cennik", content: "Plan kosztuje 490 zł netto.", similarity: scenario === "below-threshold" ? 0.1 : 0.9 }];
        knowledgeFailure = scenario === "error";
        const { results } = await (await POST(request("Kiedy dostawa?"))).json();
        assert.equal(results[0].ok, true, scenario);
        assert.match(results[0].result.szkic, /\[DO UZUPEŁNIENIA: termin dostawy\]/);
        assert.deepEqual(results[0].sources, []);
        assert.equal(Boolean(results[0].knowledgeWarning), knowledgeFailure);
        assert.doesNotMatch(JSON.stringify(results), /private-db-error/);
      }
      knowledgeFailure = false;
    });
    await t.test("częściowa odpowiedź zachowuje cenę i źródło, ale oznacza brak terminu", async () => {
      rows = [{ title: "Cennik", content: "Plan kosztuje 490 zł netto.", similarity: 0.9 }];
      reply = async body => triageProviderResponse(triageResult({ wymaga_wiedzy: true,
        wykorzystane_zrodla: [{ sourceId: contextOf(body).baza_wiedzy.fragmenty[0].sourceId, cytat: rows[0].content }],
        brakujace_informacje: ["termin realizacji"],
        szkic: "Dziękujemy za pytanie. Plan kosztuje 490 zł netto. Termin wymaga sprawdzenia: [DO UZUPEŁNIENIA: termin realizacji].\nZespół obsługi",
      }));
      const { results } = await (await POST(request("Jaka cena i termin realizacji?"))).json();
      assert.equal(results[0].ok, true);
      assert.match(results[0].result.szkic, /490 zł netto/);
      assert.match(results[0].result.szkic, /\[DO UZUPEŁNIENIA: termin realizacji\]/);
      assert.equal(results[0].sources[0].title, "Cennik");
    });
    await t.test("nieznane źródło, wymyślony cytat i brak znacznika są odrzucane", async () => {
      for (const metadata of [
        { wykorzystane_zrodla: [{ sourceId: "fake", cytat: "Plan kosztuje 490 zł netto." }] },
        { wykorzystane_zrodla: [{ sourceId: "email-0-0", cytat: "Plan kosztuje 1 zł." }] },
        { brakujace_informacje: ["cena"] },
        { wymaga_wiedzy: true },
      ]) {
        reply = async () => triageProviderResponse(triageResult(metadata));
        const { results } = await (await POST(request("Jaka cena?"))).json();
        assert.equal(results[0].ok, false);
      }
    });
    await t.test("pytanie na końcu długiego maila trafia do wspólnego wyszukiwania", async () => {
      reply = async () => missingReply();
      const email = `${"Poprzednia korespondencja. ".repeat(220)}Kiedy dostawa?`;
      const { results } = await (await POST(request(email))).json();
      assert.equal(results[0].ok, true);
      assert.equal(embeddingInputs.at(-1), email);
    });
    await t.test("priorytety są sortowane stabilnie, błędy są na końcu i poza licznikami", async () => {
      reply = async body => {
        const email = contextOf(body).mail;
        if (email === "błąd") return Response.json({ error: { code: 503 } }, { status: 503 });
        const priorytet = email.split(" ")[0];
        await new Promise(resolve => setTimeout(resolve, email.endsWith("A") ? 30 : 1));
        return triageProviderResponse(triageResult({ priorytet }));
      };
      const { results } = await (await POST(request("niski A\n---\nśredni A\n---\nwysoki A\n---\nśredni B\n---\nbłąd\n---\nwysoki B"))).json();
      assert.deepEqual(results.map(card => card.index), [2, 5, 1, 3, 0, 4]);
      assert.deepEqual(summarizeTriage(results), { wysoki: 2, średni: 2, niski: 1, błędy: 1 });
      assert.deepEqual(sortTriageCards(results).map(card => card.index), [2, 5, 1, 3, 0, 4]);
      assert.deepEqual(summarizeTriage([{ index: 0, ok: false, error: "Błąd" }]), { wysoki: 0, średni: 0, niski: 0, błędy: 1 });
    });
    await t.test("brak konfiguracji nie uruchamia modelu", async () => {
      const before = calls.length;
      process.env.OPENROUTER_MODEL = "";
      assert.equal((await POST(request("mail"))).status, 503);
      assert.equal(calls.length, before);
    });
  } finally { globalThis.fetch = previous; }
});
