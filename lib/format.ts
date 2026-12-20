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

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function wordsBelowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest >= 20) parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? ` ${ONES[rest % 10]}` : ""));
  else if (rest) parts.push(ONES[rest]);
  return parts.join(" ");
}

function wholeNumberWords(n: number): string {
  if (n === 0) return "Zero";
  const scales: [number, string][] = [
    [1_000_000_000, "Billion"],
    [1_000_000, "Million"],
    [1_000, "Thousand"],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of scales) {
    if (rest >= size) {
      parts.push(`${wholeNumberWords(Math.floor(rest / size))} ${name}`);
      rest %= size;
    }
  }
  if (rest) parts.push(wordsBelowThousand(rest));
  return parts.join(" ");
}

/** Amount in words for receipts, e.g. 1250.5 → "Rupees One Thousand Two Hundred Fifty and Cents Fifty Only". */
export function amountInWords(value: number): string {
  let cents = Math.round(Math.abs(value) * 100);
  const rupees = Math.floor(cents / 100);
  cents %= 100;
  return `Rupees ${wholeNumberWords(rupees)}${cents ? ` and Cents ${wordsBelowThousand(cents)}` : ""} Only`;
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
