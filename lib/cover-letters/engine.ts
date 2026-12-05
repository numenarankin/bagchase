import type {
  CoverLetterTemplate,
  StyleIntensity,
  StyleProfilePreset,
  TargetJob,
  VoiceAnalysis,
  WritingSample,
} from "./types";

export interface GenerateDraftParams {
  job: TargetJob;
  template: CoverLetterTemplate;
  profile: StyleProfilePreset;
  intensity: StyleIntensity;
  emphasisIds: string[];
  customPoints: string;
  activeSamples: WritingSample[];
}

function getFirstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

function formatCustomPoints(
  customPoints: string,
  profileId: StyleProfilePreset["id"]
): string {
  const cleaned = customPoints
    .split(/\n+/)
    .map((line) => line.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);
  if (cleaned.length === 0) return "";

  if (profileId === "technical-memo") {
    return cleaned.map((line) => `• Additional context: ${line}`).join("\n");
  }

  if (cleaned.length === 1) {
    return cleaned[0].endsWith(".") ? cleaned[0] : `${cleaned[0]}.`;
  }

  const joined = cleaned
    .map((line) => (line.endsWith(".") ? line.slice(0, -1) : line))
    .join("; ");
  return `A couple additional points relevant to the role: ${joined}.`;
}

/**
 * Generates a realistic cover letter grounded in:
 * - selected target job
 * - base template or winning example structure
 * - selected prose style profile & mirroring intensity
 * - emphasis toggles & optional user talking points
 */
