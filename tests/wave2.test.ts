import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  extractCompFromText,
  formatUsdK,
  formatUsdRange,
  HOURS_PER_YEAR,
  normalizeHourlyToAnnualUsd,
  normalizeMonthlyToAnnualUsd,
  normalizeSalaryValueToAnnualUsd,
  reconcileAnnualUsdComp,
} from "@/lib/jobs/comp";
import {
  canonicalizeJobUrl,
  computeJobDedupeHash,
  parseAtsBoardUrl,
  stripHtmlToText,
} from "@/lib/jobs/ats-feeds";
import {
  evaluateContactAffinity,
  normalizeOrgName,
  type DirectContactSnapshot,
  type TargetPersonProfile,
} from "@/lib/network/affinity";
import { tierRank } from "@/lib/network/data";
import {
  buildRawMimeMessage,
  decodeBase64Url,
  encodeBase64Url,
  extractBodyAndAttachments,
  isValidEmailAddress,
  parseAddressHeader,
  parseAddressList,
  sanitizeHeaderValue,
} from "@/lib/gmail/mime";
import {
  computeReminderPresetIso,
  computeSchedulePresetIso,
  computeSnoozePresetIso,
  computeStaggeredBusinessHourSlot,
  getLocalDateParts,
  isWithinBusinessHours,
  zonedWallTimeToUtc,
} from "@/lib/gmail/time";
import { detectBounceMessage } from "@/lib/gmail/classifier";
import { computeEditDistanceRatio as computeOutboundEditDistanceRatio } from "@/lib/outbound/style-diff";
import {
  computeEditDistanceRatio as computeLinkedInEditDistanceRatio,
  enforceMaxChars,
  LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT,
  LINKEDIN_CONNECTION_NOTE_HARD_LIMIT,
  sanitizeLinkedInUrl,
  shouldAnalyzeStyleDiff,
} from "@/lib/linkedin/types";
import {
  BOARD_POSITION_MIN_GAP,
  BOARD_POSITION_STEP,
  buildReindexedPositions,
  computeFractionalPosition,
} from "@/lib/pipeline/fractional";
import {
  createOpportunitySchema,
  moveOpportunitySchema,
  normalizeOpportunityComp,
  resolveFollowUpDueAt,
} from "@/lib/pipeline/schemas";
import {
  assembleBrowserPromptMarkdown,
  computeSalaryExpectation,
  getMissingApplicationProfileFields,
  normalizeApplicationProfile,
  updatePromptMarkdownQuestions,
} from "@/lib/applications/prompt-template";
import {
  applyTweaksToVariant,
  createTailoredVariant,
  evaluateResumeForRole,
  rankVariantsForRole,
} from "@/lib/resumes/scoring";
import type {
  CandidateContextItem,
  ResumeTweak,
  ResumeVariant,
  TargetRole,
} from "@/lib/resumes/types";
import {
  computeEditDistanceRatio as computeCoverLetterEditDistanceRatio,
  detectCliches,
  scrubClichesFromText,
} from "@/lib/cover-letters/engine";

// ---------------------------------------------------------------------------
// 1. Jobs: Compensation Normalization & ATS Feeds
// ---------------------------------------------------------------------------
describe("lib/jobs/comp", () => {
  it("normalizes hourly and monthly rates into full USD annual integers", () => {
    expect(HOURS_PER_YEAR).toBe(2080);
    expect(normalizeHourlyToAnnualUsd(45)).toBe(93_600);
    expect(normalizeHourlyToAnnualUsd(50)).toBe(104_000);
    expect(normalizeHourlyToAnnualUsd(48.5)).toBe(100_880);
    expect(normalizeHourlyToAnnualUsd(0)).toBe(0);
    expect(normalizeHourlyToAnnualUsd(-25)).toBe(0);
    expect(normalizeHourlyToAnnualUsd(Number.NaN)).toBe(0);

    expect(normalizeMonthlyToAnnualUsd(8_000)).toBe(96_000);
    expect(normalizeMonthlyToAnnualUsd(-100)).toBe(0);
  });

  it("normalizes raw numeric salary values using period hints and heuristics", () => {
    expect(normalizeSalaryValueToAnnualUsd(45, "hr")).toBe(93_600);
    expect(normalizeSalaryValueToAnnualUsd(55, "hourly")).toBe(114_400);
    expect(normalizeSalaryValueToAnnualUsd(9_000, "monthly")).toBe(108_000);
    expect(normalizeSalaryValueToAnnualUsd(2_000, "weekly")).toBe(104_000);
    expect(normalizeSalaryValueToAnnualUsd(110, "annual")).toBe(110_000);
    expect(normalizeSalaryValueToAnnualUsd(115_000, "year")).toBe(115_000);
    // Heuristic fallback without period hint
    expect(normalizeSalaryValueToAnnualUsd(45)).toBe(93_600);
    expect(normalizeSalaryValueToAnnualUsd(150)).toBe(150_000);
    expect(normalizeSalaryValueToAnnualUsd(125_000)).toBe(125_000);
    expect(normalizeSalaryValueToAnnualUsd(null)).toBeNull();
    expect(normalizeSalaryValueToAnnualUsd(0)).toBeNull();
  });

  it("extracts hourly, $k shorthand, full USD, and monthly ranges from raw text", () => {
    expect(extractCompFromText("Compensation: $45/hr W-2 with benefits")).toEqual({
      salaryMinUsd: 93_600,
      salaryMaxUsd: 93_600,
      compRawText: "$45/hr",
    });

    expect(extractCompFromText("Pay band: $45 - $55/hr")).toEqual({
      salaryMinUsd: 93_600,
      salaryMaxUsd: 114_400,
      compRawText: "$45 - $55/hr",
    });

    expect(extractCompFromText("Base salary: $95k - $120k + equity")).toEqual({
      salaryMinUsd: 95_000,
      salaryMaxUsd: 120_000,
      compRawText: "$95k - $120k",
    });

    expect(extractCompFromText("Target compensation $105k+")).toEqual({
      salaryMinUsd: 105_000,
      salaryMaxUsd: 105_000,
      compRawText: "$105k+",
    });

    expect(extractCompFromText("Salary range is $95,000 – $125,000 annually")).toEqual({
      salaryMinUsd: 95_000,
      salaryMaxUsd: 125_000,
      compRawText: "$95,000 – $125,000",
    });

    expect(extractCompFromText("Retainer $8,000 - $10,000/mo")).toEqual({
      salaryMinUsd: 96_000,
      salaryMaxUsd: 120_000,
      compRawText: "$8,000 - $10,000/mo",
    });

    expect(extractCompFromText("Competitive compensation")).toEqual({
      salaryMinUsd: null,
      salaryMaxUsd: null,
      compRawText: null,
    });
  });

  it("reconciles inverted bands and overrides wrong LLM scale when raw text is hourly", () => {
    const inverted = reconcileAnnualUsdComp({
      salaryMinUsd: 130_000,
      salaryMaxUsd: 100_000,
    });
    expect(inverted.salaryMinUsd).toBe(100_000);
    expect(inverted.salaryMaxUsd).toBe(130_000);

    const hourlyOverride = reconcileAnnualUsdComp({
      salaryMinUsd: 45_000,
      salaryMaxUsd: 55_000,
      compRawText: "$45 - $55/hr",
    });
    expect(hourlyOverride.salaryMinUsd).toBe(93_600);
    expect(hourlyOverride.salaryMaxUsd).toBe(114_400);

    expect(formatUsdK(93_600)).toBe("$94k");
    expect(formatUsdRange(95_000, 120_000)).toBe("$95k–$120k/yr");
    expect(formatUsdRange(105_000, 105_000, { includeSuffix: false })).toBe("$105k");
    expect(formatUsdRange(null, null)).toBe("Comp unlisted");
  });
});

