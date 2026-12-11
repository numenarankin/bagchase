/**
 * Timezone-aware UTC timestamp helpers for Inbox snooze, scheduled sends,
 * follow-up reminders, and business-hour sequence jitter.
 *
 * Pure isomorphic module (safe for both Server Components and Client Components).
 */

export type SnoozePresetKey = "later-today" | "tomorrow-9am" | "next-monday-9am";
export type SchedulePresetKey = "in-2-hours" | "tomorrow-8am" | "monday-9am";
export type ReminderPresetKey = "tomorrow" | "in-2-days" | "next-monday";

export const SNOOZE_PRESET_OPTIONS: { key: SnoozePresetKey; label: string }[] = [
  { key: "later-today", label: "Later today, 4:00 PM" },
  { key: "tomorrow-9am", label: "Tomorrow, 9:00 AM" },
  { key: "next-monday-9am", label: "Next Monday, 9:00 AM" },
];

export const SCHEDULE_PRESET_OPTIONS: { key: SchedulePresetKey; label: string }[] = [
  { key: "in-2-hours", label: "In 2 hours" },
  { key: "tomorrow-8am", label: "Tomorrow, 8:00 AM" },
  { key: "monday-9am", label: "Monday, 9:00 AM" },
];

export const REMINDER_PRESET_OPTIONS: { key: ReminderPresetKey; label: string }[] = [
  { key: "tomorrow", label: "Tomorrow" },
  { key: "in-2-days", label: "In 2 days" },
  { key: "next-monday", label: "Next Monday" },
];

function safeTimezone(tz?: string | null): string {
  const candidate = tz?.trim() || "America/Chicago";
  try {
    Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return "America/Chicago";
  }
}

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  weekday: number; // 0=Sun..6=Sat
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getLocalDateParts(date: Date, timezone?: string | null): LocalParts {
  const tz = safeTimezone(timezone);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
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
  const byType = new Map(parts.map((p) => [p.type, p.value]));

  return {
    year: Number(byType.get("year") ?? date.getUTCFullYear()),
    month: Number(byType.get("month") ?? date.getUTCMonth() + 1),
    day: Number(byType.get("day") ?? date.getUTCDate()),
    hour: Number(byType.get("hour") ?? date.getUTCHours()) % 24,
    minute: Number(byType.get("minute") ?? date.getUTCMinutes()),
    second: Number(byType.get("second") ?? date.getUTCSeconds()),
    weekday: WEEKDAY_MAP[byType.get("weekday") ?? "Mon"] ?? 1,
  };
}

/**
 * Converts a local wall-clock time in `timezone` into a UTC `Date`.
 * Uses iterative offset refinement (handles DST transitions accurately).
 */
export function zonedWallTimeToUtc(
  target: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second?: number;
  },
  timezone?: string | null
): Date {
  const tz = safeTimezone(timezone);
  const targetUtcMs = Date.UTC(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second ?? 0
  );

  let guess = targetUtcMs;
  for (let i = 0; i < 3; i++) {
    const local = getLocalDateParts(new Date(guess), tz);
    const localAsUtcMs = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second
    );
    const diff = targetUtcMs - localAsUtcMs;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess);
}

/**
 * Returns the UTC timestamp representing local midnight (00:00:00) today in `timezone`.
 */
export function getLocalMidnightUtc(timezone?: string | null, now = new Date()): Date {
  const local = getLocalDateParts(now, timezone);
  return zonedWallTimeToUtc(
    {
      year: local.year,
      month: local.month,
      day: local.day,
      hour: 0,
      minute: 0,
      second: 0,
    },
    timezone
  );
}

