// Calendar-date helpers. Every date in the domain is a plain "YYYY-MM-DD"
// string with no time zone. Arithmetic goes through UTC day numbers, so the
// result never depends on the machine's local zone. Never call
// new Date("YYYY-MM-DD") anywhere in this codebase.

export type DateString = string;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isDateString(value: unknown): value is DateString {
  if (typeof value !== "string") return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

function assertDate(value: DateString): void {
  if (!isDateString(value)) {
    throw new RangeError(`Expected a YYYY-MM-DD date, got: ${String(value)}`);
  }
}

/** Whole days since 1970-01-01 (UTC). */
export function toDayNumber(date: DateString): number {
  assertDate(date);
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

export function fromDayNumber(dayNumber: number): DateString {
  return new Date(dayNumber * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Monday of the week containing `date`. Weeks run Monday to Sunday. */
export function weekStartMonday(date: DateString): DateString {
  const n = toDayNumber(date);
  // 1970-01-01 was a Thursday. With Monday = 0, Thursday is 3.
  const mondayIndex = (((n + 3) % 7) + 7) % 7;
  return fromDayNumber(n - mondayIndex);
}

/**
 * The calendar date in `timeZone` for an instant. Pass the server's stored
 * timestamp (a Date or an ISO string with a time). A date-only string is
 * refused because it has no instant to convert.
 */
export function businessDate(instant: Date | string, timeZone: string): DateString {
  if (typeof instant === "string" && isDateString(instant)) {
    throw new TypeError("businessDate needs an instant with a time, not a date-only string.");
  }
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid instant: ${String(instant)}`);
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** "Today" in the business time zone. The server supplies `now`; tests pass a fixed one. */
export function businessToday(timeZone: string, now: Date = new Date()): DateString {
  return businessDate(now, timeZone);
}
