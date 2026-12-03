import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";

function provider() {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error("Brak konfiguracji OpenRouter.");
  return createOpenRouter({ apiKey });
}

export function getChatModel() {
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!model) throw new Error("Brak konfiguracji modelu rozmowy.");
  return provider()(model);
}

export function getBriefingModel() {
  if (!process.env.OPENROUTER_API_KEY?.trim()) throw new Error("Brak zmiennej OPENROUTER_API_KEY.");
  const model = process.env.OPENROUTER_BRIEFING_MODEL?.trim() || process.env.OPENROUTER_MODEL?.trim();
  if (!model) throw new Error("Brak zmiennej OPENROUTER_BRIEFING_MODEL lub zastępczej OPENROUTER_MODEL.");
  return provider()(model);
}

// The same provider search is used by chat and missions.
export function webSearchTool(searchPrompt?: string) {
  return provider().tools.webSearch({ maxResults: 3, engine: "native", ...(searchPrompt ? { searchPrompt } : {}) });
}

// Test 2026-11-22: openai/text-embedding-3-small zwrócił 1536 liczb dla „test”.
// Wspólna konfiguracja embeddingów dokumentów i przyszłych zapytań RAG.
export function getEmbeddingModel() {
  const model = process.env.OPENROUTER_EMBEDDING_MODEL?.trim();
  if (!model) throw new Error("Brak konfiguracji modelu embeddingów.");
  return provider().textEmbeddingModel(model);
}
