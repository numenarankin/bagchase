import { z } from "zod";
import { isHttpOrHttpsUrl } from "@/lib/security/url";
import { hourlyToAnnualUsd, type FollowUpState } from "@/lib/pipeline/types";

export const uuidSchema = z.string().uuid("Invalid UUID identifier");

export const kanbanStageSchema = z.enum([
  "Saved",
  "Applied",
  "Outreach",
  "Interviewing",
  "Offer",
  "Closed",
  "Lost",
]);

export const priorityLevelSchema = z.enum(["High", "Medium", "Low"]);

export const remoteStatusSchema = z.enum(["Remote", "Hybrid", "On-site"]);

export const remoteVerificationSchema = z.enum([
  "true_remote",
  "state_restricted",
  "hybrid_disguised",
  "onsite",
  "unclear",
]);

export const employmentTypeSchema = z.enum([
  "w2_full_time",
  "w2_part_time",
  "contract_1099",
  "fractional",
  "unclear",
]);

export const healthcareStatusSchema = z.enum(["confirmed", "unlisted", "none"]);

export const employerKindSchema = z.enum([
  "direct_hire",
  "staffing_agency",
  "va_agency",
]);

export const coverLetterStatusSchema = z.enum(["None", "Drafted", "Ready"]);

export const contactPersonaSchema = z.enum([
  "target_exec",
  "chief_of_staff",
  "hiring_manager",
  "recruiter",
  "warm_bridge",
  "peer",
]);

export const interviewRoundTypeSchema = z.enum([
  "screen",
  "hiring_manager",
  "executive",
  "panel",
  "work_trial",
  "final",
  "debrief",
]);

export const interviewStatusSchema = z.enum([
  "scheduled",
  "completed",
  "passed",
  "declined",
  "canceled",
]);

const optionalSafeUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === "" || isHttpOrHttpsUrl(v), {
    message: "URL must be a valid http:// or https:// address",
  });

const salaryUsdSchema = z.number().int().min(0).max(5_000_000).nullable();

export const createOpportunitySchema = z.object({
  company: z.string().trim().min(1, "Company is required").max(160),
  companyDomain: z.string().trim().max(160).optional(),
  role: z.string().trim().min(1, "Role title is required").max(200),
  location: z.string().trim().max(160).optional().default("Remote (US)"),
  jobUrl: optionalSafeUrlSchema.optional().default(""),
  stage: kanbanStageSchema.optional().default("Saved"),
  trackKey: z.string().trim().min(1).max(80).optional().default("c-suite-ea"),
  priority: priorityLevelSchema.optional().default("Medium"),
  remoteStatus: remoteStatusSchema.optional().default("Remote"),
  remoteVerification: remoteVerificationSchema.optional().default("unclear"),
  employmentType: employmentTypeSchema.optional().default("w2_full_time"),
  healthcareStatus: healthcareStatusSchema.optional().default("unlisted"),
  employerKind: employerKindSchema.optional().default("direct_hire"),
  salaryMinUsd: salaryUsdSchema.optional(),
  salaryMaxUsd: salaryUsdSchema.optional(),
  targetCompUsd: salaryUsdSchema.optional(),
  hourlyMinUsd: z.number().min(1).max(2000).nullable().optional(),
  hourlyMaxUsd: z.number().min(1).max(2000).nullable().optional(),
  resumeVariantId: uuidSchema.nullable().optional(),
  coverLetterStatus: coverLetterStatusSchema.optional().default("None"),
  fitScore: z.number().int().min(0).max(100).optional(),
  conversionScore: z.number().int().min(0).max(100).optional(),
  priorityScore: z.number().int().min(0).max(100).optional(),
  strengths: z.array(z.string().trim().max(300)).max(20).optional(),
  gaps: z.array(z.string().trim().max(300)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  discoveredJobId: uuidSchema.nullable().optional(),
});

export const updateOpportunitySchema = z.object({
  company: z.string().trim().min(1).max(160).optional(),
  companyDomain: z.string().trim().max(160).optional(),
  role: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().max(160).optional(),
  jobUrl: optionalSafeUrlSchema.optional(),
  stage: kanbanStageSchema.optional(),
  trackKey: z.string().trim().min(1).max(80).optional(),
  priority: priorityLevelSchema.optional(),
  remoteStatus: remoteStatusSchema.optional(),
  remoteVerification: remoteVerificationSchema.optional(),
  employmentType: employmentTypeSchema.optional(),
  healthcareStatus: healthcareStatusSchema.optional(),
  employerKind: employerKindSchema.optional(),
  salaryMinUsd: salaryUsdSchema.optional(),
  salaryMaxUsd: salaryUsdSchema.optional(),
  targetCompUsd: salaryUsdSchema.optional(),
  resumeVariantId: uuidSchema.nullable().optional(),
  tailoredResumeId: uuidSchema.nullable().optional(),
  coverLetterDraftId: uuidSchema.nullable().optional(),
  coverLetterStatus: coverLetterStatusSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  strengths: z.array(z.string().trim().max(300)).max(20).optional(),
  gaps: z.array(z.string().trim().max(300)).max(20).optional(),
  appliedAt: z.string().datetime().nullable().optional(),
});

export const moveOpportunitySchema = z.object({
  targetStage: kanbanStageSchema,
  targetTrackKey: z.string().trim().min(1).max(80).nullable().optional(),
  prevPosition: z.number().finite().nullable().optional(),
  nextPosition: z.number().finite().nullable().optional(),
  orderedIdsInStage: z.array(uuidSchema).max(500).optional(),
});

export const followUpPatchSchema = z.object({
  action: z.enum(["set", "reschedule", "done", "clear"]),
  label: z.string().trim().min(1).max(240).optional(),
  preset: z.enum(["Tomorrow", "In 2d", "Next Mon"]).optional(),
  customDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Custom date must be YYYY-MM-DD")
    .optional(),
  dueAt: z.string().datetime().optional(),
});

export const createSubtaskSchema = z.object({
  title: z.string().trim().min(1, "Subtask title is required").max(280),
});

export const updateSubtaskSchema = z
  .object({
    title: z.string().trim().min(1).max(280).optional(),
    done: z.boolean().optional(),
    sortOrder: z.number().finite().optional(),
  })
  .refine((v) => v.title !== undefined || v.done !== undefined || v.sortOrder !== undefined, {
    message: "At least one field must be provided",
  });

export const createNoteSchema = z.object({
  message: z.string().trim().min(1, "Note cannot be empty").max(4000),
});

export const updateNoteSchema = z.object({
  message: z.string().trim().min(1, "Note cannot be empty").max(4000),
});

export const linkContactSchema = z
  .object({
    contactId: uuidSchema.optional(),
    newContact: z
      .object({
        name: z.string().trim().min(1).max(160),
        title: z.string().trim().max(160).optional().default(""),
        company: z.string().trim().max(160).optional().default(""),
        email: z.string().trim().email().nullable().optional(),
        linkedinUrl: optionalSafeUrlSchema.nullable().optional(),
      })
      .optional(),
    persona: contactPersonaSchema.optional().default("hiring_manager"),
    isPrimary: z.boolean().optional().default(false),
  })
  .refine((v) => Boolean(v.contactId || v.newContact), {
    message: "Either contactId or newContact must be provided",
  });

export const unlinkContactSchema = z.object({
  contactId: uuidSchema,
});

export const linkThreadSchema = z.object({
  threadId: uuidSchema,
});

export const unlinkThreadSchema = z.object({
  threadId: uuidSchema,
});

const interviewerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  title: z.string().trim().max(160).optional(),
  contactId: uuidSchema.optional(),
});