export function generateCoverLetter({
  job,
  template,
  profile,
  intensity,
  emphasisIds,
  customPoints,
}: GenerateDraftParams): string {
  const firstName = getFirstName(job.hiringManager);
  const includeMetrics = emphasisIds.includes("metrics");
  const includeProductHook = emphasisIds.includes("product-hook");
  const includeReferral = emphasisIds.includes("referral");
  const includeSystems = emphasisIds.includes("systems-depth");
  const ultraConcise = emphasisIds.includes("ultra-concise");

  const referralLine =
    job.referralContext ??
    `Several engineers in my network who follow ${job.company}'s work pointed me toward the ${job.role} opening on ${job.team}.`;

  const customNote = formatCustomPoints(customPoints, profile.id);

  // If user selected a custom-added template containing explicit placeholders, hydrate them first
  const hasPlaceholders = /\{\{[a-z_]+\}\}/.test(template.body);
  const isCustomTemplate =
    !template.id.startsWith("tpl-") && !template.id.startsWith("ex-");

  if (isCustomTemplate && hasPlaceholders) {
    const hydrated = template.body
      .replaceAll("{{hiring_manager}}", firstName)
      .replaceAll("{{company}}", job.company)
      .replaceAll("{{role}}", job.role)
      .replaceAll("{{team}}", job.team)
      .replaceAll("{{product_observation}}", job.productObservation)
      .replaceAll("{{proof_angle}}", job.proofAngle)
      .replaceAll("{{technical_depth}}", job.technicalDepth)
      .replaceAll("{{referral_context}}", referralLine);

    return customNote ? `${hydrated.trim()}\n\n${customNote}` : hydrated.trim();
  }

  // Technical Memo profile — structured, RFC-grade bullet cadence
  if (profile.id === "technical-memo") {
    const opener =
      template.id === "tpl-warm-referral" || (includeReferral && job.referralContext)
        ? `${referralLine} Applying for ${job.role} (${job.team}).`
        : template.id === "tpl-product-story" || includeProductHook
          ? `Writing regarding ${job.role} on ${job.team}. ${job.productObservation}`
          : `Reaching out for ${job.role} on ${job.company}'s ${job.team} team.`;

    const bullets: string[] = [];
    if (includeMetrics || !ultraConcise) {
      bullets.push(`• Shipped impact: ${job.proofAngle}`);
    }
    if (includeSystems || intensity !== "subtle") {
      bullets.push(`• Systems depth: ${job.technicalDepth}`);
    }
    if (template.kind === "example") {
      bullets.push(
        `• Execution bar: Focused on ${job.keySignals.slice(0, 2).join(" and ").toLowerCase()} with predictable frame and reliability budgets.`
      );
    }
    if (customNote) {
      bullets.push(customNote);
    }

    const close =
      intensity === "strict"
        ? `Happy to share architecture notes or take 15 minutes this week to discuss ${job.team}'s roadmap.`
        : `I'd be glad to send over brief technical notes or jump on a 20-minute call to see where I can help ${job.team} ship faster.`;

    return `Hi ${firstName},\n\n${opener}\n\nRelevant proof points:\n${bullets.join("\n")}\n\n${close}\n\nBest,\nAlex Rivera`;
  }

  // Warm Craftsman profile — observant, measured rhythm, human touch
  if (profile.id === "warm-craftsman") {
    let para1 = "";
    if (template.id === "tpl-warm-referral" || (includeReferral && job.referralContext)) {
      para1 = `${referralLine} After digging into the ${job.role} role on ${job.team}, I wanted to write a quick note directly.`;
    } else if (template.id === "tpl-product-story" || includeProductHook) {
      para1 = `Spend an hour using ${job.company}'s product and one choice stands out right away: ${job.productObservation} That level of care is what drew me to the ${job.role} role on ${job.team}.`;
    } else if (template.kind === "example") {
      para1 = `The software I admire most makes hard engineering tradeoffs invisible to the people using it. ${job.productObservation} That conviction is why I'm reaching out about ${job.role} on ${job.team}.`;
    } else {
      para1 = `I'm reaching out about the ${job.role} opening on ${job.company}'s ${job.team} team. ${job.productObservation}`;
    }

    const para2Parts: string[] = [job.proofAngle];
    if (includeSystems && !ultraConcise) {
      para2Parts.push(
        `Just as important as the surface polish was the foundation beneath it: ${job.technicalDepth.charAt(0).toLowerCase()}${job.technicalDepth.slice(1)}`
      );
    }
    const para2 = para2Parts.join(" ");

    const para3Parts: string[] = [];
    if (!includeSystems && !ultraConcise) {
      para3Parts.push(job.technicalDepth);
    }
    if (customNote) {
      para3Parts.push(customNote);
    }
    if (includeMetrics && intensity === "strict" && para3Parts.length === 0) {
      para3Parts.push(
        `Across my last two teams, I've found the biggest wins come from pairing ${job.keySignals[0].toLowerCase()} with clear measurement from day one.`
      );
    }

    const close =
      intensity === "strict"
        ? `If ${job.team} is looking for a builder who cares equally about architecture and quiet product polish, I'd enjoy talking.`
        : `If this overlaps with what ${job.team} is tackling this half, I'd love to set up a short conversation whenever your week opens up.`;

    const sections = [
      `Hi ${firstName},`,
      para1,
      para2,
      ...(para3Parts.length > 0 ? [para3Parts.join(" ")] : []),
      close,
      "Warmly,\nAlex Rivera",
    ];

    return sections.join("\n\n");
  }

  // Crisp Operator profile (Default) — direct, tight, zero-fluff cadence
  let opener = "";
  if (template.id === "tpl-warm-referral") {
    opener = `${referralLine} I took a close look at ${job.role} on ${job.team}—the problem space maps directly to the work I've owned over the last three years.`;
  } else if (template.id === "tpl-product-story") {
    opener = `${job.productObservation} That engineering bar is why I'm applying for ${job.role} on ${job.company}'s ${job.team} team.`;
  } else if (template.kind === "example") {
    opener = `Most teams treat ${job.keySignals[0].toLowerCase()} as a late-stage polish pass. ${job.company} treats it as core product architecture—which is why I'm writing about ${job.role} on ${job.team}.`;
  } else {
    const refPrefix =
      includeReferral && job.referralContext ? `${job.referralContext} ` : "";
    opener = `${refPrefix}I'm writing about the ${job.role} role on ${job.company}'s ${job.team} team.${includeProductHook ? ` ${job.productObservation}` : ""}`;
  }

  const proofParagraph =
    intensity === "strict" && ultraConcise
      ? job.proofAngle
      : `${job.proofAngle}${includeSystems ? ` Under the hood, ${job.technicalDepth.charAt(0).toLowerCase()}${job.technicalDepth.slice(1)}` : ""}`;

  const extraParagraphs: string[] = [];
  if (!includeSystems && !ultraConcise) {
    extraParagraphs.push(job.technicalDepth);
  }
  if (customNote) {
    extraParagraphs.push(customNote);
  }

  const closing =
    intensity === "strict"
      ? `I'd value 20 minutes to compare notes on ${job.team}'s roadmap and where I can add leverage immediately.`
      : `I'd appreciate the chance to talk through what ${job.team} is prioritizing this quarter and share how my work translates directly.`;

  const blocks = [
    `Hi ${firstName},`,
    opener.trim(),
    proofParagraph.trim(),
    ...extraParagraphs,
    closing,
    "Best,\nAlex Rivera",
  ];

  return blocks.join("\n\n");
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function countSentences(text: string): number {
  const cleaned = text
    .replace(/^Hi [^,\n]+,/gm, "")
    .replace(/(Best|Warmly|Thanks),?\s*\n+[^\n]+$/gm, "")
    .trim();
  if (!cleaned) return 0;
  const parts = cleaned
    .split(/[.!?]+(?:\s|$)|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.split(/\s+/).length >= 3);
  return Math.max(parts.length, 1);
}

export function computeAvgSentenceWords(text: string): number {
  const words = countWords(text);
  if (words === 0) return 0;
  const sentences = countSentences(text);
  return Number((words / Math.max(sentences, 1)).toFixed(1));
}

export function formatReadTime(wordCount: number): string {
  if (wordCount === 0) return "0s";
  const totalSeconds = Math.max(10, Math.round((wordCount / 220) * 60));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function detectCliches(text: string, avoidedCliches: string[]): string[] {
  const lower = text.toLowerCase();
  return avoidedCliches.filter((phrase) => {
    const normalized = phrase.trim().toLowerCase();
    if (!normalized) return false;
    return lower.includes(normalized);
  });
}

export function scrubClichesFromText(
  text: string,
  avoidedCliches: string[]
): string {
  const replacements: Record<string, string> = {
    delve: "dig",
    "thrilled to apply": "writing to apply",
    synergy: "alignment",
    "passionate about": "focused on",
    "fast-paced environment": "high-velocity team",
    "hit the ground running": "contribute immediately",
    "leverage my skillset": "apply my background",
    rockstar: "engineer",
    unparalleled: "rare",
    tapestry: "mix",
    "dynamic team": "focused team",
    "esteemed organization": "team",
    "results-driven": "outcome-focused",
    "self-starter": "autonomous builder",
    "proven track record": "shipped history",
    ninja: "specialist",
  };

  let output = text;
  for (const cliche of avoidedCliches) {
    const key = cliche.toLowerCase();
    const replacement = replacements[key] ?? "";
    const escaped = cliche.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    output = output.replace(regex, replacement);
  }
  return output.replace(/\s{2,}/g, " ").replace(/ \./g, ".");
}

export function analyzeVoiceAndDraft(
  samples: WritingSample[],
  profile: StyleProfilePreset,
  intensity: StyleIntensity,
  draftText: string,
  avoidedCliches: string[]
): VoiceAnalysis {
  const activeSamples = samples.filter((s) => s.active);
  const corpusWordCount = activeSamples.reduce((acc, s) => acc + s.wordCount, 0);

  const corpusAvgSentenceWords =
    activeSamples.length > 0
      ? Number(
          (
            activeSamples.reduce((acc, s) => acc + s.avgSentenceWords, 0) /
            activeSamples.length
          ).toFixed(1)
        )
      : profile.targetSentenceLength;

  const sampleDirectness =
    activeSamples.length > 0
      ? Math.round(
          activeSamples.reduce((acc, s) => acc + s.directnessScore, 0) /
            activeSamples.length
        )
      : profile.directnessBase;

  const intensityWeight =
    intensity === "strict" ? 0.72 : intensity === "balanced" ? 0.52 : 0.32;

  const toneDirectness = Math.min(
    99,
    Math.max(
      60,
      Math.round(
        sampleDirectness * intensityWeight +
          profile.directnessBase * (1 - intensityWeight)
      )
    )
  );

  const wordCount = countWords(draftText);
  const sentenceCount = countSentences(draftText);
  const draftAvgSentenceWords = computeAvgSentenceWords(draftText);
  const detectedCliches = detectCliches(draftText, avoidedCliches);

  // Voice match blends sentence-length alignment, cliché avoidance, active corpus coverage, and intensity
  const targetSentence =
    corpusAvgSentenceWords * 0.6 + profile.targetSentenceLength * 0.4;
  const sentenceDelta = Math.abs(draftAvgSentenceWords - targetSentence);
  const rhythmPenalty = Math.min(18, Math.round(sentenceDelta * 1.4));
  const clichePenalty = detectedCliches.length * 7;
  const corpusBonus = Math.min(4, activeSamples.length);
  const intensityBonus =
    intensity === "strict" ? 4 : intensity === "balanced" ? 2 : -1;

  const rawMatch =
    wordCount < 20
      ? 0
      : 94 + corpusBonus + intensityBonus - rhythmPenalty - clichePenalty;

  const voiceMatchPct = Math.max(48, Math.min(99, rawMatch));

  const mergedPatterns = Array.from(
    new Set([
      ...profile.signaturePatterns,
      ...activeSamples.flatMap((s) => s.detectedPatterns),
    ])
  ).slice(0, 6);

  return {
    voiceMatchPct,
    toneDirectness,
    toneLabel: profile.toneLabel,
    corpusAvgSentenceWords,
    draftAvgSentenceWords,
    cadenceLabel: profile.cadenceLabel,
    activeSampleCount: activeSamples.length,
    totalSampleCount: samples.length,
    corpusWordCount,
    signaturePatterns: mergedPatterns,
    detectedCliches,
    wordCount,
    sentenceCount,
    readTimeLabel: formatReadTime(wordCount),
  };
}
