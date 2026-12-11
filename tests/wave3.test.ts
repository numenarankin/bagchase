import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  computeAccountabilityStreak,
  formatDueLabelInTimezone,
  getLocalDateString,
  getPeriodWindow,
  getPreviousClosedPeriodWindow,
  normalizeTimezone,
  periodElapsedFraction,
  resolveDuePresetToUtcIso,
} from "@/lib/goals/periods";
import {
  DEFAULT_MODEL_CHOICE,
  getModelChoiceMeta,
  isModelChoice,
  MODEL_CHOICES,
  modelChoiceLabel,
  modelChoiceSubtitle,
} from "@/lib/ai/model-choice";
import {
  OPENROUTER_MODELS,
  getOpenRouterProvider,
  resolveEmbeddingModelId,
  resolveModelId,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import { EnvNotConfiguredError } from "@/lib/env";
import {
  buildDeterministicBriefSegments,
  buildEmptyMorningBriefMetrics,
} from "@/lib/dashboard/data";
import {
  generateMorningBriefNarrative,
  sanitizeBriefSegments,
} from "@/lib/dashboard/morning-brief";
import {
  createOrionTools,
  executeProposalAction,
  resolveAutonomyMode,
  sanitizeInternalHref,
  type AutonomySettings,
  type ProposalDbRow,
} from "@/lib/ai/orion-tools";
import type { SupabaseClient } from "@supabase/supabase-js";

// ---------------------------------------------------------------------------
// 1. Goals: Timezone-Aware Periods, Clamping, Streaks & Countdown Labels
// ---------------------------------------------------------------------------
describe("lib/goals/periods", () => {
  it("normalizes valid IANA timezones and falls back to America/Chicago", () => {
    expect(normalizeTimezone("America/New_York")).toBe("America/New_York");
    expect(normalizeTimezone("UTC")).toBe("UTC");
    expect(normalizeTimezone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(normalizeTimezone("")).toBe("America/Chicago");
    expect(normalizeTimezone(null)).toBe("America/Chicago");
    expect(normalizeTimezone(undefined)).toBe("America/Chicago");
    expect(normalizeTimezone("Mars/Olympus_Mons")).toBe("America/Chicago");
  });

  it("computes timezone-aware Mon–Sun weekly boundaries across UTC day rollovers", () => {
    // 2026-12-14T02:00:00Z is Monday 02:00 in UTC,
    // but still Sunday 2026-12-13 20:00 CST in America/Chicago!
    const instant = new Date("2026-12-14T02:00:00.000Z");

    const chicagoWeek = getPeriodWindow("weekly", "America/Chicago", instant);
    expect(chicagoWeek.periodStartDate).toBe("2026-12-07");
    expect(chicagoWeek.periodEndDate).toBe("2026-12-13");
    expect(chicagoWeek.startUtcIso).toBe("2026-12-07T06:00:00.000Z");
    expect(chicagoWeek.endUtcIso).toBe("2026-12-14T06:00:00.000Z");
    expect(chicagoWeek.periodLabel).toBe("Dec 7");
    expect(chicagoWeek.endsLabel).toMatch(/^Ends Sun, Dec 13 \(.+\)$/);
    expect(chicagoWeek.remainingLabel).toBe("4h");

    const utcWeek = getPeriodWindow("weekly", "UTC", instant);
    expect(utcWeek.periodStartDate).toBe("2026-12-14");
    expect(utcWeek.periodEndDate).toBe("2026-12-20");
    expect(utcWeek.startUtcIso).toBe("2026-12-14T00:00:00.000Z");
    expect(utcWeek.endUtcIso).toBe("2026-12-21T00:00:00.000Z");
    expect(utcWeek.periodLabel).toBe("Dec 14");
    expect(utcWeek.endsLabel).toBe("Ends Sun, Dec 20 (UTC)");
  });

  it("handles DST spring-forward week boundaries accurately in America/Chicago", () => {
    // US DST 2026 starts Sunday, March 8, 2026.
    const midDstWeek = new Date("2026-03-05T18:00:00.000Z");
    const win = getPeriodWindow("weekly", "America/Chicago", midDstWeek);

    expect(win.periodStartDate).toBe("2026-03-02");
    expect(win.periodEndDate).toBe("2026-03-08");
    // Mon Mar 2 00:00 CST = UTC-6 -> 06:00Z
    expect(win.startUtcIso).toBe("2026-03-02T06:00:00.000Z");
    // Mon Mar 9 00:00 CDT = UTC-5 -> 05:00Z
    expect(win.endUtcIso).toBe("2026-03-09T05:00:00.000Z");
  });

  it("computes monthly window boundaries including leap years and year rollover", () => {
    const leapFeb = getPeriodWindow(
      "monthly",
      "UTC",
      new Date("2024-02-15T12:00:00.000Z")
    );
    expect(leapFeb.periodStartDate).toBe("2024-02-01");
    expect(leapFeb.periodEndDate).toBe("2024-02-29");
    expect(leapFeb.startUtcIso).toBe("2024-02-01T00:00:00.000Z");
    expect(leapFeb.endUtcIso).toBe("2024-03-01T00:00:00.000Z");
    expect(leapFeb.periodLabel).toBe("Feb 2024");
    expect(leapFeb.endsLabel).toBe("Ends Feb 29 (UTC)");

    const decRollover = getPeriodWindow(
      "monthly",
      "America/Chicago",
      new Date("2026-12-10T18:00:00.000Z")
    );
    expect(decRollover.periodStartDate).toBe("2026-12-01");
    expect(decRollover.periodEndDate).toBe("2026-12-31");
    expect(decRollover.startUtcIso).toBe("2026-12-01T06:00:00.000Z");
    expect(decRollover.endUtcIso).toBe("2027-01-01T06:00:00.000Z");
    expect(decRollover.periodLabel).toBe("Dec 2026");
  });

  it("computes previous closed weekly and monthly windows strictly before the current period", () => {
    const now = new Date("2027-01-05T15:00:00.000Z"); // Tue Jan 5 2027
    const curWeek = getPeriodWindow("weekly", "UTC", now);
    const prevWeek = getPreviousClosedPeriodWindow("weekly", "UTC", now);
    expect(prevWeek.periodStartDate).toBe("2026-12-28");
    expect(prevWeek.periodEndDate).toBe("2027-01-03");
    expect(prevWeek.endUtcIso).toBe(curWeek.startUtcIso);

    const curMonth = getPeriodWindow("monthly", "UTC", now);
    const prevMonth = getPreviousClosedPeriodWindow("monthly", "UTC", now);
    expect(prevMonth.periodStartDate).toBe("2026-12-01");
    expect(prevMonth.periodEndDate).toBe("2026-12-31");
    expect(prevMonth.endUtcIso).toBe(curMonth.startUtcIso);
  });

  it("clamps elapsedFraction within [0.05, 1] (always strictly within 0..1)", () => {
    // At exact Monday 00:00:00 UTC -> raw fraction = 0, clamped to 0.05
    const startOfWeek = new Date("2026-12-07T00:00:00.000Z");
    const atStart = periodElapsedFraction("weekly", "UTC", startOfWeek);
    expect(atStart).toBe(0.05);
    expect(atStart).toBeGreaterThanOrEqual(0);
    expect(atStart).toBeLessThanOrEqual(1);

    // Exactly halfway through a 7-day UTC week (3.5 days = Thu 12:00 UTC)
    const midWeek = new Date("2026-12-10T12:00:00.000Z");
    const atMid = periodElapsedFraction("weekly", "UTC", midWeek);
    expect(atMid).toBeCloseTo(0.5, 6);

    // Closed previous window has now > endUtc -> raw fraction > 1, clamped to 1
    const closedPrev = getPreviousClosedPeriodWindow("weekly", "UTC", midWeek);
    expect(closedPrev.elapsedFraction).toBe(1);
    expect(closedPrev.remainingLabel).toBe("1m");
  });

  it("formats countdown remainingLabel accurately across days, hours, and minutes", () => {
    // >= 7 days remaining: shows days only ("18d")
    const monthly18d = getPeriodWindow(
      "monthly",
      "UTC",
      new Date("2026-12-13T12:00:00.000Z")
    );
    expect(monthly18d.remainingLabel).toBe("18d");

    // 1..6 days + hours remaining: "3d 4h"
    // Week ends Mon 2026-12-14T00:00:00Z; 3d 4h prior is Thu 2026-12-10T20:00:00Z
    const weekly3d4h = getPeriodWindow(
      "weekly",
      "UTC",
      new Date("2026-12-10T20:00:00.000Z")
    );
    expect(weekly3d4h.remainingLabel).toBe("3d 4h");

    // Exact whole days without leftover hours: "3d"
    const weekly3d = getPeriodWindow(
      "weekly",
      "UTC",
      new Date("2026-12-11T00:00:00.000Z")
    );
    expect(weekly3d.remainingLabel).toBe("3d");

    // Hours + minutes (< 1 day): "5h 30m"
    const weekly5h30m = getPeriodWindow(
      "weekly",
      "UTC",
      new Date("2026-12-13T18:30:00.000Z")
    );
    expect(weekly5h30m.remainingLabel).toBe("5h 30m");

    // Minutes only (< 1 hour): "25m"
    const weekly25m = getPeriodWindow(
      "weekly",
      "UTC",
      new Date("2026-12-13T23:35:00.000Z")
    );
    expect(weekly25m.remainingLabel).toBe("25m");
  });

  it("computes accountability streaks with >= 80% threshold and in-progress grace", () => {
    expect(computeAccountabilityStreak([])).toBe(0);

    // Threshold boundary: 80 counts, 79 breaks
    expect(
      computeAccountabilityStreak([
        { attainmentPct: 100 },
        { attainmentPct: 79 },
        { attainmentPct: 80 },
        { attainmentPct: 95 },
      ])
    ).toBe(2);

    // In-progress current period < 80% does not prematurely break completed streak
    expect(
      computeAccountabilityStreak([
        { attainmentPct: 50 },
        { attainmentPct: 82 },
        { attainmentPct: 90 },
        { attainmentPct: 100 },
        { attainmentPct: 35, isCurrent: true },
      ])
    ).toBe(3);

    // In-progress current period >= 80% extends the streak
    expect(
      computeAccountabilityStreak([
        { attainmentPct: 85 },
        { attainmentPct: 90 },
        { attainmentPct: 80, isCurrent: true },
      ])
    ).toBe(3);

    // Placeholders are ignored
    expect(
      computeAccountabilityStreak([
        { attainmentPct: 0, isPlaceholder: true },
        { attainmentPct: 88 },
        { attainmentPct: 92 },
        { attainmentPct: 0, isPlaceholder: true },
        { attainmentPct: 20, isCurrent: true },
      ])
    ).toBe(2);
  });

  it("formats timezone-aware due labels and due presets consistently", () => {
    const now = new Date("2026-12-10T18:00:00.000Z"); // Thu Dec 10, 12:00 CST
    expect(getLocalDateString(now, "America/Chicago")).toBe("2026-12-10");

    expect(
      formatDueLabelInTimezone("2026-12-10T23:00:00.000Z", "America/Chicago", now)
    ).toEqual({ dueLabel: "Today", dueToday: true, isOverdue: false });

    expect(
      formatDueLabelInTimezone("2026-12-09T23:00:00.000Z", "America/Chicago", now)
    ).toEqual({ dueLabel: "Yesterday", dueToday: true, isOverdue: true });

    expect(
      formatDueLabelInTimezone("2026-12-07T23:00:00.000Z", "America/Chicago", now)
    ).toEqual({ dueLabel: "3d overdue", dueToday: true, isOverdue: true });

    expect(
      formatDueLabelInTimezone("2026-12-11T23:00:00.000Z", "America/Chicago", now)
    ).toEqual({ dueLabel: "Tomorrow", dueToday: false, isOverdue: false });

    expect(formatDueLabelInTimezone(null, "America/Chicago", now)).toEqual({
      dueLabel: "No date",
      dueToday: false,
      isOverdue: false,
    });

    // Next Mon from Thu Dec 10 CST -> Mon Dec 14 17:00 CST = 23:00 UTC
    expect(resolveDuePresetToUtcIso("Next Mon", "America/Chicago", now)).toBe(
      "2026-12-14T23:00:00.000Z"
    );
  });
});

// ---------------------------------------------------------------------------
// 2. AI Model Mapping: OpenRouter & Model Choice
// ---------------------------------------------------------------------------
describe("lib/ai/openrouter & lib/ai/model-choice", () => {
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;

  afterEach(() => {
    if (originalOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
    }
  });

  it("enforces the exact hardcoded OpenRouter model slugs for all tiers and embeddings", () => {
    expect(OPENROUTER_MODELS).toEqual({
      fast: "z-ai/glm-5.3",
      balanced: "google/gemini-4-hydrogen",
      deep: "google/gemini-4-neon",
      embedding: "openai/text-embedding-3-small",
    });

    expect(resolveModelId("fast")).toBe("z-ai/glm-5.3");
    expect(resolveModelId("balanced")).toBe("google/gemini-4-hydrogen");
    expect(resolveModelId("deep")).toBe("google/gemini-4-neon");
    expect(resolveEmbeddingModelId()).toBe("openai/text-embedding-3-small");
  });

  it("defaults DEFAULT_MODEL_CHOICE to balanced and exposes valid model choice metadata", () => {
    expect(DEFAULT_MODEL_CHOICE).toBe("balanced");
    expect(MODEL_CHOICES.map((c) => c.id)).toEqual(["fast", "balanced", "deep"]);

    expect(isModelChoice("fast")).toBe(true);
    expect(isModelChoice("balanced")).toBe(true);
    expect(isModelChoice("deep")).toBe(true);
    expect(isModelChoice("ultra")).toBe(false);
    expect(isModelChoice(null)).toBe(false);
    expect(isModelChoice(undefined)).toBe(false);

    expect(getModelChoiceMeta("fast").modelName).toBe("GLM 5.3");
    expect(getModelChoiceMeta("balanced").modelName).toBe("Gemini 4 Hydrogen");
    expect(getModelChoiceMeta("deep").modelName).toBe("Gemini 4 Neon");
    expect(modelChoiceLabel("balanced")).toBe("Balanced");
    expect(modelChoiceSubtitle("deep")).toContain("Gemini 4 Neon");
  });

  it("formats pgvector literals and throws EnvNotConfiguredError when OPENROUTER_API_KEY is missing", () => {
    expect(toPgVectorLiteral([0.1, -0.25, 0.5])).toBe("[0.1,-0.25,0.5]");
    delete process.env.OPENROUTER_API_KEY;
    expect(() => getOpenRouterProvider()).toThrow(EnvNotConfiguredError);
  });
});

// ---------------------------------------------------------------------------
// 3. Dashboard Morning Brief: Deterministic Fallback & Internal Href Sanitization
// ---------------------------------------------------------------------------
describe("lib/dashboard/morning-brief", () => {
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;

  afterEach(() => {
    if (originalOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
    }
  });

  it("sanitizes brief segment hrefs, rejecting javascript:, external URLs, protocol-relative, and unlisted paths", () => {
    const raw = [
      { text: "Allowed jobs", strong: true, href: "/jobs" },
      { text: "Allowed query", href: "/inbox?view=outbound-queue" },
      { text: "Allowed subpath", href: "/pipeline/card-123" },
      { text: "XSS scheme", strong: true, href: "javascript:alert(1)" },
      { text: "XSS uppercase", href: "JAVASCRIPT:void(0)" },
      { text: "External https", href: "https://evil.com" },
      { text: "External http", href: "http://evil.com/jobs" },
      { text: "Protocol relative", href: "//evil.com" },
      { text: "Protocol relative path", href: "//evil.com/jobs" },
      { text: "Data URI", href: "data:text/html,<script>alert(1)</script>" },
      { text: "Prefix bypass", href: "/jobs-evil" },
      { text: "Unlisted internal", href: "/api/secret" },
      { text: "" }, // should be dropped
      null,
      123,
    ];

    const cleaned = sanitizeBriefSegments(raw);

    expect(cleaned).toEqual([
      { text: "Allowed jobs", strong: true, href: "/jobs" },
      { text: "Allowed query", href: "/inbox?view=outbound-queue" },
      { text: "Allowed subpath", href: "/pipeline/card-123" },
      { text: "XSS scheme", strong: true },
      { text: "XSS uppercase" },
      { text: "External https" },
      { text: "External http" },
      { text: "Protocol relative" },
      { text: "Protocol relative path" },
      { text: "Data URI" },
      { text: "Prefix bypass" },
      { text: "Unlisted internal" },
    ]);

    expect(sanitizeBriefSegments("not-an-array")).toEqual([]);
  });

  it("generates zero-state and populated deterministic morning briefs cleanly", async () => {
    delete process.env.OPENROUTER_API_KEY;

    // 1. Zero-state fallback
    const emptyMetrics = buildEmptyMorningBriefMetrics();
    const zeroResult = await generateMorningBriefNarrative(
      "00000000-0000-4000-8000-000000000001",
      emptyMetrics
    );
    expect(zeroResult.modelUsed).toBeNull();
    expect(zeroResult.segments.length).toBeGreaterThan(0);
    expect(zeroResult.summaryText).toContain("Dream Job Prompt");
    expect(zeroResult.segments.map((s) => s.text).join("")).toBe(
      zeroResult.summaryText
    );
    // Every href in the zero-state brief must survive sanitizeBriefSegments untouched
    expect(sanitizeBriefSegments(zeroResult.segments)).toEqual(zeroResult.segments);

    // 2. Populated metrics fallback when OpenRouter is unconfigured
    const activeMetrics = {
      ...emptyMetrics,
      activeCount: 6,
      interviewCount: 2,
      followUpsDue: 3,
      repliesWaitingCount: 2,
      repliedCompanies: ["Stripe", "Linear"],
      draftsReadyCount: 4,
      draftCompanies: ["Ramp", "Vercel"],
      overnightMatchesCount: 5,
      overnightAffinityCount: 2,
      weeklyOutboundDone: 9,
      weeklyOutboundTarget: 15,
      weeklyAppsDone: 4,
      weeklyAppsTarget: 8,
    };

    const deterministicDirect = buildDeterministicBriefSegments(activeMetrics);
    const activeResult = await generateMorningBriefNarrative(
      "00000000-0000-4000-8000-000000000001",
      activeMetrics
    );

    expect(activeResult.modelUsed).toBeNull();
    expect(activeResult.segments).toEqual(deterministicDirect.segments);
    expect(activeResult.summaryText).toBe(deterministicDirect.summaryText);
    expect(activeResult.summaryText).toContain("6 active opportunities");
    expect(activeResult.summaryText).toContain("2 interviews");
    expect(activeResult.summaryText).toContain("3 follow-ups due");
    expect(activeResult.summaryText).toContain("Stripe and Linear");
    expect(activeResult.summaryText).toContain("4 outbound drafts are ready to review");
    expect(activeResult.summaryText).toContain("5 new matches");
    expect(activeResult.summaryText).toContain("9/15 outbound");
    expect(activeResult.summaryText).toContain("4/8 applications");
    expect(sanitizeBriefSegments(activeResult.segments)).toEqual(
      activeResult.segments
    );
  });
});

// ---------------------------------------------------------------------------
// 4. Orion Autonomy Policy & Draft-Only Guardrail (Never Auto-Sends Gmail)
// ---------------------------------------------------------------------------
interface RecordedDbOp {
  table: string;
  op: "insert" | "update" | "delete" | "select";
  payload?: Record<string, unknown>;
}

function createMockSupabaseForDraftGuardrail() {
  const ops: RecordedDbOp[] = [];
  let idCounter = 1;
  const nextUuid = () =>
    `00000000-0000-4000-8000-${String(idCounter++).padStart(12, "0")}`;

  const existingThreadId = "11111111-1111-4111-8111-111111111111";
  const existingContactId = "22222222-2222-4222-8222-222222222222";
  const existingProposalRows = new Map<string, Record<string, unknown>>();

  const makeChain = (table: string) => {
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let payload: Record<string, unknown> | undefined;
    const filters: Record<string, unknown> = {};

    const resolveRow = (): { data: Record<string, unknown> | null; error: null } => {
      if (mode === "insert" && payload) {
        const id = nextUuid();
        const row = { id, created_at: new Date().toISOString(), ...payload };
        if (table === "ai_action_proposals") {
          existingProposalRows.set(id, row);
        }
        return { data: row, error: null };
      }

      if (mode === "update" && payload) {
        if (table === "ai_action_proposals" && typeof filters.id === "string") {
          const prev = existingProposalRows.get(filters.id) ?? { id: filters.id };
          const updated = { ...prev, ...payload };
          existingProposalRows.set(filters.id, updated);
          return { data: updated, error: null };
        }
        return { data: { id: filters.id ?? nextUuid(), ...payload }, error: null };
      }

      if (table === "email_threads" && filters.id === existingThreadId) {
        return {
          data: {
            id: existingThreadId,
            subject: "EA Role Intro",
            contact_id: existingContactId,
            opportunity_id: null,
            draft_body: null,
            suggested_draft: null,
            is_draft: false,
          },
          error: null,
        };
      }

      if (table === "contacts" && filters.id === existingContactId) {
        return {
          data: {
            id: existingContactId,
            outreach_status: "Not Contacted",
          },
          error: null,
        };
      }

      return { data: null, error: null };
    };

    const chain: Record<string, unknown> = {
      select: () => {
        if (mode === "select") {
          ops.push({ table, op: "select" });
        }
        return chain;
      },
      insert: (data: Record<string, unknown>) => {
        mode = "insert";
        payload = data;
        ops.push({ table, op: "insert", payload: data });
        return chain;
      },
      update: (data: Record<string, unknown>) => {
        mode = "update";
        payload = data;
        ops.push({ table, op: "update", payload: data });
        return chain;
      },
      delete: () => {
        mode = "delete";
        ops.push({ table, op: "delete" });
        return chain;
      },
      eq: (col: string, val: unknown) => {
        filters[col] = val;
        return chain;
      },
      ilike: (col: string, val: unknown) => {
        filters[col] = val;
        return chain;
      },
      limit: () => chain,
      single: () => Promise.resolve(resolveRow()),
      maybeSingle: () => Promise.resolve(resolveRow()),
      then: (
        onFulfilled?: (val: { data: Record<string, unknown> | null; error: null }) => unknown
      ) => Promise.resolve(resolveRow()).then(onFulfilled),
    };

    return chain;
  };

  const supabase = {
    from: (table: string) => makeChain(table),
  } as unknown as SupabaseClient;

  return { supabase, ops, existingThreadId, existingContactId };
}

describe("lib/ai/orion-tools autonomy & draft-only guardrails", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sanitizes Orion deep links and rejects external or script URLs", () => {
    expect(sanitizeInternalHref("/pipeline?card=123")).toBe("/pipeline?card=123");
    expect(sanitizeInternalHref("  /inbox?view=outbound-queue  ")).toBe(
      "/inbox?view=outbound-queue"
    );
    expect(sanitizeInternalHref("https://evil.com")).toBeNull();
    expect(sanitizeInternalHref("//evil.com")).toBeNull();
    expect(sanitizeInternalHref("javascript:alert(1)")).toBeNull();
    expect(sanitizeInternalHref("")).toBeNull();
    expect(sanitizeInternalHref(null)).toBeNull();
  });

  it("maps autonomy_settings per proposal domain and defaults to ask", () => {
    expect(resolveAutonomyMode("pipeline", null)).toBe("ask");
    expect(resolveAutonomyMode("inbox", undefined)).toBe("ask");
    expect(resolveAutonomyMode("network", {})).toBe("ask");

    const allAuto: AutonomySettings = {
      moveCards: "auto",
      draftReplies: "auto",
      tailorResumes: "auto",
      logMemory: "auto",
    };
    expect(resolveAutonomyMode("pipeline", allAuto)).toBe("auto");
    expect(resolveAutonomyMode("inbox", allAuto)).toBe("auto");
    expect(resolveAutonomyMode("resume", allAuto)).toBe("auto");
    expect(resolveAutonomyMode("memory", allAuto)).toBe("auto");
    expect(resolveAutonomyMode("network", allAuto)).toBe("auto");

    const draftOnlyAsk: AutonomySettings = {
      moveCards: "auto",
      draftReplies: "ask",
    };
    expect(resolveAutonomyMode("pipeline", draftOnlyAsk)).toBe("auto");
    expect(resolveAutonomyMode("inbox", draftOnlyAsk)).toBe("ask");
    expect(resolveAutonomyMode("network", draftOnlyAsk)).toBe("ask");
  });

  it("keeps inbox proposals strictly draft-only even under auto autonomy (never sends Gmail)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { supabase, ops, existingThreadId, existingContactId } =
      createMockSupabaseForDraftGuardrail();
    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    // Even if an action_type tries to request sending, inbox executor strictly saves drafts only
    const result = await executeProposalAction(supabase, userId, {
      kind: "inbox",
      action_type: "inbox.send_email",
      label: "Reply to hiring manager",
      action_payload: {
        threadId: existingThreadId,
        draftBody: "Hi Alex, thanks for reaching out — happy to chat Thursday afternoon.",
      },
    } as Pick<ProposalDbRow, "kind" | "action_type" | "action_payload" | "label">);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(String(result.executionResult.summary).toLowerCase()).toContain("not sent");

    // Verify email_threads only updated draft_body / suggested_draft (no sent status)
    const threadUpdate = ops.find(
      (o) => o.table === "email_threads" && o.op === "update"
    );
    expect(threadUpdate?.payload).toEqual({
      draft_body: "Hi Alex, thanks for reaching out — happy to chat Thursday afternoon.",
      suggested_draft:
        "Hi Alex, thanks for reaching out — happy to chat Thursday afternoon.",
    });

    // Verify outreach_messages inserted with status === "draft_ready" (never "sent")
    const outreachInsert = ops.find(
      (o) => o.table === "outreach_messages" && o.op === "insert"
    );
    expect(outreachInsert?.payload?.status).toBe("draft_ready");
    expect(outreachInsert?.payload?.target_contact_id).toBe(existingContactId);
    expect(outreachInsert?.payload?.sent_at).toBeUndefined();
  });

  it("keeps network proposals strictly draft_ready even when draftReplies autonomy is auto", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { supabase, ops, existingContactId } =
      createMockSupabaseForDraftGuardrail();
    const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const tools = createOrionTools({
      supabase,
      userId,
      conversationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      messageId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      autonomySettings: { draftReplies: "auto" },
    });

    const execute = tools.propose_action.execute;
    expect(execute).toBeTypeOf("function");

    const toolRes = await execute!(
      {
        kind: "network",
        actionType: "network.queue_outbound_draft",
        label: "Queue outreach to VP of Ops",
        detail: "Prepare warm intro note for review in the outbound queue.",
        actionPayload: {
          contactId: existingContactId,
          channel: "gmail",
          mode: "direct",
          subject: "Quick intro re: Executive Assistant role",
          body: "Hi Jordan, noticed you lead Ops at Acme — would love to connect.",
        },
      },
      {
        toolCallId: "tc-1",
        messages: [],
      } as unknown as Parameters<NonNullable<typeof execute>>[1]
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(toolRes).toMatchObject({
      ok: true,
      status: "auto_applied",
      autoExecuted: true,
    });
    expect(String((toolRes as { summary?: string }).summary).toLowerCase()).toContain(
      "not sent"
    );

    // Every outreach_messages insert must have status === "draft_ready" (never "sent")
    const outreachInserts = ops.filter(
      (o) => o.table === "outreach_messages" && o.op === "insert"
    );
    expect(outreachInserts.length).toBe(1);
    expect(outreachInserts[0].payload?.status).toBe("draft_ready");
    expect(outreachInserts[0].payload?.sent_at).toBeUndefined();

    // Contact status moves only to "Draft Ready", never "Sent"
    const contactUpdates = ops.filter(
      (o) => o.table === "contacts" && o.op === "update"
    );
    expect(contactUpdates.length).toBe(1);
    expect(contactUpdates[0].payload?.outreach_status).toBe("Draft Ready");
  });
});