export const createInterviewSchema = z.object({
  title: z.string().trim().min(1, "Round title is required").max(200),
  roundType: interviewRoundTypeSchema.optional().default("screen"),
  scheduledAt: z.string().datetime().nullable().optional(),
  durationMinutes: z.number().int().min(10).max(480).optional().default(45),
  interviewers: z.array(interviewerSchema).max(20).optional().default([]),
  meetingUrl: optionalSafeUrlSchema.nullable().optional(),
  status: interviewStatusSchema.optional().default("scheduled"),
  prepNotes: z.string().trim().max(8000).optional().default(""),
});

export const updateInterviewSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  roundType: interviewRoundTypeSchema.optional(),
  scheduledAt: z.string().datetime().nullable().optional(),
  durationMinutes: z.number().int().min(10).max(480).optional(),
  interviewers: z.array(interviewerSchema).max(20).optional(),
  meetingUrl: optionalSafeUrlSchema.nullable().optional(),
  status: interviewStatusSchema.optional(),
  prepNotes: z.string().trim().max(8000).optional(),
});

/**
 * Normalizes annual or hourly compensation inputs into standardized full-USD integers.
 */
export function normalizeOpportunityComp(input: {
  salaryMinUsd?: number | null;
  salaryMaxUsd?: number | null;
  targetCompUsd?: number | null;
  hourlyMinUsd?: number | null;
  hourlyMaxUsd?: number | null;
}): {
  salaryMinUsd: number | null;
  salaryMaxUsd: number | null;
  targetCompUsd: number | null;
} {
  let minUsd =
    typeof input.salaryMinUsd === "number" && input.salaryMinUsd > 0
      ? Math.round(input.salaryMinUsd)
      : null;
  let maxUsd =
    typeof input.salaryMaxUsd === "number" && input.salaryMaxUsd > 0
      ? Math.round(input.salaryMaxUsd)
      : null;

  if (minUsd === null && typeof input.hourlyMinUsd === "number" && input.hourlyMinUsd > 0) {
    minUsd = hourlyToAnnualUsd(input.hourlyMinUsd);
  }
  if (maxUsd === null && typeof input.hourlyMaxUsd === "number" && input.hourlyMaxUsd > 0) {
    maxUsd = hourlyToAnnualUsd(input.hourlyMaxUsd);
  }

  if (minUsd !== null && maxUsd !== null && maxUsd < minUsd) {
    maxUsd = minUsd;
  }

  let targetUsd =
    typeof input.targetCompUsd === "number" && input.targetCompUsd > 0
      ? Math.round(input.targetCompUsd)
      : null;

  if (targetUsd === null) {
    if (minUsd !== null && maxUsd !== null) {
      targetUsd = Math.round((minUsd + maxUsd) / 2);
    } else if (minUsd !== null) {
      targetUsd = minUsd;
    } else if (maxUsd !== null) {
      targetUsd = maxUsd;
    }
  }

  return {
    salaryMinUsd: minUsd,
    salaryMaxUsd: maxUsd,
    targetCompUsd: targetUsd,
  };
}

