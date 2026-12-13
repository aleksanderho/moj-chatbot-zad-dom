import "server-only";

// Standard USD per million input/output tokens, checked 2026-12-13.
// https://openrouter.ai/<model> — no cache discounts, tools or regional surcharges.
const prices = new Map<string, [number, number]>([
  ["google/gemini-3.8-flash", [0.75, 3.75]],
  ["google/gemini-3.8-flash-20260902", [0.75, 3.75]],
  ["google/gemini-3.1-flash-image-preview", [0.50, 60]],
  ["openai/text-embedding-3-small", [0.02, 0]],
]);

export function estimateCost(model: string | null, input: number, output: number) {
  // Reservations rejected before the SDK call have two explicit zeros.
  if (input === 0 && output === 0) return 0;
  const rates = model && prices.get(model);
  if (!rates) return null;
  return (input * rates[0] + output * rates[1]) / 1_000_000;
}
