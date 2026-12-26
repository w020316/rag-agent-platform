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

/**
 * 比例差值转百分数差值：原始比例 0.2 → "+20.0%"，-0.05 → "-5.0%"，0 → "0.0%"（不带 +）。
 * 用整数缩放四舍五入消除 0.29 * 100 = 28.999999999999996 之类浮点误差。
 */
export function formatRatioDeltaPercent(delta: number, digits = 1, suffix = "%"): string {
  if (!Number.isFinite(delta)) return "--";
  const factor = 10 ** digits;
  const rawScaled = delta * 100 * factor;
  const rounded = Math.round(rawScaled + (rawScaled >= 0 ? 1e-9 : -1e-9)) / factor;
  const normalized = rounded === 0 || Object.is(rounded, -0) ? 0 : rounded;
  return `${normalized > 0 ? "+" : ""}${normalized.toFixed(digits)}${suffix}`;
}

/** 比例差值的百分点口径说明文本（用于 tooltip / 导出说明），如 "+20.0 个百分点" */
export function formatRatioDeltaPercentagePoints(delta: number, digits = 1): string {
  const pct = formatRatioDeltaPercent(delta, digits, "");
  return pct === "--" ? pct : `${pct} 个百分点`;
}
