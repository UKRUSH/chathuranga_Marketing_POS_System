/**
 * Route visit dates (add-on), shared by server and client code. Dates are plain calendar days
 * as "YYYY-MM-DD" strings — no time zone maths: "today" always comes from todayIso() (Colombo).
 */

/** Calendar column headings, Monday first. */
export const CALENDAR_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date in YYYY-MM-DD form. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

const toUtc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUtc = (d: Date) => d.toISOString().slice(0, 10);

/** Valid, de-duplicated, oldest first. */
export function sortDates(dates: readonly string[]): string[] {
  return [...new Set(dates.filter(isIsoDate))].sort();
}

export function addDays(iso: string, days: number): string {
  const d = toUtc(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

/** "2026-12" for a date. */
export const monthOf = (iso: string) => iso.slice(0, 7);

/** The month before / after, as "YYYY-MM". */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return fromUtc(d).slice(0, 7);
}

export function visitOnDay(month: string, day: number) {
  const last = addDays(shiftMonth(month, 1) + "-01", -1);
  return month + "-" + String(Math.min(day, Number(last.slice(8)))).padStart(2, "0");
}

export function scheduledVisit(date: string, rules: readonly { month: string; permanent: boolean; day: number; originalDay?: number | null; visitDate?: string | null }[], start?: string) {
  const month = monthOf(date);
  let latest = "";
  // A plan that starts on a one-off visit returns to the usual day next month.
  const exception = start && month > monthOf(start)
    ? rules.find(rule => !rule.permanent && (rule.visitDate ?? visitOnDay(monthOf(rule.month), rule.day)) === start)
    : undefined;
  let day = exception?.originalDay ?? Number(date.slice(8));
  for (const rule of rules) {
    const start = monthOf(rule.month);
    if (!rule.permanent && start === month) return rule.visitDate ?? visitOnDay(month, rule.day);
    if (rule.permanent && start <= month && start > latest) {
      latest = start;
      day = rule.day;
    }
  }
  return visitOnDay(month, day);
}

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const shortFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const longFmt = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "December 2026". */
export const formatMonth = (month: string) => monthFmt.format(toUtc(`${month}-01`));
/** "Mon 28 Dec". */
export const formatVisitDate = (iso: string) => shortFmt.format(toUtc(iso));
/** "Monday 28 December 2026" (for screen readers and titles). */
export const formatVisitDateLong = (iso: string) => longFmt.format(toUtc(iso));

/**
 * The weeks of a month for a calendar grid, Monday first. Days outside the month are included
 * (with `inMonth: false`) so every week has 7 cells.
 */
export function monthGrid(month: string): { iso: string; day: number; inMonth: boolean }[][] {
  const first = toUtc(`${month}-01`);
  const lead = (first.getUTCDay() + 6) % 7; // days before the 1st, back to Monday
  let cursor = addDays(`${month}-01`, -lead);
  const weeks: { iso: string; day: number; inMonth: boolean }[][] = [];
  do {
    const week = [];
    for (let i = 0; i < 7; i++) {
      week.push({ iso: cursor, day: Number(cursor.slice(8)), inMonth: monthOf(cursor) === month });
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  } while (monthOf(cursor) === month);
  return weeks;
}

/** "Today" · "Tomorrow" · "Mon 28 Dec" · null when nothing is planned. */
export function describeVisit(iso: string | null | undefined, today: string): string | null {
  if (!iso) return null;
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  return formatVisitDate(iso);
}

/** Most visit dates one route may have saved at once (about two years of daily runs). */
export const MAX_VISIT_DATES = 730;
