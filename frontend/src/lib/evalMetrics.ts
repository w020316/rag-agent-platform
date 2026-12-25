export function computeEvalMetrics(
  topK: number,
  orderedIds: number[],
  relevantIds: Iterable<number>
): { precisionK: number; mrr: number; hitCount: number; k: number } {
  const k = Math.max(1, Math.floor(topK) || 1);
  const relevantSet = new Set<number>(relevantIds);
  let hitCount = 0;
  let firstRank = 0;
  for (let i = 0; i < k; i++) {
    const id = orderedIds[i];
    if (id !== undefined && relevantSet.has(id)) {
      hitCount++;
      if (firstRank === 0) firstRank = i + 1;
    }
  }
  return {
    precisionK: hitCount / k,
    mrr: firstRank > 0 ? 1 / firstRank : 0,
    hitCount,
    k,
  };
}

export function formatEvalDecimal(value: number): string {
  return value.toFixed(2);
}

export function formatEvalPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
