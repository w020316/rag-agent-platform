/**
 * 后端时间戳多为无时区的 UTC 字符串（LocalDateTime），统一按 UTC 解析后转为浏览器本地时区展示。
 * 已带 Z 或 ±HH:MM 的字符串按原样解析。
 */
export function formatDateTime(
  value?: string | null,
  opts: { seconds?: boolean } = {}
): string {
  if (!value) return "-";
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value);
  const normalized = hasZone ? value : `${value.replace(" ", "T")}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return value.replace("T", " ").slice(0, 19);
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(opts.seconds === false ? {} : { second: "2-digit" }),
    hour12: false,
  });
}
