import type { TriageCard } from "./schema.ts";

const priorityOrder = { wysoki: 0, średni: 1, niski: 2 } as const;

export function sortTriageCards(cards: TriageCard[]) {
  return [...cards].sort((a, b) => {
    const rankA = a.ok ? priorityOrder[a.result.priorytet] : 3;
    const rankB = b.ok ? priorityOrder[b.result.priorytet] : 3;
    return rankA - rankB || a.index - b.index;
  });
}

export function summarizeTriage(cards: TriageCard[]) {
  const counts = { wysoki: 0, średni: 0, niski: 0, błędy: 0 };
  for (const card of cards) {
    if (card.ok) counts[card.result.priorytet]++;
    else counts.błędy++;
  }
  return counts;
}
