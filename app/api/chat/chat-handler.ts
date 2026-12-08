import { requiresKnowledgeSearch, knowledgeStepPolicy } from "../../../lib/knowledge-routing.ts";
import { createSearchKnowledgeTool } from "../../../lib/search-knowledge.ts";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { APICallError, convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, stepCountIs, type UIMessageChunk } from "ai";
import { openConversation, loadMessages, messageText, saveTurn, storageError, ConversationNotFoundError } from "../../../lib/chat-store.ts";
import { authenticateRequest } from "../../../lib/auth.ts";
import { loadProfile, profileInstruction, createProfileTool } from "../../../lib/user-profile.ts";
import { withLimitSummary } from "./agent-loop.mjs";
import { createTaskBudget } from "./task-budget.mjs";
import { createTools, STEP_LIMIT } from "./tools.mjs";
import { z } from "zod";
import { systemPrompt, knowledgeTurnInstruction } from "./instructions.mjs";
import { imagePartSchema } from "./image-input.mjs";
import { createImageTool } from "../agent/image-tool.mjs";
import { webSearchTool } from "../../../lib/model.ts";
import { checkRateLimit, UsageLimitError } from "../../../lib/rate-limit.ts";
import { modelUsage } from "../../../lib/model-usage.ts";
import { logSecurityEvent } from "../../../lib/security-events.ts";
import { chatInputError } from "../../../lib/input-guard.mjs";
import { containsProtectedOutput, containsProtectedChunks, OUTPUT_REFUSAL } from "../../../lib/output-guard.mjs";


function providerErrorMessage(error: unknown): string {
  let code: number | undefined;
  if (APICallError.isInstance(error)) {
    code = error.statusCode;
  }
  // Some providers report errors inside a stream rather than as HTTP errors.
  const streamError = z.object({
    code: z.number().optional(),
    error: z.object({ code: z.number().optional() }).optional(),
  }).safeParse(error);
  if (code === undefined && streamError.success) {
    code = streamError.data.error?.code ?? streamError.data.code;
  }

  switch (code) {
    case 400: return "OpenRouter (400): Nieprawidłowe żądanie lub identyfikator modelu. Sprawdź OPENROUTER_MODEL w .env.local.";
    case 401: return "OpenRouter (401): Klucz API jest nieprawidłowy lub nieaktywny. Popraw OPENROUTER_API_KEY w .env.local.";
    case 402: return "OpenRouter (402): Niewystarczające środki lub limit wydatków klucza. Sprawdź saldo i limity w panelu OpenRouter.";
    case 403: return "OpenRouter (403): Dostęp zablokowany. Sprawdź uprawnienia klucza i zasady konta OpenRouter.";
    case 404: return "OpenRouter (404): Nie znaleziono modelu lub jego dostawcy. Sprawdź dokładny identyfikator OPENROUTER_MODEL w .env.local.";
    case 408: case 504: return "OpenRouter (408/504): Przekroczono czas oczekiwania. Spróbuj ponownie za chwilę.";
    case 429: return "OpenRouter (429): Przekroczono limit zapytań. Odczekaj chwilę przed ponowną próbą.";
    case 502: case 503: return "OpenRouter (502/503): Model jest chwilowo niedostępny. Spróbuj później lub wybierz inny model w .env.local.";
    default: return "Nie udało się uzyskać odpowiedzi AI. Błąd połączenia lub nieoczekiwana odpowiedź OpenRouter. Spróbuj ponownie.";
  }
}

// Accept tool UI parts on subsequent turns, but never trust client tool results.
// Only text and validated inline images are forwarded; tool results come from the server.
const textPartSchema = z.object({ type: z.literal("text"), text: z.string() });
type InputPart = z.infer<typeof textPartSchema> | z.infer<typeof imagePartSchema>;
const requestSchema = z.object({
  conversationId: z.string().uuid(),
  stepByStep: z.boolean().default(false),
  mode: z.literal("chat"),
  generateImage: z.boolean().default(false),
  messages: z.array(z.object({
    id: z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/),
    role: z.enum(["user", "assistant"]),
    parts: z.array(z.union([
      textPartSchema,
      imagePartSchema,
      z.object({ type: z.literal("step-start") }),
      z.object({ type: z.literal("reasoning"), text: z.string() }),
      z.object({ type: z.string().refine((value) => value.startsWith("tool-") || value === "dynamic-tool" || value === "source-url") }),
    ])).min(1).transform((parts) => parts.filter((part): part is InputPart => (part.type === "text" && "text" in part) || (part.type === "file" && "url" in part))),
  })).min(1),
});