function addLocalDays(
  local: Pick<LocalParts, "year" | "month" | "day">,
  days: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(local.year, local.month - 1, local.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function daysUntilNextMonday(weekday: number): number {
  // 0=Sun -> 1, 1=Mon -> 7, 2=Tue -> 6, ... 6=Sat -> 2
  const delta = (8 - weekday) % 7;
  return delta === 0 ? 7 : delta;
}

export function computeSnoozePresetIso(
  preset: SnoozePresetKey,
  timezone?: string | null,
  now = new Date()
): string {
  const local = getLocalDateParts(now, timezone);
  if (preset === "later-today") {
    const dayOffset = local.hour >= 16 ? 1 : 0;
    const d = addLocalDays(local, dayOffset);
    return zonedWallTimeToUtc(
      { ...d, hour: dayOffset === 0 ? 16 : 9, minute: 0 },
      timezone
    ).toISOString();
  }
  if (preset === "tomorrow-9am") {
    const d = addLocalDays(local, 1);
    return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
  }
  const d = addLocalDays(local, daysUntilNextMonday(local.weekday));
  return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
}

export function computeSchedulePresetIso(
  preset: SchedulePresetKey,
  timezone?: string | null,
  now = new Date()
): string {
  if (preset === "in-2-hours") {
    return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
  }
  const local = getLocalDateParts(now, timezone);
  if (preset === "tomorrow-8am") {
    const d = addLocalDays(local, 1);
    return zonedWallTimeToUtc({ ...d, hour: 8, minute: 0 }, timezone).toISOString();
  }
  const d = addLocalDays(local, daysUntilNextMonday(local.weekday));
  return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
}

export function computeReminderPresetIso(
  preset: ReminderPresetKey,
  timezone?: string | null,
  now = new Date()
): string {
  const local = getLocalDateParts(now, timezone);
  if (preset === "tomorrow") {
    const d = addLocalDays(local, 1);
    return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
  }
  if (preset === "in-2-days") {
    const d = addLocalDays(local, 2);
    return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
  }
  const d = addLocalDays(local, daysUntilNextMonday(local.weekday));
  return zonedWallTimeToUtc({ ...d, hour: 9, minute: 0 }, timezone).toISOString();
}

export function customDateToUtcIso(
  yyyyMmDd: string,
  timezone?: string | null,
  hour = 9
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return zonedWallTimeToUtc({ year, month, day, hour, minute: 0 }, timezone).toISOString();
}

/**
 * Checks if `date` falls within business hours (Mon–Fri, 08:30–16:30) in `timezone`.
 */
export function isWithinBusinessHours(
  date: Date,
  timezone?: string | null,
  windowStartMinutes = 8 * 60 + 30,
  windowEndMinutes = 16 * 60 + 30
): boolean {
  const local = getLocalDateParts(date, timezone);
  if (local.weekday === 0 || local.weekday === 6) return false;
  const mins = local.hour * 60 + local.minute;
  return mins >= windowStartMinutes && mins <= windowEndMinutes;
}

/**
 * Computes a business-hour send slot (8:30 AM – 4:30 PM local Mon–Fri)
 * at least `delayDays` from `baseDate`, staggered by 5–15 min jitter from
 * any existing scheduled slots.
 */
export function computeStaggeredBusinessHourSlot(options: {
  timezone?: string | null;
  baseDate?: Date;
  delayDays?: number;
  existingSlots?: Date[];
  minJitterMinutes?: number;
  maxJitterMinutes?: number;
}): Date {
  const tz = safeTimezone(options.timezone);
  const base = options.baseDate ?? new Date();
  const delayDays = Math.max(0, options.delayDays ?? 0);
  const minJitter = options.minJitterMinutes ?? 5;
  const maxJitter = options.maxJitterMinutes ?? 15;
  const randomJitter = () =>
    minJitter + Math.floor(Math.random() * Math.max(1, maxJitter - minJitter + 1));

  let candidate: Date;

  if (delayDays === 0) {
    // Immediate staggered queue: start from base + jitter
    candidate = new Date(base.getTime() + randomJitter() * 60 * 1000);
  } else {
    // Future touch: pick a realistic morning/midday business slot (9:00 AM - 2:30 PM)
    const localBase = getLocalDateParts(base, tz);
    const targetDay = addLocalDays(localBase, delayDays);
    const randomHour = 9 + Math.floor(Math.random() * 6); // 9..14
    const randomMinute = Math.floor(Math.random() * 60);
    candidate = zonedWallTimeToUtc(
      { ...targetDay, hour: randomHour, minute: randomMinute },
      tz
    );
  }

  const snapToBusinessHours = (d: Date): Date => {
    const loc = getLocalDateParts(d, tz);
    const mins = loc.hour * 60 + loc.minute;
    if (loc.weekday === 6) {
      const mon = addLocalDays(loc, 2);
      return zonedWallTimeToUtc({ ...mon, hour: 8, minute: 30 + randomJitter() }, tz);
    }
    if (loc.weekday === 0) {
      const mon = addLocalDays(loc, 1);
      return zonedWallTimeToUtc({ ...mon, hour: 8, minute: 30 + randomJitter() }, tz);
    }
    if (mins < 8 * 60 + 30) {
      return zonedWallTimeToUtc(
        { year: loc.year, month: loc.month, day: loc.day, hour: 8, minute: 30 + randomJitter() },
        tz
      );
    }
    if (mins > 16 * 60 + 30) {
      const nextDays = loc.weekday === 5 ? 3 : 1;
      const nextDay = addLocalDays(loc, nextDays);
      return zonedWallTimeToUtc({ ...nextDay, hour: 8, minute: 30 + randomJitter() }, tz);
    }
    return d;
  };

  candidate = snapToBusinessHours(candidate);

  // Stagger away from any existing scheduled slot within `minJitter` minutes
  const existing = (options.existingSlots ?? []).map((d) => d.getTime()).sort((a, b) => a - b);
  let guard = 0;
  while (guard < 40) {
    const conflict = existing.find(
      (ts) => Math.abs(ts - candidate.getTime()) < minJitter * 60 * 1000
    );
    if (conflict === undefined) break;
    candidate = snapToBusinessHours(
      new Date(conflict + randomJitter() * 60 * 1000)
    );
    guard += 1;
  }

  return candidate;
}

/**
 * Formats an ISO-8601 UTC timestamp for compact inbox list display in the user's timezone.
 */
export function formatInboxListTimestamp(
  iso: string | null | undefined,
  timezone?: string | null,
  now = new Date()
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const tz = safeTimezone(timezone);
  const nowParts = getLocalDateParts(now, tz);
  const dateParts = getLocalDateParts(date, tz);

  const sameDay =
    nowParts.year === dateParts.year &&
    nowParts.month === dateParts.month &&
    nowParts.day === dateParts.day;

  if (sameDay) {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  const yesterday = addLocalDays(nowParts, -1);
  if (
    yesterday.year === dateParts.year &&
    yesterday.month === dateParts.month &&
    yesterday.day === dateParts.day
  ) {
    return "Yesterday";
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
  }).format(date);
}

/**
 * Formats an ISO-8601 UTC timestamp with full date + time for message headers, snooze, and schedule banners.
 */
export function formatInboxDateTime(
  iso: string | null | undefined,
  timezone?: string | null
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const tz = safeTimezone(timezone);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatRelativeSyncedAt(iso: string | null | undefined): string {
  if (!iso) return "never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "never";
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "1 KB";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
