/**
 * CSV 单元格转义（v2.8.0 / P2-11）：
 * 1) 以 = + - @（含制表符/回车变体）开头的单元格前置单引号，防止 Excel/Sheets 公式注入；
 * 2) 含逗号、双引号、换行时用双引号包裹并成对转义内部双引号。
 */
export function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  const leadingTrimmed = text.replace(/^\s+/, "");
  if (leadingTrimmed.length > 0 && /^[=+\-@\t\r]/.test(leadingTrimmed)) {
    text = "'" + text;
  }
  if (/[",\n\r]/.test(text)) {
    text = '"' + text.replace(/"/g, '""') + '"';
  }
  return text;
}

export function csvLine(cells: unknown[]): string {
  return cells.map(escapeCsvCell).join(",");
}
