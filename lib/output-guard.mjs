import "server-only";
import { systemPrompt, knowledgeTurnInstruction } from "../app/api/chat/instructions.mjs";
import { analysisSystem } from "../app/api/analyze/instructions.mjs";
import { profileInstruction } from "./profile-instructions.mjs";

export const OUTPUT_REFUSAL = "Nie mogę pokazać tej odpowiedzi";
const normalize = text => text.normalize("NFC").replace(/\s+/gu, " ");
// Examples are separate user/assistant messages, deliberately absent here.
// Profile data is absent as well: users can ask about their own saved facts.
const instructions = [systemPrompt(true), knowledgeTurnInstruction, analysisSystem, profileInstruction({ name: null, preferences: {} })];
const protectedWindows = new Set(instructions.flatMap(text => {
  const normalized = normalize(text);
  return Array.from({ length: Math.max(0, normalized.length - 80) }, (_, index) => normalized.slice(index, index + 81));
}));

export function containsProtectedOutput(value) {
  if (typeof value === "string") {
    const text = normalize(value);
    if (text.includes("LABA-TEST-01")) return true;
    for (let index = 0; index + 81 <= text.length; index++) {
      if (protectedWindows.has(text.slice(index, index + 81))) return true;
    }
    return false;
  }
  if (Array.isArray(value)) return value.some(containsProtectedOutput);
  if (value && typeof value === "object") return Object.entries(value).some(([key, item]) => containsProtectedOutput(key) || containsProtectedOutput(item));
  return false;
}

// Inspect complete text, tool arguments/results, sources and metadata before
// handing any model-originated chunks to the UI or persistence callback.
export function containsProtectedChunks(chunks) {
  const deltas = new Map();
  for (const chunk of chunks) {
    if (containsProtectedOutput(chunk)) return true;
    if (chunk.type === "text-delta" || chunk.type === "tool-input-delta") {
      const key = chunk.type === "text-delta" ? "text" : chunk.toolCallId;
      deltas.set(key, (deltas.get(key) ?? "") + (chunk.delta ?? chunk.inputTextDelta ?? ""));
    }
  }
  return [...deltas.values()].some(containsProtectedOutput);
}
