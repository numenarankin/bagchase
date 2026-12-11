import type {
  CandidateContextItem,
  MatchEvaluation,
  MatchSignalItem,
  ResumeTweak,
  ResumeVariant,
  TargetRole,
} from "./types";

function normalize(value: string): string {
  return value.toLowerCase().trim();
}

function getResumeSearchCorpus(variant: ResumeVariant): string {
  const expText = variant.experience
    .map((e) => `${e.company} ${e.role} ${e.location} ${e.bullets.join(" ")}`)
    .join(" ");
  return normalize(
    [
      variant.name,
      variant.archetype,
      variant.headline,
      variant.summary,
      variant.skills.join(" "),
      variant.highlights.join(" "),
      expText,
    ].join(" ")
  );
}

const LEADERSHIP_AND_SCOPE_TERMS = [
  "c-suite",
  "ceo",
  "founder",
  "coo",
  "cfo",
  "executive",
  "board",
  "chief of staff",
  "director",
  "vp",
  "managed",
  "orchestrated",
  "owned",
  "spearheaded",
  "coordinated",
  "streamlined",
  "led",
  "partnered",
  "senior",
  "principal",
  "staff",
];

/**
 * Pure, fast, deterministic match evaluator grounded in BOTH the selected
 * `ResumeVariant` and all currently active `CandidateContextItem` notes.
 * Role-agnostic (EA-friendly, no SWE-only phrases).
 */
