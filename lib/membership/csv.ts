// CSV helpers for the admin member exports. Pure, so the route and tests share them.

// A cell starting with one of these is run as a formula by Excel and Sheets.
const FORMULA_START = /^[=+\-@\t\r\n]/;

export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\r\n;]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * Rows to CSV text. Starts with a UTF-8 BOM so Excel reads names with
 * non-ASCII letters correctly, and uses CRLF line ends per RFC 4180.
 */
export function buildCsv(header: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/**
 * 6283177181826 -> "0831 7718 1826". The local 0 form keeps the leading
 * digit as text in spreadsheets and never starts with "+" (a formula sign).
 */
export function csvPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("62") ? `0${digits.slice(2)}` : digits;
  if (local.length <= 4) return local;
  const head = local.slice(0, 4);
  const rest = local.slice(4).match(/.{1,4}/g) ?? [];
  return [head, ...rest].join(" ");
}

/** ISO timestamp -> "2026-12-09 20:21" in Jakarta time. */
export function csvJakartaDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

export function csvFileName(kind: string, today: string): string {
  return `kalanara-${kind}-${today}.csv`;
}
