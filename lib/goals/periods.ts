export type QuotaCadence = "weekly" | "monthly";

export interface PeriodWindow {
  cadence: QuotaCadence;
  timezone: string;
  tzShort: string;
  /** Inclusive local start date ("YYYY-MM-DD"). */
  periodStartDate: string;
  /** Inclusive local end date ("YYYY-MM-DD"). */
  periodEndDate: string;
  /** Inclusive UTC start timestamp ISO string. */
  startUtcIso: string;
  /** Exclusive UTC end timestamp ISO string (next period start). */
  endUtcIso: string;
  /** Elapsed fraction of the current period clamped to [0.05, 1]. */
  elapsedFraction: number;
  /** Human-readable countdown, e.g. "3d 4h" or "18d". */
  remainingLabel: string;
  /** Human-readable end label, e.g. "Ends Sun, Dec 13 (CST)". */
  endsLabel: string;
  /** Short period label for history cards, e.g. "Dec 7" or "Dec 2026". */
  periodLabel: string;
}

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  /** ISO weekday: 1 = Monday .. 7 = Sunday */
  weekday: number;
}

const DEFAULT_TIMEZONE = "America/Chicago";

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const SHORT_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function normalizeTimezone(tz: string | null | undefined): string {
  const candidate = (tz ?? "").trim();
  if (!candidate) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getZonedDateParts(date: Date, rawTimezone: string): ZonedDateParts {
  const timeZone = normalizeTimezone(rawTimezone);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let hour = 0;
  let minute = 0;
  let second = 0;
  let weekday = 1;

  for (const part of parts) {
    if (part.type === "year") year = Number.parseInt(part.value, 10);
    else if (part.type === "month") month = Number.parseInt(part.value, 10);
    else if (part.type === "day") day = Number.parseInt(part.value, 10);
    else if (part.type === "hour") hour = Number.parseInt(part.value, 10) % 24;
    else if (part.type === "minute") minute = Number.parseInt(part.value, 10);
    else if (part.type === "second") second = Number.parseInt(part.value, 10);
    else if (part.type === "weekday") {
      weekday = WEEKDAY_MAP[part.value] ?? 1;
    }
  }

  return { year, month, day, hour, minute, second, weekday };
}

export function getShortTimezoneLabel(date: Date, rawTimezone: string): string {
  const timeZone = normalizeTimezone(rawTimezone);
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value;
    return tzPart || "UTC";
  } catch {
    return "UTC";
  }
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getLocalDateString(date: Date, rawTimezone: string): string {
  const parts = getZonedDateParts(date, rawTimezone);
  return formatIsoDate(parts.year, parts.month, parts.day);
}

/**
 * Adds deltaDays to a calendar date (year, month 1..12, day 1..31) purely in calendar math.
 */
export function addCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number
): { year: number; month: number; day: number; weekday: number } {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: utcDay === 0 ? 7 : utcDay,
  };
}

/**
 * Converts a local wall-clock date/time in `timeZone` to a UTC `Date`.
 * Uses two-pass offset adjustment so DST spring-forward/fall-back boundaries resolve accurately.
 */