describe("lib/jobs/ats-feeds", () => {
  it("parses Greenhouse, Ashby, and Lever board and job URLs accurately", () => {
    const ghBoard = parseAtsBoardUrl("https://boards.greenhouse.io/stripe/jobs/6543210");
    expect(ghBoard).toEqual({
      provider: "greenhouse",
      sourceLabel: "Greenhouse",
      boardSlug: "stripe",
      externalJobId: "6543210",
      companyNameGuess: "Stripe",
      companyDomainGuess: "stripe.com",
    });

    const ghQueryId = parseAtsBoardUrl(
      "https://job-boards.greenhouse.io/open-ai?gh_jid=98765"
    );
    expect(ghQueryId?.provider).toBe("greenhouse");
    expect(ghQueryId?.boardSlug).toBe("open-ai");
    expect(ghQueryId?.externalJobId).toBe("98765");
    expect(ghQueryId?.companyNameGuess).toBe("Open Ai");

    const ghApi = parseAtsBoardUrl(
      "https://boards-api.greenhouse.io/v1/boards/anthropic/jobs/42"
    );
    expect(ghApi?.provider).toBe("greenhouse");
    expect(ghApi?.boardSlug).toBe("anthropic");
    expect(ghApi?.externalJobId).toBe("42");

    const ashby = parseAtsBoardUrl("https://jobs.ashbyhq.com/linear/ab12-cd34-ef56");
    expect(ashby).toEqual({
      provider: "ashby",
      sourceLabel: "Ashby",
      boardSlug: "linear",
      externalJobId: "ab12-cd34-ef56",
      companyNameGuess: "Linear",
      companyDomainGuess: "linear.com",
    });

    const ashbyApi = parseAtsBoardUrl(
      "https://api.ashbyhq.com/posting-api/job-board/ramp"
    );
    expect(ashbyApi?.provider).toBe("ashby");
    expect(ashbyApi?.boardSlug).toBe("ramp");

    const lever = parseAtsBoardUrl("https://jobs.lever.co/figma/uuid-9999");
    expect(lever).toEqual({
      provider: "lever",
      sourceLabel: "Lever",
      boardSlug: "figma",
      externalJobId: "uuid-9999",
      companyNameGuess: "Figma",
      companyDomainGuess: "figma.com",
    });

    const leverEu = parseAtsBoardUrl("https://jobs.eu.lever.co/mistral-ai/job-7");
    expect(leverEu?.provider).toBe("lever");
    expect(leverEu?.boardSlug).toBe("mistral-ai");
    expect(leverEu?.externalJobId).toBe("job-7");

    expect(parseAtsBoardUrl("https://example.com/careers/ea")).toBeNull();
  });

  it("canonicalizes job URLs by stripping tracking params, mobile prefixes, hashes, and trailing slashes", () => {
    const a = canonicalizeJobUrl(
      "https://www.boards.greenhouse.io/stripe/jobs/123/?utm_source=linkedin&gh_src=abc&b=2&a=1#apply"
    );
    const b = canonicalizeJobUrl(
      "https://m.boards.greenhouse.io/stripe/jobs/123?a=1&b=2&fbclid=xyz&ref=home"
    );
    expect(a).toBe("https://boards.greenhouse.io/stripe/jobs/123?a=1&b=2");
    expect(b).toBe(a);
  });

  it("computes deterministic cross-source job dedupe hashes", () => {
    const h1 = computeJobDedupeHash(
      "boards.stripe.com",
      "Executive Assistant to CEO",
      "Remote - United States"
    );
    const h2 = computeJobDedupeHash(
      "www.stripe.com",
      "executive assistant to ceo!",
      "US Remote"
    );
    const h3 = computeJobDedupeHash(
      "stripe.com",
      "Executive Assistant to CEO",
      "Dallas, TX"
    );

    expect(h1).toMatch(/^[a-f0-9]{64}$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it("strips HTML safely into readable plain text", () => {
    const text = stripHtmlToText(
      "<style>.x{color:red}</style><script>alert(1)</script><p>Base: $110k &amp; benefits</p><li>100% Remote</li>"
    );
    expect(text).toContain("Base: $110k & benefits");
    expect(text).toContain("100% Remote");
    expect(text).not.toContain("alert(1)");
    expect(text).not.toContain("color:red");
  });
});

// ---------------------------------------------------------------------------
// 2. Network Affinity: 4-Tier Classification
// ---------------------------------------------------------------------------
describe("lib/network/affinity", () => {
  const candidateAffiliations = {
    schools: [
      {
        name: "Southern Methodist University",
        aliases: ["SMU", "Cox School of Business"],
        degree: "BBA",
        years: "2014–2018",
      },
    ],
    pastEmployers: [
      {
        name: "Bain & Company",
        aliases: ["Bain"],
        role: "Executive Assistant",
        years: "2019–2022",
      },
    ],
    cities: ["Dallas, TX"],
    communities: ["Chief of Staff Network"],
  };

  const directContacts: DirectContactSnapshot[] = [
    {
      id: "dc-1",
      name: "Claire Bennett",
      title: "VP People",
      company: "Ramp",
      companyDomain: "ramp.com",
      email: "claire@ramp.com",
      linkedinUrl: "https://www.linkedin.com/in/claire-bennett",
      strength: 92,
    },
    {
      id: "dc-2",
      name: "Jordan Patel",
      title: "Chief of Staff",
      company: "Stripe, Inc.",
      companyDomain: "stripe.com",
      email: "jordan@stripe.com",
      linkedinUrl: "https://www.linkedin.com/in/jordan-patel",
      strength: 88,
    },
  ];

  it("enforces strict 4-tier hierarchy: direct_1st > inferred_2nd_bridge > shared_affinity > cold", () => {
    expect(tierRank("direct_1st")).toBeGreaterThan(tierRank("inferred_2nd_bridge"));
    expect(tierRank("inferred_2nd_bridge")).toBeGreaterThan(tierRank("shared_affinity"));
    expect(tierRank("shared_affinity")).toBeGreaterThan(tierRank("cold"));

    // Tier 1: Direct 1st-degree match (also has SMU alumni affinity)
    const tier1Target: TargetPersonProfile = {
      name: "Claire Bennett",
      title: "VP People",
      company: "Ramp",
      companyDomain: "ramp.com",
      email: "CLAIRE@RAMP.COM",
      schools: ["Southern Methodist University (SMU)"],
    };
    const res1 = evaluateContactAffinity(tier1Target, directContacts, candidateAffiliations);
    expect(res1.connectionTier).toBe("direct_1st");
    expect(res1.matchedDirectContactId).toBe("dc-1");
    expect(res1.affinityScore).toBeGreaterThanOrEqual(92);
    expect(res1.affinityReasons.some((r) => r.kind === "school")).toBe(true);
    expect(res1.affinityReasons.some((r) => r.kind === "direct_colleague")).toBe(true);

    // Tier 2: Inferred 2nd-degree bridge (target works at Stripe where Jordan Patel is 1st-deg)
    const tier2Target: TargetPersonProfile = {
      name: "Maya Lin",
      title: "CEO",
      company: "Stripe",
      companyDomain: "stripe.com",
      schools: ["SMU"],
    };
    const res2 = evaluateContactAffinity(tier2Target, directContacts, candidateAffiliations);
    expect(res2.connectionTier).toBe("inferred_2nd_bridge");
    expect(res2.matchedBridges).toHaveLength(1);
    expect(res2.matchedBridges[0].bridgeContactId).toBe("dc-2");
    expect(res2.affinityScore).toBeGreaterThanOrEqual(65);
    expect(res2.affinityScore).toBeLessThanOrEqual(90);

    // Tier 2b: Inferred 2nd-degree bridge via shared past employer with a 1st-degree contact
    const tier2PastTarget: TargetPersonProfile = {
      name: "Noah Carter",
      title: "Founder",
      company: "NewCo AI",
      companyDomain: "newco.ai",
      pastEmployers: ["Ramp"],
    };
    const res2Past = evaluateContactAffinity(
      tier2PastTarget,
      directContacts,
      candidateAffiliations
    );
    expect(res2Past.connectionTier).toBe("inferred_2nd_bridge");
    expect(res2Past.matchedBridges[0].bridgeContactId).toBe("dc-1");

    // Tier 3: Shared affinity matching SMU school & Bain past employer (no 1st/2nd bridge)
    const tier3Target: TargetPersonProfile = {
      name: "Hannah Brooks",
      title: "Chief of Staff",
      company: "Linear",
      companyDomain: "linear.app",
      schools: ["SMU Cox School of Business"],
      pastEmployers: ["Bain & Company"],
      location: "Dallas, TX",
    };
    const res3 = evaluateContactAffinity(tier3Target, directContacts, candidateAffiliations);
    expect(res3.connectionTier).toBe("shared_affinity");
    expect(res3.affinityScore).toBeGreaterThanOrEqual(45);
    expect(res3.affinityScore).toBeLessThanOrEqual(85);
    expect(res3.affinityReasons.some((r) => r.kind === "school" && r.label.includes("SMU"))).toBe(
      true
    );
    expect(
      res3.affinityReasons.some((r) => r.kind === "past_employer" && r.label.includes("Bain"))
    ).toBe(true);

    // Tier 4: Cold (no match)
    const tier4Target: TargetPersonProfile = {
      name: "Alex Rivera",
      title: "Founder",
      company: "Acme Robotics",
      companyDomain: "acmerobotics.io",
      schools: ["Stanford University"],
      bioText: "Focused on smudge-free sensors and asmussen optics.",
    };
    const res4 = evaluateContactAffinity(tier4Target, directContacts, candidateAffiliations);
    expect(res4.connectionTier).toBe("cold");
    expect(res4.affinityReasons).toEqual([]);
    expect(res4.affinityScore).toBe(5);

    // Score ordering reflects tier precedence
    expect(res1.affinityScore).toBeGreaterThan(res2.affinityScore);
    expect(res3.affinityScore).toBeGreaterThan(res4.affinityScore);
  });

  it("normalizes corporate suffixes cleanly", () => {
    expect(normalizeOrgName("Stripe, Inc.")).toBe("stripe");
    expect(normalizeOrgName("Acme Technologies LLC")).toBe("acme");
  });
});

// ---------------------------------------------------------------------------
// 3. Gmail MIME, Time/Jitter, & Bounce Detection
// ---------------------------------------------------------------------------
describe("lib/gmail/mime", () => {
  it("builds RFC 2822 reply messages with proper In-Reply-To and deduplicated References", () => {
    const built = buildRawMimeMessage({
      from: '"Taylor Morgan" <taylor@example.com>',
      to: ["hiring@stripe.com"],
      cc: ["chief@stripe.com"],
      subject: "Re: Executive Assistant role",
      bodyText: "Hi team,\nLooking forward to speaking Thursday.",
      inReplyTo: "<msg-2@stripe.com>",
      references: "<msg-1@stripe.com>",
    });

    expect(built.headers["In-Reply-To"]).toBe("<msg-2@stripe.com>");
    expect(built.headers.References).toBe("<msg-1@stripe.com> <msg-2@stripe.com>");
    expect(built.headers["Content-Type"]).toBe('text/plain; charset="UTF-8"');

    const rawDecoded = decodeBase64Url(built.rawBase64Url).toString("utf8");
    expect(rawDecoded).toContain("In-Reply-To: <msg-2@stripe.com>\r\n");
    expect(rawDecoded).toContain(
      "References: <msg-1@stripe.com> <msg-2@stripe.com>\r\n"
    );

    // Does not duplicate In-Reply-To if already in References
    const deduped = buildRawMimeMessage({
      to: ["hiring@stripe.com"],
      subject: "Re: Follow-up",
      bodyText: "Following up.",
      inReplyTo: "<msg-2@stripe.com>",
      references: "<msg-1@stripe.com> <msg-2@stripe.com>",
    });
    expect(deduped.headers.References).toBe("<msg-1@stripe.com> <msg-2@stripe.com>");
  });

  it("sanitizes CRLF and NUL bytes to block email header injection attacks", () => {
    expect(sanitizeHeaderValue("Hello\r\nBcc: evil@attacker.com\0")).toBe(
      "Hello Bcc: evil@attacker.com"
    );

    const built = buildRawMimeMessage({
      from: "sender@example.com\r\nX-Injected: pwned",
      to: ["recruiter@company.com"],
      subject: "Interview\r\nBcc: attacker@evil.com\nX-Evil: 1",
      bodyText: "Hello!",
      inReplyTo: "<id@company.com>\r\nBcc: leak@evil.com",
      attachments: [
        {
          filename: 'resume.pdf"\r\nBcc: evil@evil.com',
          mimeType: "application/pdf\r\nX-Bad: true",
          content: Buffer.from("%PDF-1.4"),
        },
      ],
    });

    const raw = decodeBase64Url(built.rawBase64Url).toString("utf8");
    const headerSection = raw.split("\r\n\r\n")[0];
    const headerLines = headerSection.split("\r\n");

    // No line in headers may start with Bcc: or X-Injected: or X-Evil:
    expect(headerLines.some((l) => /^Bcc:/i.test(l))).toBe(false);
    expect(headerLines.some((l) => /^X-Injected:/i.test(l))).toBe(false);
    expect(headerLines.some((l) => /^X-Evil:/i.test(l))).toBe(false);
    expect(raw).not.toContain("\r\nX-Bad:");
    expect(built.headers["Content-Type"]).toMatch(/^multipart\/mixed; boundary="bc_/);
  });

  it("rejects empty/invalid recipient lists and parses address headers & multipart payloads", () => {
    expect(() =>
      buildRawMimeMessage({
        to: ["not-an-email", "evil@x.com\r\nBcc:y@z.com"],
        subject: "Test",
        bodyText: "Hi",
      })
    ).toThrow(/valid recipient/i);

    expect(isValidEmailAddress("jane.doe@stripe.com")).toBe(true);
    expect(isValidEmailAddress("bad email@stripe.com")).toBe(false);
    expect(parseAddressHeader('"Lauren Cho" <LCHO@Stripe.com>')).toEqual({
      name: "Lauren Cho",
      email: "lcho@stripe.com",
    });
    expect(
      parseAddressList('"Doe, Jane" <jane@a.com>, bob@b.com, JANE@A.COM')
    ).toEqual(["jane@a.com", "bob@b.com"]);

    const extracted = extractBodyAndAttachments({
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "text/plain",
          body: { data: encodeBase64Url("Hello from recruiter") },
        },
        {
          mimeType: "application/pdf",
          filename: "JD.pdf",
          body: { attachmentId: "att-1", size: 4096 },
        },
      ],
    });
    expect(extracted.bodyText).toBe("Hello from recruiter");
    expect(extracted.attachments).toHaveLength(1);
    expect(extracted.attachments[0].kind).toBe("pdf");
  });
});

describe("lib/gmail/time", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("checks business hours accurately in a target timezone (Mon-Fri 08:30-16:30)", () => {
    // Wednesday 2026-06-10 10:00 America/Chicago (CDT = UTC-5 -> 15:00Z)
    const wedMorning = zonedWallTimeToUtc(
      { year: 2026, month: 6, day: 10, hour: 10, minute: 0 },
      "America/Chicago"
    );
    expect(isWithinBusinessHours(wedMorning, "America/Chicago")).toBe(true);

    // Wednesday 07:45 local -> outside business hours
    const wedTooEarly = zonedWallTimeToUtc(
      { year: 2026, month: 6, day: 10, hour: 7, minute: 45 },
      "America/Chicago"
    );
    expect(isWithinBusinessHours(wedTooEarly, "America/Chicago")).toBe(false);

    // Saturday 11:00 local -> outside business hours
    const satNoon = zonedWallTimeToUtc(
      { year: 2026, month: 6, day: 13, hour: 11, minute: 0 },
      "America/Chicago"
    );
    expect(isWithinBusinessHours(satNoon, "America/Chicago")).toBe(false);
  });

  it("schedules staggered business-hour slots with jitter and avoids conflicts", () => {
    // Fix Math.random so jitter is deterministic (mid-range)
    vi.spyOn(Math, "random").mockReturnValue(0.5);

    // Base on Friday 18:00 local -> must snap to Monday morning >= 08:30 local
    const friEvening = zonedWallTimeToUtc(
      { year: 2026, month: 6, day: 12, hour: 18, minute: 0 },
      "America/Chicago"
    );
    const slot1 = computeStaggeredBusinessHourSlot({
      timezone: "America/Chicago",
      baseDate: friEvening,
      delayDays: 0,
      minJitterMinutes: 5,
      maxJitterMinutes: 15,
    });
    expect(isWithinBusinessHours(slot1, "America/Chicago")).toBe(true);
    const parts1 = getLocalDateParts(slot1, "America/Chicago");
    expect(parts1.weekday).toBe(1); // Monday
    expect(parts1.hour).toBe(8);
    expect(parts1.minute).toBeGreaterThanOrEqual(35);
    expect(parts1.minute).toBeLessThanOrEqual(45);

    // Scheduling another message against existing slot1 must be staggered by >= minJitterMinutes
    const slot2 = computeStaggeredBusinessHourSlot({
      timezone: "America/Chicago",
      baseDate: friEvening,
      delayDays: 0,
      existingSlots: [slot1],
      minJitterMinutes: 5,
      maxJitterMinutes: 15,
    });
    expect(isWithinBusinessHours(slot2, "America/Chicago")).toBe(true);
    expect(Math.abs(slot2.getTime() - slot1.getTime())).toBeGreaterThanOrEqual(
      5 * 60 * 1000
    );

    // Future delayDays (e.g. 3 days from Friday -> Monday) stays in business hours
    const slot3 = computeStaggeredBusinessHourSlot({
      timezone: "America/Chicago",
      baseDate: friEvening,
      delayDays: 3,
    });
    expect(isWithinBusinessHours(slot3, "America/Chicago")).toBe(true);
  });

  it("computes timezone-aware snooze, schedule, and reminder presets", () => {
    const wedMorning = zonedWallTimeToUtc(
      { year: 2026, month: 6, day: 10, hour: 10, minute: 0 },
      "America/Chicago"
    );
    const laterToday = computeSnoozePresetIso(
      "later-today",
      "America/Chicago",
      wedMorning
    );
    const laterParts = getLocalDateParts(new Date(laterToday), "America/Chicago");
    expect(laterParts.day).toBe(10);
    expect(laterParts.hour).toBe(16);

    const tomorrow8am = computeSchedulePresetIso(
      "tomorrow-8am",
      "America/Chicago",
      wedMorning
    );
    const tParts = getLocalDateParts(new Date(tomorrow8am), "America/Chicago");
    expect(tParts.day).toBe(11);
    expect(tParts.hour).toBe(8);

    const nextMon = computeReminderPresetIso(
      "next-monday",
      "America/Chicago",
      wedMorning
    );
    const monParts = getLocalDateParts(new Date(nextMon), "America/Chicago");
    expect(monParts.weekday).toBe(1);
    expect(monParts.day).toBe(15);
    expect(monParts.hour).toBe(9);
  });
});

describe("lib/gmail/classifier", () => {
  it("detects mailer-daemon and RFC 3464 DSN bounces and extracts the failed recipient", () => {
    const bounce = detectBounceMessage({
      fromEmail: "mailer-daemon@googlemail.com",
      subject: "Delivery Status Notification (Failure)",
      bodyText:
        "Address not found. Your message wasn't delivered to ghost@stripe.com because the address couldn't be found. 550 5.1.1 User unknown.",
      headers: {
        "content-type": "multipart/report; report-type=delivery-status",
        "x-failed-recipients": "ghost@stripe.com",
      },
    });
    expect(bounce).toEqual({
      isBounce: true,
      reason: "mailer_daemon_dsn_5.1.1",
      bouncedAddress: "ghost@stripe.com",
    });

    const autoRepliedBounce = detectBounceMessage({
      fromEmail: "notifications@mailrelay.example.com",
      subject: "Undeliverable: Executive Assistant Intro",
      bodyText: "Recipient <bad.user@acme.com> mailbox unavailable (5.2.2)",
      headers: {
        "auto-submitted": "auto-replied",
      },
    });
    expect(autoRepliedBounce.isBounce).toBe(true);
    expect(autoRepliedBounce.reason).toBe("mailer_daemon_dsn_5.2.2");
    expect(autoRepliedBounce.bouncedAddress).toBe("bad.user@acme.com");

    const normalEmail = detectBounceMessage({
      fromEmail: "lauren@stripe.com",
      subject: "Re: Executive Assistant interview availability",
      bodyText: "Hi! Would Tuesday at 2pm CT work for a 30-minute chat?",
      headers: { "content-type": "text/plain" },
    });
    expect(normalEmail).toEqual({
      isBounce: false,
      reason: null,
      bouncedAddress: null,
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Edit-to-Learn Style Diff & LinkedIn Guardrails
// ---------------------------------------------------------------------------
describe("lib/outbound/style-diff & lib/linkedin/types", () => {
  it("computes normalized edit distance ratio accurately in outbound style-diff", () => {
    expect(computeOutboundEditDistanceRatio("Hello world", "Hello, world!")).toBe(0);
    expect(computeOutboundEditDistanceRatio("", "")).toBe(0);
    expect(computeOutboundEditDistanceRatio("Hello world", "")).toBe(1);
    expect(computeOutboundEditDistanceRatio("", "Hello world")).toBe(1);

    const minorEdit = computeOutboundEditDistanceRatio(
      "Hi Sarah I saw the Executive Assistant opening at Stripe and would love to connect.",
      "Hi Sarah I saw the Executive Assistant role at Stripe and would love to connect."
    );
    expect(minorEdit).toBeGreaterThan(0);
    expect(minorEdit).toBeLessThan(0.1);

    const majorEdit = computeOutboundEditDistanceRatio(
      "I am thrilled to apply for this fast-paced synergy opportunity at your esteemed company.",
      "Saw the CEO EA role—I supported two Series B founders remotely and would love to compare notes."
    );
    expect(majorEdit).toBeGreaterThan(0.5);
  });

  it("gates LinkedIn style-diff analysis on edit ratio >= 0.10 and minimum length", () => {
    const original =
      "Hi Lauren, I noticed we both went to SMU and I am exploring remote Executive Assistant roles.";
    const tinyTypo =
      "Hi Lauren, I noticed we both went to SMU and I'm exploring remote Executive Assistant roles.";
    const meaningfulRewrite =
      "Hi Lauren — fellow SMU alum here. Saw Ramp is hiring an EA to the CEO; would love to connect.";

    expect(computeLinkedInEditDistanceRatio(original, original)).toBe(0);
    expect(shouldAnalyzeStyleDiff(original, original)).toBe(false);
    expect(shouldAnalyzeStyleDiff(original, tinyTypo)).toBe(false);
    expect(shouldAnalyzeStyleDiff(original, "Too short")).toBe(false);
    expect(shouldAnalyzeStyleDiff("", meaningfulRewrite)).toBe(false);
    expect(shouldAnalyzeStyleDiff(original, meaningfulRewrite)).toBe(true);
  });

  it("enforces LinkedIn connection note character ceiling <= 290/300 cleanly", () => {
    expect(LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT).toBe(290);
    expect(LINKEDIN_CONNECTION_NOTE_HARD_LIMIT).toBe(300);

    const shortNote = "Hi Claire — fellow SMU alum here. Would love to connect!";
    expect(enforceMaxChars(shortNote)).toBe(shortNote);

    const longSentenceNote =
      "Hi Claire, I saw we both graduated from SMU Cox and previously worked in Dallas. I have spent the past seven years supporting Series B and Series C CEOs remotely across board preparation, travel logistics, and cross-functional OKR tracking. I noticed your team is hiring a Senior Executive Assistant and would truly appreciate connecting to share a brief note about my background.";
    expect(longSentenceNote.length).toBeGreaterThan(300);

    const trimmed290 = enforceMaxChars(longSentenceNote, 290);
    expect(trimmed290.length).toBeLessThanOrEqual(290);

    const trimmed300 = enforceMaxChars(longSentenceNote, 300);
    expect(trimmed300.length).toBeLessThanOrEqual(300);

    // Very long wordless token still strictly obeys ceiling
    const noSpaces = "a".repeat(500);
    expect(enforceMaxChars(noSpaces, 290).length).toBeLessThanOrEqual(290);
  });

  it("sanitizes LinkedIn URLs and blocks javascript:, data:, credentials, and non-LinkedIn hosts", () => {
    expect(sanitizeLinkedInUrl("https://www.linkedin.com/in/claire-bennett")).toBe(
      "https://www.linkedin.com/in/claire-bennett"
    );
    expect(sanitizeLinkedInUrl("http://linkedin.com/in/claire-bennett")).toBe(
      "https://linkedin.com/in/claire-bennett"
    );
    expect(sanitizeLinkedInUrl("www.linkedin.com/in/claire-bennett")).toBe(
      "https://www.linkedin.com/in/claire-bennett"
    );
    expect(sanitizeLinkedInUrl(null, "@claire-bennett")).toBe(
      "https://www.linkedin.com/in/claire-bennett"
    );

    const blocked = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(document.cookie)",
      "data:text/html,<script>alert(1)</script>",
      "https://evil.com/in/claire-bennett",
      "https://linkedin.com.evil.com/in/claire-bennett",
      "https://user:pass@www.linkedin.com/in/claire-bennett",
      "http://127.0.0.1/in/claire",
    ];
    for (const bad of blocked) {
      expect(sanitizeLinkedInUrl(bad), `Expected blocked: ${bad}`).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// 5. Pipeline Fractional Ordering & Schemas
// ---------------------------------------------------------------------------
describe("lib/pipeline/fractional & lib/pipeline/schemas", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("computes O(1) fractional midpoints and triggers re-indexing when gap < 1e-4", () => {
    expect(BOARD_POSITION_STEP).toBe(1024);
    expect(BOARD_POSITION_MIN_GAP).toBe(1e-4);

    // Empty column
    expect(computeFractionalPosition(null, null)).toEqual({
      position: 1024,
      needsReindex: false,
    });
    // Insert at top
    expect(computeFractionalPosition(null, 1024)).toEqual({
      position: 0,
      needsReindex: false,
    });
    // Append at bottom
    expect(computeFractionalPosition(2048, null)).toEqual({
      position: 3072,
      needsReindex: false,
    });
    // Midpoint insertion
    expect(computeFractionalPosition(1024, 2048)).toEqual({
      position: 1536,
      needsReindex: false,
    });
    // Gap >= 1e-4 stays clean
    const okGap = computeFractionalPosition(100, 100.0005);
    expect(okGap.needsReindex).toBe(false);
    expect(okGap.position).toBeCloseTo(100.00025, 6);

    // Gap < 1e-4 triggers automatic re-index
    const tightGap = computeFractionalPosition(100, 100.00005);
    expect(tightGap.needsReindex).toBe(true);
    expect(tightGap.position).toBeCloseTo(100.000025, 7);

    // Equal positions (gap === 0) triggers re-index
    expect(computeFractionalPosition(512, 512).needsReindex).toBe(true);

    // Re-index helper produces evenly stepped 1024 gaps
    expect(buildReindexedPositions(["a", "b", "c"])).toEqual([
      { id: "a", boardPosition: 1024 },
      { id: "b", boardPosition: 2048 },
      { id: "c", boardPosition: 3072 },
    ]);
  });

  it("normalizes hourly & annual opportunity compensation and validates pipeline schemas", () => {
    expect(
      normalizeOpportunityComp({ hourlyMinUsd: 45, hourlyMaxUsd: 55 })
    ).toEqual({
      salaryMinUsd: 93_600,
      salaryMaxUsd: 114_400,
      targetCompUsd: 104_000,
    });

    // Inverted max clamped to min
    expect(
      normalizeOpportunityComp({ salaryMinUsd: 120_000, salaryMaxUsd: 95_000 })
    ).toEqual({
      salaryMinUsd: 120_000,
      salaryMaxUsd: 120_000,
      targetCompUsd: 120_000,
    });

    // Rejects javascript: jobUrl
    expect(
      createOpportunitySchema.safeParse({
        company: "Stripe",
        role: "Executive Assistant",
        jobUrl: "javascript:alert(1)",
      }).success
    ).toBe(false);

    expect(
      createOpportunitySchema.safeParse({
        company: "Stripe",
        role: "Executive Assistant",
        jobUrl: "https://boards.greenhouse.io/stripe/jobs/123",
        hourlyMinUsd: 45,
      }).success
    ).toBe(true);

    expect(
      moveOpportunitySchema.safeParse({
        targetStage: "Interviewing",
        prevPosition: 1024,
        nextPosition: 2048,
      }).success
    ).toBe(true);
  });

  it("resolves timezone-aware follow-up presets and states accurately", () => {
    vi.useFakeTimers();
    // Wednesday 2026-06-10 10:00 America/Chicago (15:00Z)
    vi.setSystemTime(new Date("2026-06-10T15:00:00.000Z"));

    const tomorrow = resolveFollowUpDueAt({ preset: "Tomorrow" }, "America/Chicago");
    const tomParts = getLocalDateParts(new Date(tomorrow.dueAtIso), "America/Chicago");
    expect(tomParts.year).toBe(2026);
    expect(tomParts.month).toBe(6);
    expect(tomParts.day).toBe(11);
    expect(tomParts.hour).toBe(9);
    expect(tomorrow.state).toBe("due-soon");

    const in2d = resolveFollowUpDueAt({ preset: "In 2d" }, "America/Chicago");
    const in2dParts = getLocalDateParts(new Date(in2d.dueAtIso), "America/Chicago");
    expect(in2dParts.day).toBe(12);
    expect(in2dParts.hour).toBe(9);
    expect(in2d.state).toBe("due-soon"); // 47h away <= 48h

    const nextMon = resolveFollowUpDueAt({ preset: "Next Mon" }, "America/Chicago");
    const monParts = getLocalDateParts(new Date(nextMon.dueAtIso), "America/Chicago");
    expect(monParts.weekday).toBe(1);
    expect(monParts.day).toBe(15);
    expect(monParts.hour).toBe(9);
    expect(nextMon.state).toBe("scheduled");

    const overdue = resolveFollowUpDueAt(
      { dueAt: "2026-06-09T14:00:00.000Z" },
      "America/Chicago"
    );
    expect(overdue.state).toBe("overdue");
  });
});

// ---------------------------------------------------------------------------
// 6. AI Browser Prompt Guardrails
// ---------------------------------------------------------------------------
describe("lib/applications/prompt-template", () => {
  const baseProfile = normalizeApplicationProfile({
    phone: "214-555-0142",
    city: "Dallas",
    state: "TX",
    zip: "75201",
    linkedinUrl: "https://www.linkedin.com/in/taylor-morgan",
    workAuthorizedUs: true,
    requiresSponsorship: false,
    noticePeriod: "2 weeks",
  });

  const VERIFIED_FACTS_RULE =
    "Fill out every field using ONLY the verified facts provided above. Do not invent dates, employers, titles, or metrics.";
  const STOP_BEFORE_SUBMIT_RULE =
    "**CRITICAL: STOP before clicking the final Submit button so I can review the completed application form.**";

  it("deterministically includes verified-facts-only, resume filename, and STOP-before-Submit guardrails", () => {
    const md = assembleBrowserPromptMarkdown({
      sourceUrl: "https://boards.greenhouse.io/stripe/jobs/12345",
      company: "Stripe",
      role: "Senior Executive Assistant to CEO",
      candidateName: "Taylor Morgan",
      email: "taylor@example.com",
      location: "Dallas, TX",
      timezone: "America/Chicago",
      applicationProfile: baseProfile,
      salaryExpectation: computeSalaryExpectation({
        jobMinUsd: 105_000,
        jobMaxUsd: 125_000,
        compFloorUsd: 100_000,
        compTargetUsd: 120_000,
      }),
      resumeFilename: "Taylor_Morgan_Stripe_EA.pdf",
      resumeHighlights: ["Supported Series C CEO across 4 quarterly board cycles."],
      coverLetterText: null,
      preansweredQuestions: [
        {
          id: "q1",
          question: "Why Stripe?",
          answer: "Excited to support executive operations at scale.",
          groundingSource: "Resume",
        },
      ],
    });

    expect(md).toContain(VERIFIED_FACTS_RULE);
    expect(md).toContain("`Taylor_Morgan_Stripe_EA.pdf`");
    expect(md).toContain(STOP_BEFORE_SUBMIT_RULE);
    expect(md).toContain("Upload resume file `Taylor_Morgan_Stripe_EA.pdf` when prompted.");
    expect(md).toContain("### 1. Why Stripe?");
  });

  it("preserves all mandatory guardrails when screening questions are empty or edited inline", () => {
    const emptyQaMd = assembleBrowserPromptMarkdown({
      sourceUrl: "https://jobs.ashbyhq.com/linear/abc",
      company: "Linear",
      role: "Executive Assistant",
      candidateName: "Taylor Morgan",
      email: "taylor@example.com",
      location: "Dallas, TX",
      timezone: "America/Chicago",
      applicationProfile: baseProfile,
      salaryExpectation: "$100,000 – $120,000 base",
      resumeFilename: "   ",
      resumeHighlights: [],
      preansweredQuestions: [],
    });

    expect(emptyQaMd).toContain(VERIFIED_FACTS_RULE);
    expect(emptyQaMd).toContain("`Resume.pdf`");
    expect(emptyQaMd).toContain(STOP_BEFORE_SUBMIT_RULE);

    // Inline Q&A update -> updated questions + intact verified facts + intact guardrails
    const edited = updatePromptMarkdownQuestions(
      emptyQaMd,
      [
        {
          id: "q-edit",
          question: "Are you comfortable working US Central/Pacific hours?",
          answer: "Yes — based in Dallas, TX (Central Time) with flexible executive hours.",
          groundingSource: "Profile",
        },
      ],
      "Taylor_Linear_Resume.pdf"
    );
    expect(edited).toContain("Are you comfortable working US Central/Pacific hours?");
    expect(edited).toContain("Taylor Morgan");
    expect(edited).toContain(VERIFIED_FACTS_RULE);
    expect(edited).toContain("Upload resume file `Taylor_Linear_Resume.pdf` when prompted.");
    expect(edited).toContain(STOP_BEFORE_SUBMIT_RULE);

    // Clearing all Q&A still preserves guardrails verbatim
    const cleared = updatePromptMarkdownQuestions(edited, [], "Taylor_Linear_Resume.pdf");
    expect(cleared).toContain("No additional screening questions generated.");
    expect(cleared).toContain(VERIFIED_FACTS_RULE);
    expect(cleared).toContain(STOP_BEFORE_SUBMIT_RULE);

    // Even if existing markdown was truncated/missing guardrail section, guardrails are re-appended
    const recovered = updatePromptMarkdownQuestions(
      "# Custom Prompt\nSome facts",
      [],
      "Final_Resume.pdf"
    );
    expect(recovered).toContain(VERIFIED_FACTS_RULE);
    expect(recovered).toContain("Upload resume file `Final_Resume.pdf` when prompted.");
    expect(recovered).toContain(STOP_BEFORE_SUBMIT_RULE);
  });

  it("reports missing required application profile fields accurately", () => {
    const empty = normalizeApplicationProfile({});
    expect(getMissingApplicationProfileFields(empty, "", "")).toEqual([
      "fullName",
      "replyToEmail",
      "phone",
      "location",
      "linkedinUrl",
    ]);
    expect(
      getMissingApplicationProfileFields(baseProfile, "Taylor Morgan", "t@example.com")
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 7. Resumes Tailoring Lineage & Cover Letter Cliche Scrubbing
// ---------------------------------------------------------------------------
describe("lib/resumes/scoring", () => {
  const baseVariant: ResumeVariant = {
    id: "var-base",
    name: "C-Suite Executive Assistant",
    version: "v1.0",
    archetype: "C-Suite EA",
    updatedAt: "Today",
    candidateName: "Taylor Morgan",
    headline: "Senior Executive Assistant to CEO & Founders",
    contactLine: "Dallas, TX · taylor@example.com",
    summary: "Executive Assistant supporting C-suite leaders in remote SaaS teams.",
    skills: ["Calendar Management", "Board Prep", "Executive Travel", "Notion"],
    highlights: ["Supported 2 Series B CEOs"],
    experience: [
      {
        id: "exp-1",
        company: "Bain & Company",
        role: "Senior Executive Assistant",
        period: "2021–2025",
        location: "Remote",
        bullets: [
          "Managed complex multi-timezone calendars for 3 senior partners.",
          "Coordinated quarterly board materials and offsites for 45+ executives.",
        ],
      },
    ],
    education: [
      {
        school: "Southern Methodist University",
        degree: "BBA",
        year: "2018",
      },
    ],
    isDefault: true,
  };

  const targetRole: TargetRole = {
    id: "role-stripe",
    opportunityId: "opp-111",
    company: "Stripe",
    title: "Executive Assistant to CEO",
    location: "US Remote",
    remoteMode: "Remote",
    compRange: "$110k–$130k",
    compMidK: 120,
    salaryMinUsd: 110_000,
    salaryMaxUsd: 130_000,
    stage: "Saved",
    recommendedArchetype: "C-Suite EA",
    preferredVariantId: "var-base",
    requiredSkills: ["Calendar Management", "Board Prep", "Slack Workflows"],
    preferredSignals: ["multi-timezone", "quarterly board"],
    roleSummary: "1:1 remote Executive Assistant supporting the CEO.",
    tweaks: [],
  };

  const sampleTweaks: ResumeTweak[] = [
    {
      id: "tw-1",
      roleId: "role-stripe",
      sectionLabel: "Summary",
      title: "Foreground remote CEO & board operations",
      rationale: "Matches Stripe CEO 1:1 scope.",
      groundedIn: "Resume",
      scoreLift: 5,
      before: baseVariant.summary,
      after:
        "Senior Executive Assistant with 7+ years partnering 1:1 with remote CEOs on board cadence, executive calendars, and Slack workflows.",
      target: { kind: "summary" },
    },
    {
      id: "tw-2",
      roleId: "role-stripe",
      sectionLabel: "Skills",
      title: "Add Slack Workflows",
      rationale: "Explicitly listed in JD.",
      groundedIn: "Candidate Context",
      scoreLift: 4,
      before: "",
      after: "Slack Workflows",
      target: { kind: "skills", addSkills: ["Slack Workflows", "Board Prep"] },
    },
    {
      id: "tw-3",
      roleId: "role-stripe",
      sectionLabel: "Experience",
      title: "Quantify board cadence impact",
      rationale: "Strengthens scope metric.",
      groundedIn: "Resume",
      scoreLift: 3,
      before: baseVariant.experience[0].bullets[1],
      after:
        "Orchestrated 16 quarterly board decks and executive offsites for 45+ leaders with zero scheduling conflicts.",
      target: {
        kind: "experience",
        experienceId: "exp-1",
        bulletIndex: 1,
        label: "Bain & Company",
      },
    },
  ];

  it("creates tailored variants with immutable cloning, lineage metadata, and incremental versioning", () => {
    const firstTailored = createTailoredVariant({
      baseVariant,
      role: targetRole,
      tweaks: sampleTweaks,
      projectedScore: 94,
      existingVariants: [baseVariant],
      createdLabel: "Just now",
      uniqueId: "var-stripe-1",
    });

    // Base variant must remain unmutated
    expect(baseVariant.summary).toBe(
      "Executive Assistant supporting C-suite leaders in remote SaaS teams."
    );
    expect(baseVariant.skills).not.toContain("Slack Workflows");

    // First tailored variant has clean lineage, version, and applied tweaks
    expect(firstTailored.id).toBe("var-stripe-1");
    expect(firstTailored.name).toBe("Stripe · C-Suite Executive Assistant");
    expect(firstTailored.version).toBe("v1.0-stripe");
    expect(firstTailored.isDefault).toBe(false);
    expect(firstTailored.parentVariantId).toBe("var-base");
    expect(firstTailored.targetOpportunityId).toBe("opp-111");
    expect(firstTailored.skills).toContain("Slack Workflows");
    expect(firstTailored.skills.filter((s) => s === "Board Prep")).toHaveLength(1);
    expect(firstTailored.experience[0].bullets[1]).toContain("16 quarterly board decks");
    expect(firstTailored.lineage).toEqual({
      parentId: "var-base",
      parentName: "C-Suite Executive Assistant",
      targetRoleId: "role-stripe",
      targetCompany: "Stripe",
      targetRoleTitle: "Executive Assistant to CEO",
      appliedTweaksCount: 3,
      projectedScore: 94,
    });

    // Second tailored version for the same role increments suffix (.2) and preserves root parentName
    const secondTailored = createTailoredVariant({
      baseVariant: firstTailored,
      role: targetRole,
      tweaks: [sampleTweaks[0]],
      projectedScore: 96,
      existingVariants: [baseVariant, firstTailored],
      createdLabel: "Just now",
      uniqueId: "var-stripe-2",
    });
    expect(secondTailored.version).toBe("v1.0-stripe-stripe.2");
    expect(secondTailored.name).toBe("Stripe · C-Suite Executive Assistant");
    expect(secondTailored.lineage?.parentName).toBe("C-Suite Executive Assistant");
    expect(secondTailored.lineage?.parentId).toBe("var-stripe-1");

    // Ranking puts tailored variant ahead of untailored base variant
    const contextItems: CandidateContextItem[] = [
      {
        id: "ctx-1",
        category: "highlights",
        title: "Board Deck Ownership",
        detail: "Owned CEO quarterly board decks.",
        tags: ["board"],
        active: true,
        matchKeywords: ["board", "ceo"],
        impactWeight: 4,
        updatedAt: "Today",
      },
    ];
    const ranked = rankVariantsForRole(
      [baseVariant, firstTailored],
      targetRole,
      contextItems
    );
    expect(ranked[0].variant.id).toBe("var-stripe-1");
    expect(ranked[0].evaluation.overallScore).toBeGreaterThan(
      evaluateResumeForRole(baseVariant, targetRole, contextItems).overallScore
    );

    // Direct applyTweaksToVariant immutability check
    const applied = applyTweaksToVariant(baseVariant, sampleTweaks);
    expect(applied.summary).toContain("Slack workflows");
  });
});

describe("lib/cover-letters/engine", () => {
  it("detects and scrubs banned AI cliches cleanly without leaving double spaces", () => {
    const cliches = [
      "thrilled to apply",
      "delve",
      "synergy",
      "hit the ground running",
      "fast-paced environment",
      "rockstar",
      "custom buzzword",
    ];
    const draft =
      "I am Thrilled to Apply for this rockstar EA role. I love to delve into synergy and hit the ground running in a fast-paced environment with custom buzzword.";

    const found = detectCliches(draft, cliches);
    expect(found).toEqual(cliches);

    const scrubbed = scrubClichesFromText(draft, cliches);
    expect(scrubbed).not.toMatch(/thrilled to apply/i);
    expect(scrubbed).not.toMatch(/delve/i);
    expect(scrubbed).not.toMatch(/synergy/i);
    expect(scrubbed).not.toMatch(/hit the ground running/i);
    expect(scrubbed).not.toMatch(/fast-paced environment/i);
    expect(scrubbed).not.toMatch(/rockstar/i);
    expect(scrubbed).not.toMatch(/custom buzzword/i);

    // Replacements applied & whitespace normalized
    expect(scrubbed).toContain("writing to apply");
    expect(scrubbed).toContain("operator");
    expect(scrubbed).toContain("dig");
    expect(scrubbed).toContain("alignment");
    expect(scrubbed).toContain("contribute immediately");
    expect(scrubbed).toContain("high-velocity team");
    expect(scrubbed).not.toContain("  ");
    expect(scrubbed).not.toContain(" .");

    // Re-running detectCliches on scrubbed text yields zero hits
    expect(detectCliches(scrubbed, cliches)).toEqual([]);
  });

  it("computes cover letter edit distance ratio cleanly", () => {
    expect(computeCoverLetterEditDistanceRatio("Same text", "Same text")).toBe(0);
    expect(computeCoverLetterEditDistanceRatio("Hello", "")).toBe(1);
    const diff = computeCoverLetterEditDistanceRatio(
      "Dear Maya, I am writing about the Executive Assistant role.",
      "Hi Maya, saw your Chief of Staff post and wanted to share my background."
    );
    expect(diff).toBeGreaterThan(0.4);
    expect(diff).toBeLessThanOrEqual(1);
  });
});
