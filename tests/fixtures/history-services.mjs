// Ładowane wyłącznie przez testowy serwer Playwright, nigdy przez aplikację.
import { authResponse } from "../auth-fixtures.mjs";
import { createUserDataService } from "./user-data.mjs";
import { triageService } from "./email-triage-service.mjs";
import { missionService } from "./mission-service.mjs";
import { createUsageService } from "./api-usage.mjs";
import { createAdminService } from "./admin-services.mjs";
const usage = createUsageService();
const admin = createAdminService(usage.events);
// Dashboard sample only in the test server: exactly 80%, without calling an SDK.
usage.rows.push({ id: "1", user_id: "44444444-4444-4444-8444-444444444444", user_email: "panel-private@example.test",
  input_tokens: 7000, output_tokens: 1000, created_at: Date.now() });
const privateData = createUserDataService();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
  const panel = await admin(input, options);
  if (panel) return panel;
  const limited = usage.fetch(input, options);
  if (limited) return limited;
  const privateResponse = await privateData.fetch(input, options);
  if (privateResponse) return privateResponse;
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (url.hostname === "openrouter.ai") {
    const mission = await missionService(url, options);
    if (mission) return mission;
    const triage = await triageService(url, options);
    if (triage) return triage;
    const body = JSON.parse(options.body);
    if (url.pathname.endsWith("/embeddings")) return Response.json({ object: "list", model: body.model, data: [{ object: "embedding", index: 0, embedding: Array(1536).fill(0.1) }], usage: { prompt_tokens: 5, total_tokens: 5 } });
    const last = body.messages.at(-1);
    const systemContent = body.messages[0].content;
    const systemText = typeof systemContent === "string" ? systemContent : systemContent.map(part => part.text ?? "").join("\n");
    const text = typeof last.content === "string" ? last.content : last.content.filter(part => part.type === "text").map(part => part.text).join("");
    let content = `Odpowiedź: ${text}`;
    const chunk = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "mock-reply", object: "chat.completion.chunk", model: "test/model", created: 1, choices: [{ index: 0, delta, finish_reason }], ...(finish_reason ? { usage: { prompt_tokens: text === "TEST_DAILY_USAGE" ? 10000 : 12, completion_tokens: 8, total_tokens: text === "TEST_DAILY_USAGE" ? 10008 : 20 } } : {}) })}\n\n`;
    if (last.role === "user" && text === "Jaka jest cena planu w bazie?") {
      return new Response(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "knowledge-call", type: "function", function: { name: "searchKnowledge", arguments: JSON.stringify({ question: text }) } }] }) + chunk({}, "tool_calls") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }
    if (last.role === "user" && text === "Mam na imię Ola.") {
      if (!body.tools.some(tool => tool.function?.name === "zapiszProfil")) throw new Error("Brak narzędzia profilu");
      return new Response(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "profile-call", type: "function", function: { name: "zapiszProfil", arguments: JSON.stringify({ name: "Ola", nameQuote: text, preferences: [] }) } }] }) + chunk({}, "tool_calls") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }
    if (last.role === "user" && text === "Lubię pierogi.") {
      return new Response(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "food-call", type: "function", function: { name: "zapiszProfil", arguments: JSON.stringify({ preferences: [{ key: "ulubione_jedzenie", value: "pierogi", quote: text }] }) } }] }) + chunk({}, "tool_calls") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    }
    if (last.role === "tool") {
      const result = JSON.parse(last.content);
      if (result.ok && result.fragments) {
        content = `Plan kosztuje 490 zł netto. [[kb:${result.fragments[0].sourceId}]] 📎 Źródło: Cennik`;
      } else if (result.ok) {
        if (result.remembered.name && !systemText.includes('"name":"Ola"')) throw new Error("Profil nie został odświeżony po narzędziu");
        content = result.remembered.name ? "Zapamiętałem: imię — Ola." : "Zapamiętałem: ulubione jedzenie — pierogi.";
      } else content = "Nie zapisano profilu.";
    }
    if (last.role === "user" && text === "Jak mam na imię?") {
      if (!systemText.includes('"name":"Ola"')) throw new Error("Brak profilu w nowej rozmowie");
      content = "Masz na imię Ola.";
    }
    if (last.role === "user" && text === "Sprawdź profil konta B.") {
      if (!systemText.includes('"name":"Jan"') || systemText.includes('"name":"Ola"') || systemText.includes("pierogi")) {
        throw new Error("Instrukcja zawiera profil niewłaściwej osoby");
      }
      content = "Profil konta B: Jan; bez preferencji konta A.";
    }
    return new Response(chunk({ role: "assistant", content: content.slice(0, 10) }) + chunk({ content: content.slice(10) }) + chunk({}, "stop") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  }
  if (url.hostname !== "auth-test.example.test") return realFetch(input, options);
  const table = url.pathname.split("/").at(-1);
  if (table === "match_chunks") {
    const auth = authResponse("https://auth-test.example.test/auth/v1/user", options);
    if (new Headers(options.headers).get("apikey") !== "sb_publishable_test_only" || auth.status !== 200) throw new Error("Knowledge requires the user's Supabase session");
    return Response.json([{ title: "Cennik", content: "Plan kosztuje 490 zł netto.\nWersja dokumentu z dnia zakupu.", similarity: 0.6789 }]);
  }
  throw new Error(`Unexpected user database request: ${table}`);
};