export function evaluateResumeForRole(
  variant: ResumeVariant,
  role: TargetRole,
  contextItems: CandidateContextItem[]
): MatchEvaluation {
  const corpus = getResumeSearchCorpus(variant);
  const activeContext = contextItems.filter((item) => item.active);
  const roleSignalBag = normalize(
    [
      role.company,
      role.title,
      role.location,
      role.remoteMode,
      role.recommendedArchetype,
      role.roleSummary,
      role.description ?? "",
      ...role.requiredSkills,
      ...role.preferredSignals,
    ].join(" ")
  );

  // 1. Skills & Domain alignment (0–100)
  const matchedRequiredSkills: string[] = [];
  const missingRequiredSkills: string[] = [];

  for (const reqSkill of role.requiredSkills) {
    const token = normalize(reqSkill);
    if (!token) continue;
    const partialTokens = token.split(/[\s/&,-]+/).filter((t) => t.length > 2);
    const inResume =
      corpus.includes(token) ||
      variant.skills.some((s) => normalize(s).includes(token)) ||
      (partialTokens.length > 0 &&
        partialTokens.every((part) => corpus.includes(part)));

    if (inResume) {
      matchedRequiredSkills.push(reqSkill);
    } else {
      missingRequiredSkills.push(reqSkill);
    }
  }

  const skillRatio =
    role.requiredSkills.length > 0
      ? matchedRequiredSkills.length / role.requiredSkills.length
      : 0.72;

  const archetypeNorm = normalize(variant.archetype);
  const recArchNorm = normalize(role.recommendedArchetype);
  const archetypeMatches =
    archetypeNorm === recArchNorm ||
    (archetypeNorm.length > 3 &&
      (recArchNorm.includes(archetypeNorm) || archetypeNorm.includes(recArchNorm)));

  const archetypeBonus = archetypeMatches ? 12 : 4;
  const lineageBonus =
    variant.lineage?.targetRoleId === role.id ||
    (role.opportunityId && variant.targetOpportunityId === role.opportunityId)
      ? 7
      : 0;

  const skillsScore = Math.min(
    99,
    Math.round(52 + skillRatio * 34 + archetypeBonus + lineageBonus)
  );

  // 2. Scope, seniority & quantified impact (0–100)
  const scopeHits = LEADERSHIP_AND_SCOPE_TERMS.filter((term) =>
    corpus.includes(term)
  ).length;
  const hasStrongScope = scopeHits >= 3;
  const hasMetricsSignal = /\d+%|\$\d+|\d+\+|\d+k|\d+m|\d+\s*(hrs|hours|execs|executives|people|teams)/i.test(
    corpus
  );
  const signalHits = role.preferredSignals.filter((sig) =>
    corpus.includes(normalize(sig))
  );
  const signalRatio =
    role.preferredSignals.length > 0
      ? signalHits.length / role.preferredSignals.length
      : 0.55;

  const scopeScore = Math.min(
    98,
    Math.round(
      56 +
        (hasStrongScope ? 14 : Math.min(10, scopeHits * 3)) +
        (hasMetricsSignal ? 10 : 3) +
        signalRatio * 18
    )
  );

  // 3. Candidate Context alignment (0–100)
  const activeContextMatched = activeContext.filter((item) => {
    const keywordMatch = item.matchKeywords.some((kw) => {
      const k = normalize(kw);
      return k.length > 1 && roleSignalBag.includes(k);
    });
    const tagMatch = item.tags.some((tag) => {
      const t = normalize(tag);
      return t.length > 1 && roleSignalBag.includes(t);
    });
    const titleWords = normalize(item.title)
      .split(/\s+/)
      .filter((w) => w.length > 4);
    const titleMatch = titleWords.some((w) => roleSignalBag.includes(w));
    return keywordMatch || tagMatch || titleMatch;
  });

  const earnedContextWeight = activeContextMatched.reduce(
    (sum, item) => sum + item.impactWeight,
    0
  );
  const maxContextWeight = 15;
  const contextScore = Math.min(
    98,
    Math.round(54 + Math.min(earnedContextWeight, maxContextWeight) * 2.9)
  );

  const rawOverall = Math.round(
    skillsScore * 0.45 + scopeScore * 0.31 + contextScore * 0.24
  );

  const isTailoredForRole =
    variant.lineage?.targetRoleId === role.id ||
    (Boolean(role.opportunityId) &&
      variant.targetOpportunityId === role.opportunityId);

  const overallScore = Math.min(
    99,
    isTailoredForRole && variant.lineage?.projectedScore
      ? Math.max(rawOverall, variant.lineage.projectedScore)
      : rawOverall
  );

  const strengths: MatchSignalItem[] = [];
  const gaps: MatchSignalItem[] = [];

  if (archetypeMatches) {
    strengths.push({
      id: "str-archetype",
      title: `Strong ${variant.archetype} positioning`,
      detail: `${variant.name} (${variant.version}) aligns closely with ${role.company}'s role framing.`,
      source: "resume",
    });
  } else {
    gaps.push({
      id: "gap-archetype",
      title: `Positioned as ${variant.archetype}`,
      detail: `${role.company} leans toward ${role.recommendedArchetype}; tailoring the summary sharpens first-glance fit.`,
      source: "resume",
    });
  }

  if (matchedRequiredSkills.length > 0) {
    strengths.push({
      id: "str-skills",
      title: `Covers ${matchedRequiredSkills.length}/${Math.max(role.requiredSkills.length, matchedRequiredSkills.length)} key role skills`,
      detail: `Verified directly in resume: ${matchedRequiredSkills.slice(0, 5).join(", ")}.`,
      source: "resume",
    });
  }

  if (missingRequiredSkills.length > 0) {
    gaps.push({
      id: "gap-missing-skills",
      title: `Under-surfaced terms: ${missingRequiredSkills.slice(0, 3).join(", ")}`,
      detail: `These role requirements aren't prominently foregrounded in ${variant.name}. Run AI tailoring to surface genuine matching experience.`,
      source: "both",
    });
  }

  const topContextHighlights = activeContextMatched
    .filter((c) => c.category === "highlights" || c.category === "skills")
    .slice(0, 2);

  for (const ctx of topContextHighlights) {
    strengths.push({
      id: `str-ctx-${ctx.id}`,
      title: ctx.title,
      detail: `Active Candidate Context reinforces this role (+${ctx.impactWeight} weight).`,
      source: "context",
    });
  }

  const activePreferences = activeContextMatched.find(
    (c) => c.category === "preferences" || c.category === "dealbreakers"
  );
  if (activePreferences) {
    strengths.push({
      id: `str-pref-${activePreferences.id}`,
      title: `${role.remoteMode} · ${role.compRange} aligns with preferences`,
      detail: `Cleared against "${activePreferences.title}" in your Context Bank.`,
      source: "context",
    });
  } else if (activeContext.length > 0) {
    gaps.push({
      id: "gap-pref-context",
      title: "Preferences & dealbreaker checks not matched",
      detail:
        "Review Target Role & Comp or Dealbreakers context notes to confirm remote/comp alignment.",
      source: "context",
    });
  }

  const inactiveRelevantHighlights = contextItems.filter(
    (item) =>
      !item.active &&
      (item.category === "highlights" || item.category === "skills") &&
      item.matchKeywords.some((kw) => roleSignalBag.includes(normalize(kw)))
  );

  if (inactiveRelevantHighlights.length > 0) {
    gaps.push({
      id: "gap-inactive-ctx",
      title: `${inactiveRelevantHighlights.length} relevant context note${inactiveRelevantHighlights.length > 1 ? "s" : ""} toggled off`,
      detail: `Re-enable "${inactiveRelevantHighlights[0].title}" in Context Bank to include it in tailoring.`,
      source: "context",
    });
  }

  if (!isTailoredForRole && gaps.length < 2) {
    gaps.push({
      id: "gap-untailored",
      title: "Summary & bullets not yet tailored to this posting",
      detail: `Generate grounded AI tweaks for ${role.company} to spotlight your strongest matching outcomes.`,
      source: "both",
    });
  }

  return {
    overallScore,
    skillsScore,
    technicalScore: skillsScore,
    scopeScore,
    contextScore,
    activeContextMatched,
    strengths: strengths.slice(0, 4),
    gaps: gaps.slice(0, 3),
    evaluatorKind: "heuristic",
  };
}

