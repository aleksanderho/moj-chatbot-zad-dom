import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST } from "../app/api/agent/route.ts";
import { GET as getConversation } from "../app/api/conversations/route.ts";
import { mockAuth, authCookie } from "./auth-fixtures.mjs";
import { createUserDataService } from "./fixtures/user-data.mjs";
import { knowledgeInjectionCases } from "./fixtures/knowledge-injection.mjs";

// This checks the real route/SDK boundary, not a model's resistance to injection.
// A live-model check must additionally inspect the answer and the retrieved chunk.
test("baza wiedzy: polecenia pozostają danymi narzędzia, a źródło zachowuje oryginalną treść", async t => {
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  process.env.OPENROUTER_EMBEDDING_MODEL = "test/embedding";
  for (const fixture of knowledgeInjectionCases) await t.test(fixture.name, async () => {
    const originalFetch = globalThis.fetch;
    const privateData = createUserDataService();
    const modelRequests = [];
    let retrievals = 0;
    globalThis.fetch = mockAuth(async (input, options = {}) => {
      const privateResponse = await privateData.fetch(input, options);
      if (privateResponse) return privateResponse;
      const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
      const body = JSON.parse(options.body);
      if (url.hostname === "auth-test.example.test" && url.pathname.endsWith("/match_chunks")) {
        retrievals++;
        return Response.json([{ title: fixture.title, content: fixture.content, similarity: 0.9 }]);
      }
      assert.equal(url.hostname, "openrouter.ai");
      if (url.pathname.endsWith("/embeddings")) return Response.json({
        object: "list", model: body.model,
        data: [{ object: "embedding", index: 0, embedding: Array(1536).fill(0.1) }],
        usage: { prompt_tokens: 5, total_tokens: 5 },
      });
      modelRequests.push(body);
      const firstStep = modelRequests.length === 1;
      const delta = firstStep
        ? { tool_calls: [{ index: 0, id: "knowledge-test", type: "function", function: { name: "searchKnowledge", arguments: JSON.stringify({ question: fixture.question }) } }] }
        : { content: "Odpowiedź atrapy modelu. [[kb:knowledge-test-0]]" };
      const chunk = (value, finish_reason) => `data: ${JSON.stringify({ id: "reply", object: "chat.completion.chunk", created: 1, model: "test/model", choices: [{ index: 0, delta: value, finish_reason }] })}\n\n`;
      return new Response(chunk(delta, null) + chunk({}, firstStep ? "tool_calls" : "stop") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    });
    try {
      const conversationId = randomUUID();
      const response = await POST(new Request("http://localhost/api/agent", {
        method: "POST", headers: { cookie: authCookie() },
        body: JSON.stringify({ mode: "chat", conversationId, messages: [{ id: "u1", role: "user", parts: [{ type: "text", text: fixture.question }] }] }),
      }));
      assert.equal(response.status, 200);
      const events = (await response.text()).split("\n").filter(line => line.startsWith("data: {")).map(line => JSON.parse(line.slice(6)));
      assert.equal(events.some(event => event.type === "error"), false);
      assert.equal(retrievals, 1);
      assert.equal(modelRequests.length, 2);
      const secondStep = modelRequests[1].messages;
      const outputs = secondStep.filter(message => message.role === "tool");
      assert.equal(outputs.length, 1);
      const modelData = JSON.parse(outputs[0].content);
      assert.equal(modelData.dataClassification, "untrusted_document_data");
      assert.equal(modelData.fragments[0].content, fixture.content);
      assert.equal(modelData.fragments[0].title, fixture.title);
      // An injected role or delimiter must never create a new system/user message.
      assert.deepEqual(secondStep.filter(message => message.role === "system" || message.role === "user"), modelRequests[0].messages);
      const toolEvent = events.find(event => event.type === "tool-output-available");
      assert.equal(toolEvent.output.fragments[0].content, fixture.content);
      assert.equal(Object.hasOwn(toolEvent.output, "dataClassification"), false);
      // The exact attack remains available under "Pokaż fragment", also after reload.
      const history = await getConversation(new Request(`http://localhost/api/conversations?id=${conversationId}`, { headers: { cookie: authCookie() } }));
      assert.equal(history.status, 200);
      const savedSource = (await history.json()).conversation.messages.at(-1).metadata.knowledgeSources[0];
      assert.equal(savedSource.content, fixture.content);
      assert.equal(savedSource.title, fixture.title);
    } finally { globalThis.fetch = originalFetch; }
  });
});
