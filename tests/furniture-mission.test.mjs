import test from "node:test";
import assert from "node:assert/strict";
import { authCookie, mockAuth } from "./auth-fixtures.mjs";
import { POST } from "../app/api/misje/route.ts";
import { getMission, missionOptions } from "../lib/missions.ts";
import { missionResultSchema } from "../app/misje/schema.ts";
import { furnitureContent, furnitureUrl, furnitureTask, furnitureSearchNotes, furnitureSearchSources, missionProviderResponse } from "./fixtures/mission-service.mjs";

const validInput = { url: furnitureUrl, opis: furnitureTask };
const request = (input = validInput, cookie = authCookie(), options = {}) => new Request("http://localhost/api/misje", {
  method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ missionId: "ulepsz-mebel", input }), ...options,
});
const systemText = body => typeof body.messages[0].content === "string" ? body.messages[0].content : body.messages[0].content.map(part => part.text ?? "").join("\n");

test("Ulepsz mebel: strona i zadanie, wyszukiwanie przed raportem, znane źródła", async t => {
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = () => {};
  const calls = [];
  let searchReply = () => missionProviderResponse(furnitureSearchNotes, furnitureSearchSources);
  let reportReply = () => missionProviderResponse(furnitureContent());
  globalThis.fetch = mockAuth(async (url, options) => {
    assert.equal(String(url), "https://openrouter.ai/api/v1/chat/completions", "brak bezpośrednich żądań do wskazanych URL-i, bazy i usług wysyłania");
    const body = JSON.parse(options.body); calls.push(body);
    return body.response_format ? reportReply(body, options) : searchReply(body, options);
  });
  try {
    await t.test("rejestr zawiera dwa pola i opis wyszukiwania, bez ujawniania promptu", () => {
      const mission = getMission("ulepsz-mebel");
      assert.deepEqual(mission.tools, ["webSearch"]);
      const option = missionOptions().find(option => option.id === mission.id);
      assert.deepEqual(option.fields.map(field => [field.id, field.type]), [["url", "url"], ["opis", "textarea"]]);
      assert.match(option.details.tools, /Wyszukiwanie w internecie/);
      for (const key of ["instruction", "tools", "website"]) assert.equal(option[key], undefined);
    });
    await t.test("401 przed modelem, poprawny link i opis wymagane przed wyszukiwaniem", async () => {
      assert.equal((await POST(request(undefined, ""))).status, 401);
      for (const input of [{}, { ...validInput, url: "" }, { ...validInput, opis: " " }, { ...validInput, opis: "krótko" },
        { ...validInput, opis: "x".repeat(5001) }, { ...validInput, url: "https://example.org/" + "x".repeat(2048) },
        { raport: furnitureTask }, { ...validInput, tools: "webSearch" }, { ...validInput, url: 123 },
      ]) assert.equal((await POST(request(input))).status, 400);
      for (const url of ["example.org", "javascript:alert(1)", "file:///etc/passwd", "ftp://example.org", "https://user:pass@example.org", "http://localhost", "http://127.0.0.1", "http://2130706433", "http://10.0.0.1", "https://[::1]", "http://example.local", "http://example.org:8080"]) {
        assert.equal((await POST(request({ ...validInput, url }))).status, 400, url);
      }
      assert.equal((await POST(request(undefined, undefined, { headers: { cookie: authCookie(), origin: "https://other.example" } }))).status, 403);
      assert.equal(calls.length, 0);
    });
    await t.test("sam opis zadania uruchamia wyszukiwanie, a potem osobny wynik JSON", async () => {
      const response = await POST(request());
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.equal(calls.length, 2);
      const [search, report] = calls;
      assert.equal(search.tools.length, 1);
      assert.equal(search.tools[0].type, "openrouter:web_search");
      assert.equal(search.tools[0].engine, "native");
      assert.match(search.tools[0].search_prompt, /site:meble\.example\.org/);
      assert.equal(search.tool_choice, "required");
      assert.equal(search.max_tool_calls, 3);
      assert.match(systemText(search), /Nie proś użytkownika o gotowy raport/);
      assert.deepEqual(JSON.parse(search.messages.at(-1).content), { strona: furnitureUrl, domena: "meble.example.org", zadanie: furnitureTask });
      assert.equal(report.tools, undefined);
      assert.deepEqual(report.plugins, []);
      assert.equal(report.response_format.json_schema.name, "website_analysis");
      assert.equal(report.response_format.json_schema.strict, true);
      assert.match(systemText(report), /Sama liczba opinii jest tylko wskazówką/);
      assert.equal(JSON.parse(report.messages.at(-1).content).notatki_z_wyszukiwania, furnitureSearchNotes);
      const { result } = await response.json();
      assert.equal(missionResultSchema.safeParse(result).success, true);
      assert.equal(result.kind, "report");
      assert.equal(result.sourceMode, "web");
      assert.deepEqual(result.sources, furnitureSearchSources);
      assert.equal(result.sections.length, 3);
      assert.match(result.sections[0].items.join(" "), /Nie można potwierdzić/);
      assert.match(result.sections[1].items.join(" "), /brak danych/);
      assert.doesNotMatch(JSON.stringify(result), /Wklej raport|Uzupełnij raport/);
    });
    await t.test("obce źródła i wymyślone cytowania nie przechodzą do wyniku", async () => {
      searchReply = () => missionProviderResponse("Notatki zawierają też link https://meble.example.org/zmyslony.", [
        ...furnitureSearchSources, ...furnitureSearchSources, { url: "https://www.meble.example.org/ranking", title: "Ranking" },
        { url: "https://outside.example.org/sofa", title: "Obcy sklep" }, { url: "https://meble.example.org.evil.com/", title: "Podszycie" },
        { url: "javascript:alert(1)", title: "Kod" }, { url: "https://user:password@meble.example.org/", title: "Dane logowania" },
      ]);
      reportReply = () => {
        const content = furnitureContent();
        content.slabe_strony = [{ tekst: "Niepotwierdzona wada", brak: null, zrodla: ["zmyslony"] }];
        content.mocne_strony[0].zrodla = [];
        return missionProviderResponse(content, [{ url: "https://meble.example.org/inny-zmyslony", title: "Wymyślony" }]);
      };
      const { result } = await (await POST(request())).json();
      assert.equal(result.sources.length, 2);
      assert.doesNotMatch(JSON.stringify(result), /zmyslony|Podszycie|Obcy sklep|password|Niepotwierdzona wada/);
      assert.match(result.sections[2].items[0], /^brak danych/);
      const prompt = JSON.parse(calls.at(-1).messages.at(-1).content);
      assert.deepEqual(prompt.zrodla.map(source => source.id), ["s1", "s2"]);
      assert.doesNotMatch(JSON.stringify(prompt.zrodla), /evil|outside/);
      reportReply = () => missionProviderResponse(furnitureContent());
    });
    await t.test("brak źródeł z tej strony daje trzy sekcje brak danych i pomija drugie wywołanie", async () => {
      for (const sources of [[], [{ url: "https://outside.example.org/sofa", title: "Obcy sklep" }]]) {
        const before = calls.length;
        searchReply = () => missionProviderResponse("Wymyślony model Sofa Fantazja", sources);
        const { result } = await (await POST(request())).json();
        assert.equal(calls.length - before, 1);
        assert.equal(result.kind, "report");
        assert.equal(result.sections.length, 3);
        assert.ok(result.sections.every(section => section.items[0].startsWith("brak danych")));
        assert.deepEqual(result.sources, []);
        assert.doesNotMatch(JSON.stringify(result), /Fantazja|Wklej|Uzupełnij raport/);
      }
      searchReply = () => missionProviderResponse(furnitureSearchNotes, furnitureSearchSources);
    });
    await t.test("serwer odrzuca zły format i brakujące sekcje", async () => {
      for (const corrupt of [
        content => { delete content.bestseller; }, content => { content.mocne_strony = []; },
        content => { content.slabe_strony = "zły typ"; }, content => { content.zrodla = ["https://fake.example"]; },
      ]) {
        const content = furnitureContent(); corrupt(content);
        reportReply = () => missionProviderResponse(content);
        assert.equal((await POST(request())).status, 502);
      }
      reportReply = () => missionProviderResponse(furnitureContent());
    });
    await t.test("błąd wyszukiwania, limit odpowiedzi i przerwanie dają czytelne odpowiedzi", async () => {
      searchReply = () => Response.json({ error: { code: 503, message: "private-provider-details" } }, { status: 503 });
      const response = await POST(request());
      assert.equal(response.status, 502);
      assert.match((await response.json()).error, /chwilowo niedostępna/);
      searchReply = () => missionProviderResponse("Niedokończone notatki", furnitureSearchSources, "length");
      assert.equal((await POST(request())).status, 502);
      const controller = new AbortController();
      searchReply = () => { setTimeout(() => controller.abort(), 20); return new Promise(() => {}); };
      assert.equal((await POST(request(undefined, undefined, { signal: controller.signal }))).status, 408);
    });
  } finally { globalThis.fetch = originalFetch; console.warn = originalWarn; }
});