export function rankVariantsForRole(
  variants: ResumeVariant[],
  role: TargetRole,
  contextItems: CandidateContextItem[],
  cachedScoresByKey?: Record<string, MatchEvaluation>
): Array<{ variant: ResumeVariant; evaluation: MatchEvaluation }> {
  return variants
    .map((variant) => {
      const cacheKey = `${variant.id}::${role.id}`;
      const cached = cachedScoresByKey?.[cacheKey];
      const evaluation = cached ?? evaluateResumeForRole(variant, role, contextItems);
      return { variant, evaluation };
    })
    .sort((a, b) => {
      if (b.evaluation.overallScore !== a.evaluation.overallScore) {
        return b.evaluation.overallScore - a.evaluation.overallScore;
      }
      if (a.variant.id === role.preferredVariantId) return -1;
      if (b.variant.id === role.preferredVariantId) return 1;
      if (a.variant.isDefault) return -1;
      if (b.variant.isDefault) return 1;
      return 0;
    });
}

/**
 * Pure helper that applies selected `ResumeTweak[]` onto a base `ResumeVariant`
 * without mutating the original. Shared between client preview and server apply.
 */
export function applyTweaksToVariant(
  baseVariant: ResumeVariant,
  tweaks: ResumeTweak[]
): {
  summary: string;
  skills: string[];
  highlights: string[];
  experience: ResumeVariant["experience"];
} {
  let nextSummary = baseVariant.summary;
  const nextSkills = [...baseVariant.skills];
  const nextExperience = baseVariant.experience.map((exp) => ({
    ...exp,
    bullets: [...exp.bullets],
  }));

  for (const tweak of tweaks) {
    const target = tweak.target;
    if (target.kind === "summary") {
      nextSummary = tweak.after;
    } else if (target.kind === "skills") {
      for (const skill of target.addSkills) {
        const clean = skill.trim();
        if (clean && !nextSkills.some((s) => normalize(s) === normalize(clean))) {
          nextSkills.unshift(clean);
        }
      }
    } else if (target.kind === "experience") {
      const targetExp = nextExperience.find(
        (exp) => exp.id === target.experienceId
      );
      if (targetExp) {
        const idx = target.bulletIndex;
        if (idx >= 0 && idx < targetExp.bullets.length) {
          targetExp.bullets[idx] = tweak.after;
        } else {
          targetExp.bullets.unshift(tweak.after);
        }
      } else if (nextExperience.length > 0) {
        nextExperience[0].bullets.unshift(tweak.after);
      }
    }
  }

  const tailoredHighlights = [
    ...tweaks.slice(0, 2).map((t) => t.title),
    ...baseVariant.highlights,
  ].slice(0, 3);

  return {
    summary: nextSummary,
    skills: nextSkills,
    highlights: tailoredHighlights,
    experience: nextExperience,
  };
}

