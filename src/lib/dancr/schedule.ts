export type TonightWindow = {
  startsAt: string;
  endsAt: string;
  activeAfter: string;
  timeZone: string;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getTonightWindow(
  timeZone = "America/Los_Angeles",
  now = new Date(),
  reference: "current" | "reportEnd" = "current",
): TonightWindow {
  const local = getLocalDateParts(now, timeZone);
  const startsAt = zonedDateTimeToUtc(local.year, local.month, local.day, 0, 1, timeZone);
  // Midnight precedes the 00:01 rollover. Reports end exclusively, so at
  // exactly 00:01 they still describe the just-completed window.
  if (now < startsAt || (reference === "reportEnd" && now.getTime() === startsAt.getTime())) {
    // Use the actual date before local midnight, including skipped calendar dates.
    const prior = getLocalDateParts(new Date(startsAt.getTime() - 60_001), timeZone);
    return {
      startsAt: zonedDateTimeToUtc(prior.year, prior.month, prior.day, 0, 1, timeZone).toISOString(),
      endsAt: startsAt.toISOString(),
      activeAfter: now.toISOString(),
      timeZone,
    };
  }
  const tomorrow = addDays(local.year, local.month, local.day, 1);
  const endsAt = zonedDateTimeToUtc(tomorrow.year, tomorrow.month, tomorrow.day, 0, 1, timeZone);

  return {
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    activeAfter: now.toISOString(),
    timeZone,
  };
}

export function isValidShiftRange(startsAt: string, endsAt: string) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);

  return Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start;
}

export function getScheduleDateWindow(shiftDate: string, timeZone: string): TonightWindow {
  if (!DATE_PATTERN.test(shiftDate)) throw new Error("Choose a valid shift date.");
  const [year, month, day] = shiftDate.split("-").map(Number);
  const selected = new Date(Date.UTC(year, month - 1, day));
  if (
    selected.getUTCFullYear() !== year
    || selected.getUTCMonth() !== month - 1
    || selected.getUTCDate() !== day
  ) throw new Error("Choose a valid shift date.");
  const tomorrow = addDays(year, month, day, 1);
  const startsAt = zonedDateTimeToUtc(year, month, day, 0, 1, timeZone);
  // A whole local date can be skipped by a time-zone change (for example, Apia).
  const localStart = getLocalDateParts(startsAt, timeZone);
  if (localStart.year !== year || localStart.month !== month || localStart.day !== day) {
    throw new Error("Choose a valid shift date.");
  }
  const endsAt = zonedDateTimeToUtc(tomorrow.year, tomorrow.month, tomorrow.day, 0, 1, timeZone);
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), activeAfter: startsAt.toISOString(), timeZone };
}

export function localDateInTimeZone(timeZone: string, date = new Date()) {
  const parts = getLocalDateParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function isValidScheduleDate(shiftDate: string, timeZone: string, now = new Date()) {
  if (!DATE_PATTERN.test(shiftDate)) return false;
  try {
    const { startsAt } = getScheduleDateWindow(shiftDate, timeZone);
    const earliest = localDateInTimeZone(timeZone, now);
    const latest = new Date(now.getTime() + 366 * 24 * 60 * 60 * 1000);
    return shiftDate >= earliest && new Date(startsAt).getTime() <= latest.getTime();
  } catch {
    return false;
  }
}

// Only locale rules are reusable. Every calculation still evaluates the
// requested instant, including both sides of a possible offset transition.
const zoneFormatters = new Map<string, Intl.DateTimeFormat>();
function zoneFormatter(timeZone: string) {
  const cached = zoneFormatters.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  if (zoneFormatters.size >= 64) zoneFormatters.delete(zoneFormatters.keys().next().value!);
  zoneFormatters.set(timeZone, formatter);
  return formatter;
}

function getLocalDateParts(date: Date, timeZone: string) {
  const parts = zoneFormatter(timeZone).formatToParts(date);

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
    day: Number(parts.find((part) => part.type === "day")?.value),
  };
}

function addDays(year: number, month: number, day: number, days: number) {
  const date = new Date(Date.UTC(year, month - 1, day + days));

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function profileViewsSince(zone: string, now = new Date()) {
  return localDayBoundary(localDateInTimeZone(zone, now), zone);
}

export function localDayBoundary(day: string, timeZone: string, next = false) {
  const [year, month, date] = day.split("-").map(Number);
  const target = addDays(year, month, date, next ? 1 : 0);
  return zonedDateTimeToUtc(target.year, target.month, target.day, 0, 0, timeZone).toISOString();
}

function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
) {
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  const dayMs = 24 * 60 * 60 * 1000;
  // Inspect both sides of a nearby clock change, then check each possible instant.
  // A UTC guess alone can use tomorrow's offset for today's local midnight.
  const offsets = new Set([-dayMs, 0, dayMs].map((delta) =>
    getTimeZoneOffsetMs(new Date(localAsUtc + delta), timeZone)));
  const candidates = [...offsets].map((offset) => localAsUtc - offset).sort((a, b) => a - b);
  const exact = candidates.find((instant) =>
    instant + getTimeZoneOffsetMs(new Date(instant), timeZone) === localAsUtc);
  // Use the first occurrence of a repeated time; advance across a skipped time.
  if (exact !== undefined) return new Date(exact);
  const afterGap = candidates.find((instant) =>
    instant + getTimeZoneOffsetMs(new Date(instant), timeZone) > localAsUtc);
  if (afterGap === undefined) throw new Error("Choose a valid shift date.");
  return new Date(afterGap);
}

function getTimeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = zoneFormatter(timeZone).formatToParts(date);

  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  const localAsUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );

  return localAsUtc - date.getTime();
}
