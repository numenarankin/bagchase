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
    .map((e) => `${e.company} ${e.role} ${e.bullets.join(" ")}`)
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

/**
 * Pure, deterministic match evaluator grounded in BOTH the selected ResumeVariant
 * and all currently active CandidateContextItems.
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
      ...role.requiredSkills,
      ...role.preferredSignals,
    ].join(" ")
  );

  // 1. Technical alignment (0–100)
  const matchedRequiredSkills: string[] = [];
  const missingRequiredSkills: string[] = [];

  for (const reqSkill of role.requiredSkills) {
    const token = normalize(reqSkill);
    const partialTokens = token.split(/[\s/&]+/).filter((t) => t.length > 2);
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
      : 0.75;

  const archetypeBonus = variant.archetype === role.recommendedArchetype ? 14 : 4;
  const lineageBonus =
    variant.lineage?.targetRoleId === role.id ? 6 : 0;

  const technicalScore = Math.min(
    99,
    Math.round(52 + skillRatio * 34 + archetypeBonus + lineageBonus)
  );

  // 2. Scope & seniority alignment (0–100)
  const hasStaffSignal =
    corpus.includes("staff") ||
    corpus.includes("architected") ||
    corpus.includes("led a");
  const hasMetricsSignal = /\d+%|\$\d+|\d+k|\d+m/i.test(corpus);
  const signalHits = role.preferredSignals.filter((sig) =>
    corpus.includes(normalize(sig))
  );
  const signalRatio =
    role.preferredSignals.length > 0
      ? signalHits.length / role.preferredSignals.length
      : 0.5;

  const scopeScore = Math.min(
    98,
    Math.round(
      58 +
        (hasStaffSignal ? 12 : 4) +
        (hasMetricsSignal ? 10 : 3) +
        signalRatio * 18
    )
  );

  // 3. Candidate Context alignment (0–100)
  const activeContextMatched = activeContext.filter((item) => {
    const keywordMatch = item.matchKeywords.some((kw) =>
      roleSignalBag.includes(normalize(kw))
    );
    const tagMatch = item.tags.some((tag) =>
      roleSignalBag.includes(normalize(tag))
    );
    return keywordMatch || tagMatch;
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

  // Weighted overall score
  const rawOverall = Math.round(
    technicalScore * 0.46 + scopeScore * 0.3 + contextScore * 0.24
  );

  // If this variant was already tailored specifically for this role, respect its earned lift
  const overallScore = Math.min(
    99,
    variant.lineage?.targetRoleId === role.id
      ? Math.max(rawOverall, variant.lineage.projectedScore)
      : rawOverall
  );

  // Build concise, grounded Strengths & Gaps
  const strengths: MatchSignalItem[] = [];
  const gaps: MatchSignalItem[] = [];

  if (variant.archetype === role.recommendedArchetype) {
    strengths.push({
      id: "str-archetype",
      title: `Strong ${variant.archetype} archetype fit`,
      detail: `${variant.name} (${variant.version}) mirrors ${role.company}'s core domain framing and seniority bar.`,
      source: "resume",
    });
  } else {
    gaps.push({
      id: "gap-archetype",
      title: `Variant positioned for ${variant.archetype}`,
      detail: `${role.company} skews toward ${role.recommendedArchetype}; switching to the recommended variant or tailoring the summary will sharpen framing.`,
      source: "resume",
    });
  }

  if (matchedRequiredSkills.length > 0) {
    strengths.push({
      id: "str-skills",
      title: `Covers ${matchedRequiredSkills.length}/${role.requiredSkills.length} required technical signals`,
      detail: `Verified directly in resume: ${matchedRequiredSkills.slice(0, 5).join(", ")}.`,
      source: "resume",
    });
  }

  if (missingRequiredSkills.length > 0) {
    gaps.push({
      id: "gap-missing-skills",
      title: `Under-surfaced keywords: ${missingRequiredSkills.slice(0, 3).join(", ")}`,
      detail: `These role requirements aren't explicitly foregrounded in ${variant.name}. Applying the targeted tweaks below closes this gap.`,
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
      detail: `Active Candidate Context reinforces this role (+${ctx.impactWeight} context signal weight).`,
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
      detail: `Cleared against "${activePreferences.title}" in your Candidate Context.`,
      source: "context",
    });
  } else {
    gaps.push({
      id: "gap-pref-context",
      title: "Preferences & dealbreaker checks inactive",
      detail:
        "Enable your Target Role & Comp or Dealbreakers context items to verify comp floor and remote-policy fit automatically.",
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
      title: `${inactiveRelevantHighlights.length} relevant context item${inactiveRelevantHighlights.length > 1 ? "s" : ""} toggled off`,
      detail: `Re-enable "${inactiveRelevantHighlights[0].title}" in Candidate Context to factor it into scoring.`,
      source: "context",
    });
  }

  if (variant.lineage?.targetRoleId !== role.id && gaps.length < 2) {
    gaps.push({
      id: "gap-untailored",
      title: "Generic summary & bullets not yet tuned to role rubric",
      detail: `Generate a ${role.company}-tailored version to surface role-specific proof points at the top third of page 1.`,
      source: "both",
    });
  }

  return {
    overallScore,
    technicalScore,
    scopeScore,
    contextScore,
    activeContextMatched,
    strengths: strengths.slice(0, 4),
    gaps: gaps.slice(0, 3),
  };
}

export function rankVariantsForRole(
  variants: ResumeVariant[],
  role: TargetRole,
  contextItems: CandidateContextItem[]
): Array<{ variant: ResumeVariant; evaluation: MatchEvaluation }> {
  return variants
    .map((variant) => ({
      variant,
      evaluation: evaluateResumeForRole(variant, role, contextItems),
    }))
    .sort((a, b) => {
      if (b.evaluation.overallScore !== a.evaluation.overallScore) {
        return b.evaluation.overallScore - a.evaluation.overallScore;
      }
      if (a.variant.id === role.preferredVariantId) return -1;
      if (b.variant.id === role.preferredVariantId) return 1;
      return 0;
    });
}

/**
 * Merges checked role tweaks into a cloned ResumeVariant and attaches lineage metadata.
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
        if (!nextSkills.some((s) => normalize(s) === normalize(skill))) {
          nextSkills.unshift(skill);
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

  const companySlug = role.company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  const priorForCompany = existingVariants.filter(
    (v) => v.lineage?.targetRoleId === role.id
  ).length;
  const versionSuffix =
    priorForCompany > 0
      ? `${companySlug}.${priorForCompany + 1}`
      : companySlug;

  const baseRootName = baseVariant.lineage
    ? baseVariant.lineage.parentName
    : baseVariant.name;

  const tailoredHighlights = [
    ...tweaks.slice(0, 2).map((t) => t.title),
    ...baseVariant.highlights,
  ].slice(0, 3);

  return {
    ...baseVariant,
    id: uniqueId,
    name: `${role.company} · ${baseRootName}`,
    version: `${baseVariant.version}-${versionSuffix}`,
    updatedAt: createdLabel,
    summary: nextSummary,
    skills: nextSkills,
    highlights: tailoredHighlights,
    experience: nextExperience,
    isDefault: false,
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

  lines.push(`# ${variant.candidateName}`);
  lines.push(`**${variant.headline}**`);
  lines.push(`${variant.contactLine}`);
  lines.push("");

  if (variant.lineage) {
    lines.push(
      `> *${variant.version} · Tailored from ${variant.lineage.parentName} for ${variant.lineage.targetCompany} (${variant.lineage.targetRoleTitle})*`
    );
    lines.push("");
  }

  lines.push("## Summary");
  lines.push(variant.summary);
  lines.push("");

  lines.push("## Core Skills");
  lines.push(variant.skills.join(" · "));
  lines.push("");

  lines.push("## Experience");
  for (const exp of variant.experience) {
    lines.push(`### ${exp.role} — ${exp.company}`);
    lines.push(`*${exp.period} · ${exp.location}*`);
    for (const bullet of exp.bullets) {
      lines.push(`- ${bullet}`);
    }
    lines.push("");
  }

  if (variant.education.length > 0) {
    lines.push("## Education");
    for (const edu of variant.education) {
      lines.push(`- **${edu.school}** — ${edu.degree} (${edu.year})`);
    }
    lines.push("");
  }

  return lines.join("\n").trim() + "\n";
}