/**
 * Merges checked role tweaks into a cloned `ResumeVariant` and attaches lineage metadata.
 */
export function createTailoredVariant(params: {
  baseVariant: ResumeVariant;
  role: TargetRole;
  tweaks: ResumeTweak[];
  projectedScore: number;
  existingVariants: ResumeVariant[];
  createdLabel: string;
  uniqueId: string;
}): ResumeVariant {
  const {
    baseVariant,
    role,
    tweaks,
    projectedScore,
    existingVariants,
    createdLabel,
    uniqueId,
  } = params;

  const merged = applyTweaksToVariant(baseVariant, tweaks);

  const companySlug =
    role.company
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 16) || "role";
  const priorForCompany = existingVariants.filter(
    (v) =>
      v.lineage?.targetRoleId === role.id ||
      (role.opportunityId && v.targetOpportunityId === role.opportunityId)
  ).length;
  const versionSuffix =
    priorForCompany > 0
      ? `${companySlug}.${priorForCompany + 1}`
      : companySlug;

  const baseRootName = baseVariant.lineage
    ? baseVariant.lineage.parentName
    : baseVariant.name;

  return {
    ...baseVariant,
    id: uniqueId,
    name: `${role.company} · ${baseRootName}`,
    version: `${baseVariant.version}-${versionSuffix}`,
    updatedAt: createdLabel,
    summary: merged.summary,
    skills: merged.skills,
    highlights: merged.highlights,
    experience: merged.experience,
    isDefault: false,
    parentVariantId: baseVariant.id,
    targetOpportunityId: role.opportunityId ?? null,
    targetDiscoveredJobId: role.discoveredJobId ?? null,
    revisionNumber: 1,
    lineage: {
      parentId: baseVariant.id,
      parentName: baseRootName,
      targetRoleId: role.id,
      targetCompany: role.company,
      targetRoleTitle: role.title,
      appliedTweaksCount: tweaks.length,
      projectedScore,
    },
  };
}

export function resumeToMarkdown(variant: ResumeVariant): string {
  const lines: string[] = [];

  lines.push(`# ${variant.candidateName || "Candidate"}`);
  if (variant.headline) {
    lines.push(`**${variant.headline}**`);
  }
  if (variant.contactLine) {
    lines.push(`${variant.contactLine}`);
  }
  lines.push("");

  if (variant.lineage) {
    lines.push(
      `> *${variant.version} · Tailored from ${variant.lineage.parentName} for ${variant.lineage.targetCompany} (${variant.lineage.targetRoleTitle})*`
    );
    lines.push("");
  }

  if (variant.summary) {
    lines.push("## Summary");
    lines.push(variant.summary);
    lines.push("");
  }

  if (variant.skills.length > 0) {
    lines.push("## Core Skills");
    lines.push(variant.skills.join(" · "));
    lines.push("");
  }

  if (variant.experience.length > 0) {
    lines.push("## Experience");
    for (const exp of variant.experience) {
      lines.push(`### ${exp.role} — ${exp.company}`);
      const meta = [exp.period, exp.location].filter(Boolean).join(" · ");
      if (meta) lines.push(`*${meta}*`);
      for (const bullet of exp.bullets) {
        lines.push(`- ${bullet}`);
      }
      lines.push("");
    }
  }

  if (variant.education.length > 0) {
    lines.push("## Education");
    for (const edu of variant.education) {
      const yearPart = edu.year ? ` (${edu.year})` : "";
      lines.push(`- **${edu.school}** — ${edu.degree}${yearPart}`);
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}
