import type {
  ApplicationProfile,
  BrowserPromptAssemblyParams,
  PreansweredQuestion,
} from "./types";

export function normalizeApplicationProfile(
  raw: Record<string, unknown> | null | undefined
): ApplicationProfile {
  const src = raw ?? {};
  return {
    phone: typeof src.phone === "string" ? src.phone.trim() : "",
    city: typeof src.city === "string" ? src.city.trim() : "",
    state: typeof src.state === "string" ? src.state.trim() : "",
    zip: typeof src.zip === "string" ? src.zip.trim() : "",
    linkedinUrl:
      typeof src.linkedinUrl === "string" ? src.linkedinUrl.trim() : "",
    portfolioUrl:
      typeof src.portfolioUrl === "string" ? src.portfolioUrl.trim() : "",
    workAuthorizedUs:
      typeof src.workAuthorizedUs === "boolean" ? src.workAuthorizedUs : true,
    requiresSponsorship:
      typeof src.requiresSponsorship === "boolean"
        ? src.requiresSponsorship
        : false,
    noticePeriod:
      typeof src.noticePeriod === "string" && src.noticePeriod.trim()
        ? src.noticePeriod.trim()
        : "2 weeks",
    earliestStartDate:
      typeof src.earliestStartDate === "string"
        ? src.earliestStartDate.trim()
        : "",
    pronouns: typeof src.pronouns === "string" ? src.pronouns.trim() : "",
    eeoPreference:
      typeof src.eeoPreference === "string" && src.eeoPreference.trim()
        ? src.eeoPreference.trim()
        : "Decline to self-identify",
  };
}

export function getMissingApplicationProfileFields(
  profile: ApplicationProfile,
  candidateName: string,
  email: string
): string[] {
  const missing: string[] = [];
  if (!candidateName.trim()) missing.push("fullName");
  if (!email.trim()) missing.push("replyToEmail");
  if (!profile.phone.trim()) missing.push("phone");
  if (!profile.city.trim() || !profile.state.trim()) missing.push("location");
  if (!profile.linkedinUrl.trim()) missing.push("linkedinUrl");
  return missing;
}