export function zonedLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  rawTimezone: string
): Date {
  const timeZone = normalizeTimezone(rawTimezone);
  const desiredUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let guessMs = desiredUtcMs;

  for (let pass = 0; pass < 3; pass++) {
    const actual = getZonedDateParts(new Date(guessMs), timeZone);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const diffMs = desiredUtcMs - actualAsUtcMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

function formatRemainingDuration(remainingMs: number): string {
  const clampedMs = Math.max(0, remainingMs);
  const totalMinutes = Math.floor(clampedMs / 60_000);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = totalMinutes % 60;

  if (days >= 7) return `${days}d`;
  if (days >= 1) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours >= 1) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${Math.max(1, minutes)}m`;
}

function buildPeriodWindowFromBounds(
  cadence: QuotaCadence,
  timezone: string,
  startCal: { year: number; month: number; day: number },
  endCalInclusive: { year: number; month: number; day: number; weekday: number },
  nextStartCal: { year: number; month: number; day: number },
  now: Date
): PeriodWindow {
  const startUtc = zonedLocalToUtc(
    startCal.year,
    startCal.month,
    startCal.day,
    0,
    0,
    0,
    timezone
  );
  const endUtc = zonedLocalToUtc(
    nextStartCal.year,
    nextStartCal.month,
    nextStartCal.day,
    0,
    0,
    0,
    timezone
  );

  const totalMs = Math.max(1, endUtc.getTime() - startUtc.getTime());
  const elapsedMs = now.getTime() - startUtc.getTime();
  const rawFraction = elapsedMs / totalMs;
  const elapsedFraction = Math.min(1, Math.max(0.05, rawFraction));
  const remainingMs = Math.max(0, endUtc.getTime() - now.getTime());
  const tzShort = getShortTimezoneLabel(now, timezone);

  const endMonthName = SHORT_MONTHS[endCalInclusive.month - 1] ?? "Dec";
  const endWeekdayName = SHORT_WEEKDAYS[endCalInclusive.weekday - 1] ?? "Sun";
  const startMonthName = SHORT_MONTHS[startCal.month - 1] ?? "Jan";

  const endsLabel =
    cadence === "weekly"
      ? `Ends ${endWeekdayName}, ${endMonthName} ${endCalInclusive.day} (${tzShort})`
      : `Ends ${endMonthName} ${endCalInclusive.day} (${tzShort})`;

  const periodLabel =
    cadence === "weekly"
      ? `${startMonthName} ${startCal.day}`
      : `${startMonthName} ${startCal.year}`;

  return {
    cadence,
    timezone,
    tzShort,
    periodStartDate: formatIsoDate(startCal.year, startCal.month, startCal.day),
    periodEndDate: formatIsoDate(
      endCalInclusive.year,
      endCalInclusive.month,
      endCalInclusive.day
    ),
    startUtcIso: startUtc.toISOString(),
    endUtcIso: endUtc.toISOString(),
    elapsedFraction,
    remainingLabel: formatRemainingDuration(remainingMs),
    endsLabel,
    periodLabel,
  };
}

/**
 * Computes timezone-aware ISO week (Mon 00:00 -> next Mon 00:00) or calendar month
 * boundaries, elapsed fraction, and countdown labels.
 */
export function getPeriodWindow(
  cadence: QuotaCadence,
  rawTimezone: string,
  now: Date = new Date()
): PeriodWindow {
  const timezone = normalizeTimezone(rawTimezone);
  const parts = getZonedDateParts(now, timezone);

  if (cadence === "weekly") {
    const monday = addCalendarDays(parts.year, parts.month, parts.day, -(parts.weekday - 1));
    const sunday = addCalendarDays(monday.year, monday.month, monday.day, 6);
    const nextMonday = addCalendarDays(monday.year, monday.month, monday.day, 7);
    return buildPeriodWindowFromBounds(
      "weekly",
      timezone,
      monday,
      sunday,
      nextMonday,
      now
    );
  }

  const monthStart = { year: parts.year, month: parts.month, day: 1 };
  const nextMonthYear = parts.month === 12 ? parts.year + 1 : parts.year;
  const nextMonth = parts.month === 12 ? 1 : parts.month + 1;
  const nextMonthStart = { year: nextMonthYear, month: nextMonth, day: 1 };
  const monthEnd = addCalendarDays(nextMonthYear, nextMonth, 1, -1);

  return buildPeriodWindowFromBounds(
    "monthly",
    timezone,
    monthStart,
    monthEnd,
    nextMonthStart,
    now
  );
}

/**
 * Computes the most recently completed period strictly before the current local period.
 * Used by `/api/cron/goal-snapshots` to lock closed weekly/monthly snapshots safely across timezones.
 */
export function getPreviousClosedPeriodWindow(
  cadence: QuotaCadence,
  rawTimezone: string,
  now: Date = new Date()
): PeriodWindow {
  const timezone = normalizeTimezone(rawTimezone);
  const parts = getZonedDateParts(now, timezone);

  if (cadence === "weekly") {
    const thisMonday = addCalendarDays(
      parts.year,
      parts.month,
      parts.day,
      -(parts.weekday - 1)
    );
    const prevMonday = addCalendarDays(thisMonday.year, thisMonday.month, thisMonday.day, -7);
    const prevSunday = addCalendarDays(thisMonday.year, thisMonday.month, thisMonday.day, -1);
    return buildPeriodWindowFromBounds(
      "weekly",
      timezone,
      prevMonday,
      prevSunday,
      thisMonday,
      now
    );
  }

  const thisMonthStart = { year: parts.year, month: parts.month, day: 1 };
  const prevYear = parts.month === 1 ? parts.year - 1 : parts.year;
  const prevMonth = parts.month === 1 ? 12 : parts.month - 1;
  const prevMonthStart = { year: prevYear, month: prevMonth, day: 1 };
  const prevMonthEnd = addCalendarDays(parts.year, parts.month, 1, -1);

  return buildPeriodWindowFromBounds(
    "monthly",
    timezone,
    prevMonthStart,
    prevMonthEnd,
    thisMonthStart,
    now
  );
}

export function periodElapsedFraction(
  cadence: QuotaCadence,
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date()
): number {
  return getPeriodWindow(cadence, timezone, now).elapsedFraction;
}

/**
 * Counts consecutive periods with >= 80% attainment from newest backward.
 * An in-progress current period below 80% does not prematurely break a completed streak.
 */
export function computeAccountabilityStreak(
  entries: Array<{
    attainmentPct: number;
    isCurrent?: boolean;
    isPlaceholder?: boolean;
  }>
): number {
  const realEntries = entries.filter((e) => !e.isPlaceholder);
  let idx = realEntries.length - 1;
  if (idx >= 0 && realEntries[idx].isCurrent && realEntries[idx].attainmentPct < 80) {
    idx -= 1;
  }
  let streak = 0;
  for (let i = idx; i >= 0; i--) {
    if (realEntries[i].attainmentPct >= 80) streak++;
    else break;
  }
  return streak;
}

/**
 * Formats a task due timestamp relative to the user's local timezone.
 */
export function formatDueLabelInTimezone(
  dueAtIso: string | null | undefined,
  rawTimezone: string,
  now: Date = new Date()
): { dueLabel: string; dueToday: boolean; isOverdue: boolean } {
  if (!dueAtIso) {
    return { dueLabel: "No date", dueToday: false, isOverdue: false };
  }

  const dueDate = new Date(dueAtIso);
  if (Number.isNaN(dueDate.getTime())) {
    return { dueLabel: "No date", dueToday: false, isOverdue: false };
  }

  const timezone = normalizeTimezone(rawTimezone);
  const nowParts = getZonedDateParts(now, timezone);
  const dueParts = getZonedDateParts(dueDate, timezone);

  const nowDayKey = Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day);
  const dueDayKey = Date.UTC(dueParts.year, dueParts.month - 1, dueParts.day);
  const diffDays = Math.round((dueDayKey - nowDayKey) / 86_400_000);

  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      dueLabel: overdueDays === 1 ? "Yesterday" : `${overdueDays}d overdue`,
      dueToday: true,
      isOverdue: true,
    };
  }
  if (diffDays === 0) {
    return { dueLabel: "Today", dueToday: true, isOverdue: false };
  }
  if (diffDays === 1) {
    return { dueLabel: "Tomorrow", dueToday: false, isOverdue: false };
  }

  const monthName = SHORT_MONTHS[dueParts.month - 1] ?? "Jan";
  return {
    dueLabel: `${monthName} ${dueParts.day}`,
    dueToday: false,
    isOverdue: false,
  };
}

/**
 * Resolves a human due preset ("Today", "Tomorrow", "Next Mon") to 5:00 PM local time in UTC ISO.
 */
export function resolveDuePresetToUtcIso(
  preset: "Today" | "Tomorrow" | "Next Mon",
  rawTimezone: string,
  now: Date = new Date()
): string {
  const timezone = normalizeTimezone(rawTimezone);
  const parts = getZonedDateParts(now, timezone);

  let targetCal: { year: number; month: number; day: number };
  if (preset === "Today") {
    targetCal = { year: parts.year, month: parts.month, day: parts.day };
  } else if (preset === "Tomorrow") {
    targetCal = addCalendarDays(parts.year, parts.month, parts.day, 1);
  } else {
    // Next Monday (always 1..7 days ahead)
    const daysUntilNextMon = ((8 - parts.weekday) % 7) || 7;
    targetCal = addCalendarDays(parts.year, parts.month, parts.day, daysUntilNextMon);
  }

  return zonedLocalToUtc(
    targetCal.year,
    targetCal.month,
    targetCal.day,
    17,
    0,
    0,
    timezone
  ).toISOString();
}