export async function handleChat(request: Request, body: unknown) {
  const { user, supabase: db } = await authenticateRequest(request);
  if (!user || !db) return new Response("Sesja wygasła. Zaloguj się ponownie.", { status: 401 });
  const limited = await checkRateLimit(request, "/api/agent:chat");
  if (limited) return limited;
  const started = performance.now();
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim();

  if (!apiKey || !model) {
    return new Response(
      "Brak konfiguracji. Uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local.",
      { status: 503 },
    );
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    await logSecurityEvent(user, "odrzucone wejście", "Nieprawidłowy format wiadomości czatu.");
    return new Response("Nieprawidłowa historia rozmowy.", { status: 400 });
  }
  const lastMessage = parsed.data.messages.at(-1)!;
  if (lastMessage.id.startsWith("reply-")) return new Response("Nieprawidłowa historia rozmowy.", { status: 400 });
  if (lastMessage.role !== "user") {
    return new Response("Wpisz wiadomość przed wysłaniem.", { status: 400 });
  }
  const invalid = chatInputError(lastMessage.parts.filter(part => part.type === "text").map(part => part.text).join("\n"));
  if (invalid) {
    await logSecurityEvent(user, "odrzucone wejście", invalid);
    return new Response(invalid, { status: 400 });
  }

  const conversationId = parsed.data.conversationId;
  let messages;
  let profile;
  try {
    profile = await loadProfile(db);
    await openConversation(db, conversationId, messageText(lastMessage));
    const history = await loadMessages(db, conversationId);
    const savedReply = history.find(message => message.id === `reply-${lastMessage.id}`);
    if (savedReply) {
      if (containsProtectedOutput(savedReply)) await logSecurityEvent(user, "zatrzymana odpowiedź", "Filtr wyjścia zatrzymał odpowiedź z historii.");
      return createUIMessageStreamResponse({
        headers: { "Cache-Control": "no-store" },
        stream: createUIMessageStream({ execute: ({ writer }) => {
          writer.write({ type: "start", messageId: savedReply.id, messageMetadata: containsProtectedOutput(savedReply.metadata) ? undefined : savedReply.metadata });
          writer.write({ type: "text-start", id: "replay" });
          writer.write({ type: "text-delta", id: "replay", delta: containsProtectedOutput(savedReply) ? OUTPUT_REFUSAL : messageText(savedReply) });
          writer.write({ type: "text-end", id: "replay" });
          writer.write({ type: "finish", finishReason: "stop" });
        } }),
      });
    }
    // Client history may keep rejected turns. Only server history is trusted,
    // and old invalid user messages are removed before conversion to model input.
    messages = [...history.filter(message => message.role === "user"
      ? !chatInputError(messageText(message)) : !containsProtectedOutput(message)), lastMessage];
  } catch (error) {
    if (error instanceof ConversationNotFoundError) return new Response(error.message, { status: 404 });
    return new Response(storageError, { status: 503 });
  }

  try {
    const openrouter = createOpenRouter({ apiKey });
    const budget = createTaskBudget({ signal: request.signal, timeoutMs: Math.max(1, 60000 - (performance.now() - started)) });
    const tools = {
      ...createTools({ model, db, signal: budget.signal, budget }),
      searchKnowledge: createSearchKnowledgeTool(request, budget),
      webSearch: webSearchTool(),
      generujObraz: createImageTool({ apiKey, signal: budget.signal, budget, request }),
      zapiszProfil: createProfileTool(request, lastMessage.parts.filter(part => part.type === "text").map(part => part.text).join("\n"), budget),
    };
    const needsKnowledge = requiresKnowledgeSearch(messages);
    const usage = await modelUsage(model, "streamText", request);
    const result = streamText({
      model: openrouter(model),
      system: systemPrompt(parsed.data.stepByStep) + "\n\n" + profileInstruction(profile),
      tools,
      ...(needsKnowledge ? { activeTools: Object.keys(tools).filter(name => name !== "webSearch") as (keyof typeof tools)[] } : {}),
      stopWhen: [stepCountIs(STEP_LIMIT), () => Boolean(budget.reason) || usage.failed],
      prepareStep: async ({ stepNumber }) => {
        budget.steps++;
        const currentProfile = stepNumber === 0 ? profile : await loadProfile(db);
        return {
          system: systemPrompt(parsed.data.stepByStep) + "\n\n" + profileInstruction(currentProfile) + (needsKnowledge ? "\n" + knowledgeTurnInstruction : ""),
          ...knowledgeStepPolicy(needsKnowledge, stepNumber),
          ...(!needsKnowledge && parsed.data.generateImage && stepNumber === 0 ? { toolChoice: { type: "tool" as const, toolName: "generujObraz" as const } } : {}),
        };
      },
      onStepFinish: async event => {
        await usage.step(event);
        const { toolResults, toolCalls } = event;
        const pendingLocal = toolCalls.filter(call => !call.providerExecuted && !toolResults.some(result => result.toolCallId === call.toolCallId));
        if (pendingLocal.length > 0 && !budget.reason) budget.fail("Nie udało się poprawnie wykonać wywołania narzędzia.");
      },
      onFinish: async ({ totalUsage, response }) => { await usage.finish(totalUsage, response.modelId); },
      messages: await convertToModelMessages(messages, { tools }),
      // Read the actual API model field, never substitute the configured model ID.
      includeRawChunks: true,
      abortSignal: budget.signal,
      maxRetries: 0,
      // Do not log provider errors, which may contain request details.
      onError: () => {},
    });

    const headers = new Headers({ "Cache-Control": "no-store" });
    let failed = false;
    let usageFailure: UsageLimitError | undefined;
    const rawStream = result.toUIMessageStream({
        generateMessageId: () => `reply-${lastMessage.id}`,
        sendSources: true,
        sendReasoning: false,
        messageMetadata: ({ part }) => {
          if (part.type === "start") return { vision: messages.some(message => message.role === "user" && message.parts.some(part => part.type === "file")) };
          if (part.type !== "raw") return;
          const response = z.object({ model: z.string().trim().min(1) }).safeParse(part.rawValue);
          if (response.success) return {
            modelId: response.data.model,
            vision: messages.some(message => message.role === "user" && message.parts.some(part => part.type === "file")),
          };
        },
        onError: error => { failed = true; if (error instanceof UsageLimitError) { usageFailure = error; return error.message; } return providerErrorMessage(error); },
      }).pipeThrough(withLimitSummary(budget));
    // Fully buffer before exposing ANY text, tool arguments, sources or metadata.
    const rawReader = rawStream.getReader();
    let chunks: UIMessageChunk[] = [];
    try {
      while (true) {
        const { done, value } = await rawReader.read();
        if (done) break;
        chunks.push(value);
      }
    } finally { rawReader.releaseLock(); budget.dispose(); }
    usage.assertRecorded();
    if (usageFailure) return usageFailure.response;
    request.signal.throwIfAborted();
    for (const chunk of chunks) {
      if (chunk.type !== "tool-output-available") continue;
      const refusal = z.object({ ok: z.literal(false), status: z.union([z.literal(429), z.literal(503), z.literal(401)]), message: z.string() }).safeParse(chunk.output);
      if (refusal.success) {
        const protectedMessage = containsProtectedOutput(refusal.data.message);
        if (protectedMessage) await logSecurityEvent(user, "zatrzymana odpowiedź", "Filtr wyjścia zatrzymał chroniony tekst w komunikacie narzędzia.");
        return Response.json({ error: protectedMessage ? OUTPUT_REFUSAL : refusal.data.message }, { status: refusal.data.status, headers });
      }
    }
    if (containsProtectedChunks(chunks)) {
      await logSecurityEvent(user, "zatrzymana odpowiedź", "Filtr wyjścia wykrył chroniony tekst w odpowiedzi czatu.");
      // Keep safe model/timing metadata, but never leak a tool result or source.
      const metadata = chunks.filter(chunk => ["message-metadata"].includes(chunk.type) && !containsProtectedOutput(chunk));
      chunks = [
        { type: "start", messageId: `reply-${lastMessage.id}` }, ...metadata,
        { type: "text-start", id: "filtered" },
        { type: "text-delta", id: "filtered", delta: OUTPUT_REFUSAL },
        { type: "text-end", id: "filtered" },
        { type: "finish", finishReason: "stop" },
      ];
    }
    const stream = createUIMessageStream({
      originalMessages: messages,
      generateId: () => `reply-${lastMessage.id}`,
      execute: ({ writer }) => {
        // One complete delta per text part; there is no live typing in the UI.
        const complete = new Map<string, string>();
        for (const chunk of chunks) if (chunk.type === "text-delta") complete.set(chunk.id, (complete.get(chunk.id) ?? "") + chunk.delta);
        for (const chunk of chunks) {
          if (chunk.type !== "text-delta") writer.write(chunk);
          else if (complete.has(chunk.id)) { writer.write({ ...chunk, delta: complete.get(chunk.id)! }); complete.delete(chunk.id); }
        }
      },
      onFinish: async ({ responseMessage, isAborted, outcome, finishReason }) => {
        if (finishReason && outcome.status !== "failed" && !isAborted && !failed && !request.signal.aborted) await saveTurn(db, conversationId, lastMessage, responseMessage);
      },
      onError: () => storageError,
    });
    // Dopiero po onFinish (i zapisie w bazie) przekaż zakończenie do przeglądarki.
    const reader = stream.getReader();
    let cancelled = false;
    const persistedStream = new ReadableStream({
      async start(controller) {
        let finish;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value.type === "finish") finish = value;
            else controller.enqueue(value);
          }
          if (finish && !cancelled) controller.enqueue(finish);
        } catch {
          if (!cancelled) controller.enqueue({ type: "error", errorText: storageError });
        } finally {
          if (!cancelled) controller.close();
        }
      },
      cancel: () => { cancelled = true; return reader.cancel(); },
    });
    return createUIMessageStreamResponse({ headers, stream: persistedStream });
  } catch (error) {
    if (error instanceof UsageLimitError) return error.response;
    return new Response(providerErrorMessage(error), { status: 500 });
  }
}



