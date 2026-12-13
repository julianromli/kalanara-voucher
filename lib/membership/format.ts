// Every member date and time reads in Jakarta time, Indonesian style:
// "13 Des 2026", "Minggu, 13 Des 2026", "14.05".
const JAKARTA = "Asia/Jakarta";

const ISO_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: JAKARTA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const MEMBER_DATE = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA,
  day: "numeric",
  month: "short",
  year: "numeric",
});

const MEMBER_WEEKDAY = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA,
  weekday: "long",
  day: "numeric",
  month: "short",
  year: "numeric",
});

const MEMBER_TIME = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Calendar day in Jakarta, `YYYY-MM-DD`. */
export function jakartaDateISO(value: Date = new Date()): string {
  return ISO_DAY.format(value);
}

/** A timestamp, or a `YYYY-MM-DD` calendar day, as "13 Des 2026". */
export function formatMemberDate(value: string): string {
  // Noon UTC is the same calendar day in Jakarta (UTC+7).
  const date = value.includes("T") ? new Date(value) : new Date(`${value.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return MEMBER_DATE.format(date);
}

/** "Minggu, 13 Des 2026" for the Jakarta day of `value`. */
export function formatMemberWeekday(value: Date = new Date()): string {
  return MEMBER_WEEKDAY.format(value);
}

/** "14.05" in Jakarta time. */
export function formatMemberTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return MEMBER_TIME.format(date);
}

export function maskMemberPhone(phone: string): string {
  const local = phone.startsWith("62") ? `0${phone.slice(2)}` : phone;
  if (local.length < 8) return local;
  return `${local.slice(0, 4)}-····-${local.slice(-4)}`;
}

export function memberInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}