/**
 * Converts a local calendar date (`YYYY-MM-DD`) at 09:00 AM in `timezone` into a UTC Date.
 */
function zonedMorningToUtc(
  year: number,
  month: number,
  day: number,
  timezone: string,
  hour = 9
): Date {
  const safeTz = timezone || "America/Chicago";
  // Start with UTC guess at year-month-day hour:00:00Z and correct by offset.
  const guessUtcMs = Date.UTC(year, month - 1, day, hour, 0, 0);
  try {
    const partsFmt = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    const parts = partsFmt.formatToParts(new Date(guessUtcMs));
    const getNum = (type: string) =>
      Number.parseInt(parts.find((p) => p.type === type)?.value ?? "0", 10);
    const zonedAsUtcMs = Date.UTC(
      getNum("year"),
      getNum("month") - 1,
      getNum("day"),
      getNum("hour"),
      getNum("minute"),
      getNum("second")
    );
    const offsetMs = zonedAsUtcMs - guessUtcMs;
    return new Date(guessUtcMs - offsetMs);
  } catch {
    return new Date(guessUtcMs);
  }
}

function getCurrentLocalYmd(timezone: string): {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
} {
  const now = new Date();
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "America/Chicago",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
    });
    const parts = fmt.formatToParts(now);
    const year = Number.parseInt(
      parts.find((p) => p.type === "year")?.value ?? String(now.getUTCFullYear()),
      10
    );
    const month = Number.parseInt(
      parts.find((p) => p.type === "month")?.value ?? String(now.getUTCMonth() + 1),
      10
    );
    const day = Number.parseInt(
      parts.find((p) => p.type === "day")?.value ?? String(now.getUTCDate()),
      10
    );
    const wdStr = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
    const wdMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    return { year, month, day, dayOfWeek: wdMap[wdStr] ?? now.getUTCDay() };
  } catch {
    return {
      year: now.getUTCFullYear(),
      month: now.getUTCMonth() + 1,
      day: now.getUTCDate(),
      dayOfWeek: now.getUTCDay(),
    };
  }
}

/**
 * Resolves preset (`Tomorrow`, `In 2d`, `Next Mon`), `customDate` (`YYYY-MM-DD`),
 * or explicit ISO `dueAt` into a UTC `timestamptz` ISO string + computed `FollowUpState`.
 */
export function resolveFollowUpDueAt(
  input: {
    preset?: "Tomorrow" | "In 2d" | "Next Mon";
    customDate?: string;
    dueAt?: string;
  },
  timezone = "America/Chicago"
): { dueAtIso: string; state: FollowUpState } {
  let targetDate: Date;

  if (input.dueAt) {
    targetDate = new Date(input.dueAt);
  } else if (input.customDate) {
    const [y, m, d] = input.customDate.split("-").map((n) => Number.parseInt(n, 10));
    targetDate = zonedMorningToUtc(y, m, d, timezone, 9);
  } else {
    const local = getCurrentLocalYmd(timezone);
    let addDays = 1;
    if (input.preset === "In 2d") {
      addDays = 2;
    } else if (input.preset === "Next Mon") {
      // Days until next Monday (1 = Mon; if today is Mon, +7)
      const delta = (8 - local.dayOfWeek) % 7;
      addDays = delta === 0 ? 7 : delta;
    }
    const baseUtc = new Date(Date.UTC(local.year, local.month - 1, local.day + addDays));
    targetDate = zonedMorningToUtc(
      baseUtc.getUTCFullYear(),
      baseUtc.getUTCMonth() + 1,
      baseUtc.getUTCDate(),
      timezone,
      9
    );
  }

  const nowMs = Date.now();
  const targetMs = targetDate.getTime();
  const hoursUntil = (targetMs - nowMs) / (1000 * 60 * 60);

  let state: FollowUpState = "scheduled";
  if (hoursUntil < 0) {
    state = "overdue";
  } else if (hoursUntil <= 48) {
    state = "due-soon";
  }

  return {
    dueAtIso: targetDate.toISOString(),
    state,
  };
}
