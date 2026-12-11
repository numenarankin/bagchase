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
  candidateName?: string;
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

  if (profileId === "executive-brief" || profileId === "technical-memo") {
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
 * Deterministic fallback cover letter generator used ONLY when OpenRouter
 * streaming is unavailable (e.g. before `.env.local` keys are populated).
 */
export function generateCoverLetter({
  job,
  template,
  profile,
  intensity,
  emphasisIds,
  customPoints,
  candidateName = "Your Name",
}: GenerateDraftParams): string {
  const firstName = getFirstName(job.hiringManager || "Hiring Team");
  const signOffName = candidateName.trim() || "Your Name";
  const includeHook = emphasisIds.includes("company-hook");
  const includeAffinity = emphasisIds.includes("warm-affinity");
  const ultraConcise = emphasisIds.includes("ultra-concise");

  const hookLine =
    job.outreachHooks?.[0] ||
    job.productObservation ||
    `I have been following ${job.company}'s growth and was excited to see the ${job.role} opening.`;
  const affinityLine =
    job.connectionSummary ||
    job.referralContext ||
    `I was excited to come across the ${job.role} role at ${job.company}.`;
  const customNote = formatCustomPoints(customPoints, profile.id);

  if (/\{\{[a-z_]+\}\}/.test(template.body)) {
    const hydrated = template.body
      .replaceAll("{{hiring_manager}}", firstName)
      .replaceAll("{{company}}", job.company)
      .replaceAll("{{role}}", job.role)
      .replaceAll("{{team}}", job.team || "Leadership")
      .replaceAll("{{company_hook}}", hookLine)
      .replaceAll("{{affinity_hook}}", affinityLine)
      .replaceAll("{{proof_paragraph}}", job.proofAngle)
      .replaceAll("{{candidate_name}}", signOffName);

    return customNote ? `${hydrated.trim()}\n\n${customNote}` : hydrated.trim();
  }

  if (profile.id === "executive-brief" || profile.id === "technical-memo") {
    const bullets = [
      `• Executive leverage: ${job.proofAngle}`,
      ...(!ultraConcise ? [`• Operational scope: ${job.technicalDepth}`] : []),
      ...(customNote ? [customNote] : []),
    ];
    return `Hi ${firstName},\n\n${includeAffinity ? `${affinityLine} ` : ""}Reaching out regarding the ${job.role} role at ${job.company}.${includeHook ? ` ${hookLine}` : ""}\n\nRelevant highlights:\n${bullets.join("\n")}\n\nI would welcome 15 minutes to discuss how I can help your leadership team stay focused on highest-leverage priorities.\n\nBest,\n${signOffName}`;
  }

  const greeting = profile.id === "warm-craftsman" ? `Hi ${firstName},` : `Dear ${firstName},`;
  const closing =
    profile.id === "warm-craftsman"
      ? `Warmly,\n${signOffName}`
      : `Best regards,\n${signOffName}`;

  const paragraphs = [
    greeting,
    `${includeAffinity ? `${affinityLine} ` : ""}${includeHook ? hookLine : `I'm writing regarding the ${job.role} position at ${job.company}.`}`.trim(),
    job.proofAngle,
    ...(!ultraConcise && intensity !== "strict" ? [job.technicalDepth] : []),
    ...(customNote ? [customNote] : []),
    `I would welcome the opportunity to discuss how my background can support ${job.company}'s leadership team from day one.`,
    closing,
  ].filter(Boolean);

  return paragraphs.join("\n\n");
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function countSentences(text: string): number {
  const cleaned = text
    .replace(/^(Hi|Hello|Dear)\s+[^,\n]+,/gm, "")
    .replace(/(Best regards|Best|Warmly|Thanks|Sincerely),?\s*\n+[^\n]+$/gm, "")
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
    rockstar: "operator",
    unparalleled: "rare",
    tapestry: "mix",
    "dynamic team": "focused team",
    "esteemed organization": "organization",
    "results-driven": "outcome-focused",
    "self-starter": "proactive partner",
    "proven track record": "consistent history",
    ninja: "specialist",
  };

  let output = text;
  for (const cliche of avoidedCliches) {
    const key = cliche.toLowerCase().trim();
    if (!key) continue;
    const replacement = replacements[key] ?? "";
    const escaped = cliche.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "gi");
    output = output.replace(regex, replacement);
  }
  return output.replace(/ {2,}/g, " ").replace(/ \./g, ".");
}

/**
 * Computes normalized token-level edit distance ratio (0 = identical, 1 = completely rewritten)
 * used to decide when to run the Edit-to-Learn Voice Style Diff Analyzer.
 */
export function computeEditDistanceRatio(
  original: string,
  edited: string
): number {
  const a = original.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const b = edited.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0 || b.length === 0) return 1;

  const setA = new Set(a);
  const setB = new Set(b);
  let shared = 0;
  for (const token of setA) {
    if (setB.has(token)) shared++;
  }
  const unionSize = new Set([...setA, ...setB]).size;
  const jaccardDiff = unionSize > 0 ? 1 - shared / unionSize : 0;
  const lengthDiff = Math.abs(a.length - b.length) / Math.max(a.length, b.length);
  return Number(Math.min(1, jaccardDiff * 0.75 + lengthDiff * 0.25).toFixed(3));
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

  const voiceMatchPct = wordCount < 20 ? 0 : Math.max(48, Math.min(99, rawMatch));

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