export function computeSalaryExpectation(params: {
  jobMinUsd?: number | null;
  jobMaxUsd?: number | null;
  compFloorUsd?: number | null;
  compTargetUsd?: number | null;
  override?: string | null;
}): string {
  if (params.override && params.override.trim()) {
    return params.override.trim();
  }

  const floor = params.compFloorUsd ?? 90_000;
  const target = params.compTargetUsd ?? 115_000;
  const min = params.jobMinUsd ?? null;
  const max = params.jobMaxUsd ?? null;

  const fmt = (n: number) => `$${Math.round(n / 1000) * 1000}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (min && max) {
    const low = Math.max(min, Math.min(floor, max));
    const high = Math.max(low, max);
    if (low === high) {
      return `${fmt(high)} base (aligned with posted range, W-2 + benefits)`;
    }
    return `${fmt(low)} – ${fmt(high)} base (aligned with posted range, W-2 + full healthcare benefits)`;
  }

  if (min && !max) {
    const anchor = Math.max(min, target);
    return `${fmt(anchor)} base (open to discussing total compensation & benefits)`;
  }

  return `${fmt(floor)} – ${fmt(target)} base (flexible based on total compensation and healthcare benefits)`;
}

/**
 * DETERMINISTICALLY assembles the AI Browser Application Prompt markdown.
 * Never delegates the safety guardrail block to the LLM so the mandatory
 * fact-only & STOP-before-Submit rules can NEVER be paraphrased or dropped.
 */
export function assembleBrowserPromptMarkdown(
  params: BrowserPromptAssemblyParams
): string {
  const {
    sourceUrl,
    company,
    role,
    candidateName,
    email,
    location,
    timezone,
    applicationProfile,
    salaryExpectation,
    resumeFilename,
    resumeHighlights,
    coverLetterText,
    preansweredQuestions,
  } = params;

  const cityStateZip = [
    [applicationProfile.city, applicationProfile.state]
      .filter(Boolean)
      .join(", "),
    applicationProfile.zip,
  ]
    .filter(Boolean)
    .join(" ");
  const displayLocation = cityStateZip || location || "(ask me if required)";

  const highlightsBlock =
    resumeHighlights.length > 0
      ? resumeHighlights.map((h) => `  - ${h}`).join("\n")
      : "  - Refer directly to the attached resume for work history and metrics.";

  const qaBlock =
    preansweredQuestions.length > 0
      ? preansweredQuestions
          .map(
            (q: PreansweredQuestion, idx: number) =>
              `### ${idx + 1}. ${q.question}\n${q.answer}`
          )
          .join("\n\n")
      : "No additional screening questions generated. Answer only from verified facts above or pause to ask me.";

  const coverLetterSection = coverLetterText?.trim()
    ? `\n- **Cover Letter (paste if a cover letter field is provided):**\n\n> ${coverLetterText
        .trim()
        .split("\n")
        .join("\n> ")}`
    : `\n- **Cover Letter:** Only attach/paste if explicitly required; otherwise leave optional cover letter blank.`;

  const safeFilename = resumeFilename.trim() || "Resume.pdf";

  const lines: string[] = [
    "# AI Browser Job Application Instructions",
    "",
    "## 1. Target Portal & Role Verification",
    `- **Portal URL:** ${sourceUrl || "(Use currently open job application tab)"}`,
    `- **Company:** ${company}`,
    `- **Role:** ${role}`,
    "- Verify that the open browser tab matches this exact company and role title before filling any fields. If the job is closed or mismatched, STOP and notify me.",
    "",
    "## 2. Verified Candidate Application Profile",
    `- **Full Name:** ${candidateName || "(ask me)"}`,
    `- **Email:** ${email || "(ask me)"}`,
    `- **Phone:** ${applicationProfile.phone || "(ask me if required)"}`,
    `- **Location / Timezone:** ${displayLocation}${timezone ? ` (${timezone})` : ""}`,
    `- **LinkedIn URL:** ${applicationProfile.linkedinUrl || "(leave blank if optional, else ask me)"}`,
    ...(applicationProfile.portfolioUrl
      ? [`- **Portfolio / Website:** ${applicationProfile.portfolioUrl}`]
      : []),
    `- **Authorized to Work in the US:** ${applicationProfile.workAuthorizedUs ? "Yes" : "No"}`,
    `- **Requires Visa Sponsorship (Now or Future):** ${applicationProfile.requiresSponsorship ? "Yes" : "No"}`,
    `- **Remote Work Confirmation:** Yes — seeking full-time remote W-2 role`,
    `- **Notice Period / Earliest Start Date:** ${applicationProfile.noticePeriod}${applicationProfile.earliestStartDate ? ` (Earliest start: ${applicationProfile.earliestStartDate})` : ""}`,
    `- **Salary Expectations:** ${salaryExpectation}`,
    ...(applicationProfile.pronouns
      ? [`- **Pronouns:** ${applicationProfile.pronouns}`]
      : []),
    `- **EEO / Voluntary Self-Identification:** ${applicationProfile.eeoPreference}`,
    "",
    "## 3. Resume & Verified Experience Highlights",
    `- **Resume File to Upload:** \`${safeFilename}\``,
    coverLetterSection,
    "- **Verified Resume Highlights:**",
    highlightsBlock,
    "",
    "## 4. Pre-Answered Portal Screening Questions",
    qaBlock,
    "",
    "## 5. MANDATORY SAFETY GUARDRAILS",
    `- Fill out every field using ONLY the verified facts provided above. Do not invent dates, employers, titles, or metrics.`,
    `- If a required portal field asks for information not provided above, pause and ask me rather than guessing.`,
    `- Upload resume file \`${safeFilename}\` when prompted.`,
    `- **CRITICAL: STOP before clicking the final Submit button so I can review the completed application form.**`,
  ];

  return lines.join("\n").trim() + "\n";
}

/**
 * Updates only the screening Q&A section inside an existing prompt markdown when
 * edited inline, preserving all verified profile facts and mandatory guardrails verbatim.
 */
export function updatePromptMarkdownQuestions(
  existingMarkdown: string,
  preansweredQuestions: PreansweredQuestion[],
  resumeFilename: string
): string {
  const qaHeader = "## 4. Pre-Answered Portal Screening Questions";
  const guardrailHeader = "## 5. MANDATORY SAFETY GUARDRAILS";

  const qaIdx = existingMarkdown.indexOf(qaHeader);
  const guardIdx = existingMarkdown.indexOf(guardrailHeader);

  const qaBlock =
    preansweredQuestions.length > 0
      ? preansweredQuestions
          .map((q, idx) => `### ${idx + 1}. ${q.question}\n${q.answer}`)
          .join("\n\n")
      : "No additional screening questions generated. Answer only from verified facts above or pause to ask me.";

  const safeFilename = resumeFilename.trim() || "Resume.pdf";
  const mandatoryGuardrails = [
    guardrailHeader,
    `- Fill out every field using ONLY the verified facts provided above. Do not invent dates, employers, titles, or metrics.`,
    `- If a required portal field asks for information not provided above, pause and ask me rather than guessing.`,
    `- Upload resume file \`${safeFilename}\` when prompted.`,
    `- **CRITICAL: STOP before clicking the final Submit button so I can review the completed application form.**`,
  ].join("\n");

  if (qaIdx !== -1 && guardIdx !== -1 && guardIdx > qaIdx) {
    const beforeQa = existingMarkdown.slice(0, qaIdx).trimEnd();
    return `${beforeQa}\n\n${qaHeader}\n${qaBlock}\n\n${mandatoryGuardrails}\n`;
  }

  return `${existingMarkdown.trimEnd()}\n\n${mandatoryGuardrails}\n`;
}
