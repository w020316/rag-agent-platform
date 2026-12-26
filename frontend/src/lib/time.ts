/**
 * 后端时间戳多为无时区的 UTC 字符串（LocalDateTime），统一按 UTC 解析后转为浏览器本地时区展示。
 * 已带 Z 或 ±HH:MM 的字符串按原样解析。
 */
export function parseBackendDate(value: string): Date {
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value.trim());
  const normalized = value.trim().replace(" ", "T");
  return new Date(hasZone ? normalized : `${normalized}Z`);
}

/** 统一过期判定：无时区的后端 UTC 时间按 UTC 解析；空值/非法值不算过期，避免误清理 */
export function isExpiredAt(value?: string | null, nowMs: number = Date.now()): boolean {
  if (!value) return false;
  const d = parseBackendDate(value);
  if (Number.isNaN(d.getTime())) return false;
  return d.getTime() <= nowMs;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatDateTime(
  value?: string | null,
  opts: { seconds?: boolean } = {}
): string {
  if (!value) return "-";
  const d = parseBackendDate(value);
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

/** 导出用：转为浏览器本地时间 `YYYY-MM-DD HH:mm:ss`（配合表头/字段标注时区） */
export function formatExportTime(value?: string | null): string {
  if (!value) return "";
  const d = parseBackendDate(value);
  if (Number.isNaN(d.getTime())) return value.replace("T", " ").slice(0, 19);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 导出用：转为带本地时区偏移的 ISO 8601 字符串，如 2026-12-16T00:29:18+08:00 */
export function toLocalIso(value?: string | Date | null): string {
  if (value == null || value === "") return "";
  const d = typeof value === "string" ? parseBackendDate(value) : value;
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "";
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** 本地日期戳 `YYYY-MM-DD`，用于导出文件名（避免 UTC 跨日导致文件名日期差一天） */
export function localDateStamp(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** 浏览器本地时区标签，如 UTC+08:00 */
export function localTimezoneLabel(date: Date = new Date()): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `UTC${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}
