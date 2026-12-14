/**
 * Formatting helpers. The business runs in Sri Lanka, so dates are always shown in
 * Asia/Colombo time. Server and browser therefore produce identical text (no hydration
 * mismatch) regardless of where the server is hosted.
 */

const TIME_ZONE = "Asia/Colombo";

const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

function toDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

export function formatDate(value: Date | string | number | null | undefined): string {
  if (value == null || value === "") return "—";
  return dateFmt.format(toDate(value));
}

export function formatDateTime(value: Date | string | number | null | undefined): string {
  if (value == null || value === "") return "—";
  return dateTimeFmt.format(toDate(value));
}

/** "3 minutes ago" style, relative to `now` (pass the same `now` everywhere in one render). */
export function formatRelative(value: Date | string | number, now: number = Date.now()): string {
  const diffSec = Math.round((toDate(value).getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), "day");
  return formatDate(value);
}

const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayHeadingFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "long", day: "numeric", month: "long" });
const dayHeadingYearFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** "Today", "Yesterday", "Monday 8 December" or, for another year, "Mon 8 Dec 2025" (Colombo days). */
export function formatDayHeading(value: Date | string | number, now: number = Date.now()): string {
  const d = toDate(value);
  const key = dayKeyFmt.format(d);
  if (key === dayKeyFmt.format(now)) return "Today";
  if (key === dayKeyFmt.format(now - 86_400_000)) return "Yesterday";
  return key.slice(0, 4) === dayKeyFmt.format(now).slice(0, 4) ? dayHeadingFmt.format(d) : dayHeadingYearFmt.format(d);
}

/** Today's date in Colombo as YYYY-MM-DD (for <input type="date"> defaults and limits). */
export function todayIso(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(new Date());
}

/** Short device description from a user-agent string, e.g. "Chrome on Android". */
export function describeDevice(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown device";
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Firefox\//.test(ua)
            ? "Firefox"
            : /Safari\//.test(ua)
              ? "Safari"
              : "Browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "Unknown OS";
  return `${browser} on ${os}`;
}

const moneyFmt = new Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sri Lankan Rupees, e.g. "Rs 1,250.00". */
export function formatMoney(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return `Rs ${moneyFmt.format(value)}`;
}

/** Plain amount for inputs, e.g. "1250.00". */
export function moneyInput(value: number | null | undefined): string {
  return value == null ? "" : value.toFixed(2);
}

/** YYYY-MM-DD plus n days (calendar arithmetic, no time zone drift). */
export function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
