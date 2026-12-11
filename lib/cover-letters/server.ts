import "server-only";

import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateStructuredJson } from "@/lib/ai/openrouter";
import { mapApplicationPromptRow } from "@/lib/applications/browser-prompt";
import { normalizeApplicationProfile } from "@/lib/applications/prompt-template";
import {
  DEFAULT_APPLICATION_PROFILE,
  type BrowserPromptResumeOption,
  type BrowserPromptTargetOption,
} from "@/lib/applications/types";
import { isOpenRouterConfigured } from "@/lib/env";
import { buildResumeExportFilename } from "@/lib/resumes/exporter";
import {
  buildSafeStoragePath,
  extractTextFromDocumentBuffer,
  validateUploadedDocumentFile,
} from "@/lib/resumes/parser";
import { formatShortDate, mapResumeVariantRow } from "@/lib/resumes/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  INITIAL_SAVED_DRAFTS,
  INITIAL_TEMPLATES,
  INITIAL_WRITING_SAMPLES,
  TARGET_JOBS,
} from "./data";
import {
  computeAvgSentenceWords,
  computeEditDistanceRatio,
  countWords,
} from "./engine";
import {
  styleDiffRuleAiSchema,
  templateExtractAiSchema,
  voiceDnaAiSchema,
} from "./schemas";
import type {
  CoverLetterTemplate,
  CoverLetterVersion,
  CoverLettersWorkspaceData,
  DraftStatus,
  GroundingMeta,
  LearnedVoiceRule,
  RemoteStatus,
  SampleSourceType,
  SavedDraft,
  StyleIntensity,
  StyleProfileId,
  TargetJob,
  TemplateKind,
  VoiceDna,
  WritingSample,
} from "./types";

export function computeCoverLetterHash(content: string): string {
  return crypto
    .createHash("sha256")
    .update(content.trim())
    .digest("hex")
    .slice(0, 32);
}

export function normalizeStyleProfileId(raw: unknown): StyleProfileId {
  if (
    raw === "crisp-operator" ||
    raw === "warm-craftsman" ||
    raw === "executive-brief"
  ) {
    return raw;
  }
  if (raw === "technical-memo") return "executive-brief";
  return "crisp-operator";
}

export function mapCoverLetterRow(
  row: Record<string, unknown>,
  timeZone?: string
): SavedDraft {
  return {
    id: String(row.id),
    title: String(row.title ?? "Untitled Cover Letter"),
    jobId: String(
      row.opportunity_id ?? row.discovered_job_id ?? "__custom__"
    ),
    opportunityId: (row.opportunity_id as string | null) ?? null,
    discoveredJobId: (row.discovered_job_id as string | null) ?? null,
    resumeVariantId: (row.resume_variant_id as string | null) ?? null,
    company: String(row.company ?? ""),
    role: String(row.role ?? ""),
    hiringManager: String(row.hiring_manager ?? "Hiring Team"),
    templateId: String(row.template_id ?? ""),
    templateName: String(row.template_name ?? ""),
    styleProfileId: normalizeStyleProfileId(row.style_profile_id),
    intensity: (row.intensity as StyleIntensity) ?? "balanced",
    emphasisIds: Array.isArray(row.emphasis_ids)
      ? row.emphasis_ids.map(String)
      : [],
    customPoints: String(row.custom_points ?? ""),
    originalAiContent: (row.original_ai_content as string | null) ?? null,
    content: String(row.content ?? ""),
    voiceMatchPct: Number(row.voice_match_pct ?? 0),
    wordCount: Number(row.word_count ?? countWords(String(row.content ?? ""))),
    savedAt: formatShortDate(row.updated_at as string | null, timeZone),
    status: (row.status as DraftStatus) ?? "Polishing",
    versionNumber: Number(row.version_number ?? 1),
    groundingMeta: (row.grounding_meta as GroundingMeta | null) ?? undefined,
  };
}

export function mapCoverLetterVersionRow(
  row: Record<string, unknown>,
  timeZone?: string
): CoverLetterVersion {
  return {
    id: String(row.id),
    coverLetterId: String(row.cover_letter_id),
    versionNumber: Number(row.version_number ?? 1),
    sourceKind:
      (row.source_kind as CoverLetterVersion["sourceKind"]) ?? "manual",
    content: String(row.content ?? ""),
    wordCount: Number(row.word_count ?? 0),
    voiceMatchPct: Number(row.voice_match_pct ?? 0),
    createdAt: formatShortDate(row.created_at as string | null, timeZone),
  };
}

export function mapTemplateRow(
  row: Record<string, unknown>,
  timeZone?: string
): CoverLetterTemplate {
  return {
    id: String(row.id),
    name: String(row.name ?? "Untitled Template"),
    kind: (row.kind as TemplateKind) ?? "template",
    description: String(row.description ?? ""),
    structure: Array.isArray(row.structure) ? row.structure.map(String) : [],
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    outcomeBadge: (row.outcome_badge as string | null) ?? undefined,
    wordTarget: String(row.word_target ?? "180–230 words"),
    useCount: Number(row.use_count ?? 0),
    updatedAt: row.is_system_seed
      ? "System Seed"
      : formatShortDate(row.updated_at as string | null, timeZone),
    body: String(row.body ?? ""),
    isSystemSeed: Boolean(row.is_system_seed),
    sourceFileName: (row.source_file_name as string | null) ?? null,
  };
}

export function mapWritingSampleRow(
  row: Record<string, unknown>,
  timeZone?: string
): WritingSample {
  const fullText = String(row.full_text ?? "");
  return {
    id: String(row.id),
    title: String(row.title ?? "Writing Sample"),
    sourceType: (row.source_type as SampleSourceType) ?? "Cover Letter",
    active: Boolean(row.active),
    addedAt: formatShortDate(row.created_at as string | null, timeZone),
    excerpt:
      String(row.excerpt ?? "").trim() ||
      (fullText.length > 150 ? `${fullText.slice(0, 150)}...` : fullText),
    fullText,
    avgSentenceWords: Number(
      row.avg_sentence_words ?? computeAvgSentenceWords(fullText)
    ),
    directnessScore: Number(row.directness_score ?? 85),
    wordCount: Number(row.word_count ?? countWords(fullText)),
    detectedPatterns: Array.isArray(row.detected_patterns)
      ? row.detected_patterns.map(String)
      : [],
    voiceDna: (row.voice_dna as VoiceDna | null) ?? undefined,
    dnaExtractedAt: (row.dna_extracted_at as string | null) ?? null,
    sourceFileName: (row.source_file_name as string | null) ?? null,
  };
}

export function mapVoiceRuleRow(
  row: Record<string, unknown>
): LearnedVoiceRule {
  return {
    id: String(row.id),
    summary: String(row.summary ?? ""),
    sentiment: row.sentiment === "negative" ? "negative" : "positive",
    sourceLabel: String(row.source_label ?? "Edit Learning"),
    origin: String(row.origin ?? "draft_edit"),
    evidenceCount: Number(row.evidence_count ?? 1),
    active: Boolean(row.active),
  };
}

export async function extractVoiceDnaFromText(
  fullText: string,
  userId?: string | null
): Promise<{
  directnessScore: number;
  detectedPatterns: string[];
  voiceDna: VoiceDna;
  aiUsed: boolean;
}> {
  const avgLen = computeAvgSentenceWords(fullText);
  const heuristicDirectness = Math.min(
    96,
    Math.max(68, Math.round(104 - avgLen * 1.1))
  );

  if (!isOpenRouterConfigured()) {
    return {
      directnessScore: heuristicDirectness,
      detectedPatterns: [
        avgLen <= 15 ? "Crisp declarative rhythm" : "Measured conversational flow",
        "Authentic candidate phrasing",
      ],
      voiceDna: {
        toneSummary: "Extracted heuristically (configure OPENROUTER_API_KEY for full Voice DNA).",
        sentenceRhythm: `~${avgLen} words per sentence`,
      },
      aiUsed: false,
    };
  }

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      feature: "cover_letter_voice_dna",
      userId,
      zdr: true,
      maxOutputTokens: 4096,
      schema: voiceDnaAiSchema,
      schemaName: "WritingSampleVoiceDna",
      system:
        "Analyze the candidate's real writing sample and extract concrete, actionable Voice DNA characteristics so an AI ghostwriter can mirror their authentic cadence without clichés.",
      prompt: `WRITING SAMPLE:\n${fullText.slice(0, 12000)}`,
    });

    return {
      directnessScore: Math.round(object.directnessScore),
      detectedPatterns: object.detectedPatterns.slice(0, 5),
      voiceDna: {
        toneSummary: object.toneSummary,
        signatureOpeners: object.signatureOpeners,
        signoffStyle: object.signoffStyle,
        sentenceRhythm: object.sentenceRhythm,
        preferredTransitions: object.preferredTransitions,
        vocabularyNotes: object.vocabularyNotes,
      },
      aiUsed: true,
    };
  } catch {
    return {
      directnessScore: heuristicDirectness,
      detectedPatterns: ["Direct opening", "Concrete phrasing"],
      voiceDna: {
        sentenceRhythm: `~${avgLen} words per sentence`,
      },
      aiUsed: false,
    };
  }
}

export async function uploadAndParseCoverLetterDocument(params: {
  supabase: SupabaseClient;
  userId: string;
  file: File;
  target: "template" | "sample";
}) {
  const { supabase, userId, file, target } = params;
  const { ext, mimeType, safeFileName } = validateUploadedDocumentFile(file);
  const uploadId = crypto.randomUUID();
  const folder = target === "template" ? `templates-${uploadId}` : `samples-${uploadId}`;
  const { storagePath } = buildSafeStoragePath(userId, folder, safeFileName);

  const buffer = Buffer.from(await file.arrayBuffer());
  const { text } = await extractTextFromDocumentBuffer(buffer, ext);

  let uploadedPath: string | null = storagePath;
  const warnings: string[] = [];

  const { error: uploadError } = await supabase.storage
    .from("document-uploads")
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: true,
    });

  if (uploadError) {
    uploadedPath = null;
    warnings.push(
      `Could not store file in document-uploads (${uploadError.message}); text was still extracted.`
    );
  }

  const derivedTitle = safeFileName
    .replace(/\.(pdf|docx|md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

  if (target === "sample") {
    const dna = await extractVoiceDnaFromText(text, userId);
    return {
      target,
      storagePath: uploadedPath,
      fileName: safeFileName,
      title: derivedTitle,
      fullText: text,
      wordCount: countWords(text),
      avgSentenceWords: computeAvgSentenceWords(text),
      directnessScore: dna.directnessScore,
      detectedPatterns: dna.detectedPatterns,
      voiceDna: dna.voiceDna,
      aiUsed: dna.aiUsed,
      warnings,
    };
  }

  // Template extraction
  let description = `Imported from ${safeFileName}`;
  let structure = ["Opening Hook", "Relevant Proof", "Why This Team", "Close"];
  let tags = ["imported"];
  let wordTarget = `${Math.max(120, countWords(text) - 30)}–${countWords(text) + 30} words`;
  let aiUsed = false;

  if (isOpenRouterConfigured()) {
    try {
      const { object } = await generateStructuredJson({
        tier: "fast",
        feature: "cover_letter_template_parse",
        userId,
        zdr: true,
        maxOutputTokens: 4096,
        schema: templateExtractAiSchema,
        schemaName: "TemplateMetadata",
        system:
          "Infer concise template metadata (description, 3-5 structural beats, tags, word target) from an uploaded cover letter template or winning example.",
        prompt: `FILE: ${safeFileName}\n\nCONTENT:\n${text.slice(0, 8000)}`,
      });
      if (object.description) description = object.description;
      if (object.structure.length > 0) structure = object.structure;
      if (object.tags.length > 0) tags = object.tags;
      if (object.wordTarget) wordTarget = object.wordTarget;
      aiUsed = true;
    } catch {
      // keep defaults
    }
  }

  return {
    target,
    storagePath: uploadedPath,
    fileName: safeFileName,
    title: derivedTitle,
    fullText: text,
    description,
    structure,
    tags,
    wordTarget,
    aiUsed,
    warnings,
  };
}

/**
 * Edit-to-Learn Voice Style Diff Analyzer:
 * When the user meaningfully edits an AI-generated cover letter (>12% diff),
 * extracts a concise rule into `agent_memory_rules(category='outbound_voice')`.
 */
export async function maybeLearnVoiceRuleFromEdit(params: {
  supabase: SupabaseClient;
  userId: string;
  coverLetterId: string;
  originalAiContent: string;
  finalContent: string;
}): Promise<{ learned: boolean; summary?: string }> {
  const { supabase, userId, coverLetterId, originalAiContent, finalContent } =
    params;

  const ratio = computeEditDistanceRatio(originalAiContent, finalContent);
  if (ratio < 0.12 || !isOpenRouterConfigured()) {
    return { learned: false };
  }

  try {
    const { object } = await generateStructuredJson({
      tier: "fast",
      feature: "cover_letter_style_diff",
      userId,
      zdr: true,
      maxOutputTokens: 4096,
      schema: styleDiffRuleAiSchema,
      schemaName: "VoiceStyleDiffRule",
      system:
        "Compare the original AI cover letter draft against the user's edited version. If the user made a clear, reusable stylistic preference change (tone, opener, length, sign-off, phrasing to avoid/prefer), summarize it in 1 crisp imperative rule (<120 chars). Ignore job-specific factual changes.",
      prompt: `ORIGINAL AI DRAFT:\n${originalAiContent.slice(0, 4000)}\n\nUSER EDITED VERSION:\n${finalContent.slice(0, 4000)}`,
    });

    if (!object.shouldLearn || !object.summary.trim()) {
      return { learned: false };
    }

    await Promise.all([
      supabase.from("agent_memory_rules").insert({
        user_id: userId,
        category: "outbound_voice",
        sentiment: object.sentiment,
        summary: object.summary.trim().slice(0, 200),
        source_label: "Cover Letter Edit",
        origin: "draft_edit",
        evidence_count: 1,
        active: true,
      }),
      supabase
        .from("cover_letters")
        .update({
          edit_distance_ratio: ratio,
          style_diff_analyzed: true,
        })
        .eq("id", coverLetterId)
        .eq("user_id", userId),
    ]);

    return { learned: true, summary: object.summary.trim() };
  } catch {
    return { learned: false };
  }
}

export async function loadCoverLettersWorkspaceData(): Promise<CoverLettersWorkspaceData> {
  const openRouterConfigured = isOpenRouterConfigured();
  const supabase = await tryCreateServerSupabaseClient();

  if (!supabase) {
    return {
      configured: false,
      authenticated: false,
      openRouterConfigured,
      candidateName: "Candidate Name",
      candidateEmail: "you@example.com",
      candidateLocation: "Dallas, TX (US Remote)",
      candidateTimezone: "America/Chicago",
      applicationProfile: DEFAULT_APPLICATION_PROFILE,
      avoidPhrases: [
        "delve",
        "thrilled to apply",
        "synergy",
        "passionate about",
        "hit the ground running",
      ],
      defaultIntensity: "balanced",
      drafts: INITIAL_SAVED_DRAFTS,
      templates: INITIAL_TEMPLATES,
      samples: INITIAL_WRITING_SAMPLES,
      voiceRules: [],
      targetJobs: TARGET_JOBS,
      resumeOptions: [],
      promptTargets: [],
      applicationPrompts: [],
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      configured: true,
      authenticated: false,
      openRouterConfigured,
      candidateName: "",
      candidateEmail: "",
      candidateLocation: "",
      candidateTimezone: "America/Chicago",
      applicationProfile: DEFAULT_APPLICATION_PROFILE,
      avoidPhrases: [],
      defaultIntensity: "balanced",
      drafts: [],
      templates: [],
      samples: [],
      voiceRules: [],
      targetJobs: [],
      resumeOptions: [],
      promptTargets: [],
      applicationPrompts: [],
    };
  }

  const [
    profileRes,
    configRes,
    draftsRes,
    templatesRes,
    samplesRes,
    voiceRulesRes,
    oppsRes,
    inboxJobsRes,
    resumesRes,
    promptsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase
      .from("search_configs")
      .select("avoid_phrases, mirroring_intensity")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("cover_letters")
      .select("*")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(60),
    supabase
      .from("cover_letter_templates")
      .select("*")
      .or(`user_id.is.null,user_id.eq.${user.id}`)
      .order("is_system_seed", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("writing_samples")
      .select("*")
      .eq("user_id", user.id)
      .order("active", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("agent_memory_rules")
      .select("*")
      .eq("user_id", user.id)
      .eq("category", "outbound_voice")
      .order("active", { ascending: false })
      .order("evidence_count", { ascending: false })
      .limit(30),
    supabase
      .from("opportunities")
      .select("*")
      .eq("user_id", user.id)
      .order("priority_score", { ascending: false })
      .order("updated_at", { ascending: false })
      .limit(40),
    supabase
      .from("discovered_jobs")
      .select("*")
      .eq("user_id", user.id)
      .eq("status", "inbox")
      .eq("is_expired", false)
      .order("priority_score", { ascending: false })
      .limit(20),
    supabase
      .from("resume_variants")
      .select("*")
      .eq("user_id", user.id)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("application_prompts")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const profileRow = (profileRes.data as Record<string, unknown> | null) ?? {};
  const configRow = (configRes.data as Record<string, unknown> | null) ?? {};
  const timeZone = String(profileRow.timezone ?? "America/Chicago");
  const candidateName = String(
    profileRow.full_name || user.user_metadata?.full_name || ""
  );
  const candidateEmail = String(profileRow.reply_to_email || user.email || "");
  const candidateLocation = String(profileRow.location ?? "");
  const applicationProfile = normalizeApplicationProfile(
    profileRow.application_profile as Record<string, unknown> | null
  );

  // Hydrate company_profiles hooks for opportunity domains
  const oppRows = (oppsRes.data ?? []) as Array<Record<string, unknown>>;
  const inboxRows = (inboxJobsRes.data ?? []) as Array<Record<string, unknown>>;
  const domains = Array.from(
    new Set(
      [...oppRows, ...inboxRows]
        .map((r) => String(r.company_domain ?? "").trim())
        .filter(Boolean)
    )
  );

  const hooksByDomain = new Map<string, string[]>();
  if (domains.length > 0) {
    const { data: profiles } = await supabase
      .from("company_profiles")
      .select("company_domain, outreach_hooks")
      .in("company_domain", domains);
    for (const cp of profiles ?? []) {
      const dom = String((cp as Record<string, unknown>).company_domain ?? "");
      const rawHooks = (cp as Record<string, unknown>).outreach_hooks;
      if (dom && Array.isArray(rawHooks)) {
        hooksByDomain.set(
          dom,
          rawHooks
            .map((h) =>
              typeof h === "string"
                ? h
                : typeof h === "object" && h !== null
                  ? String(
                      (h as { hook?: string; summary?: string; title?: string })
                        .hook ??
                        (h as { summary?: string }).summary ??
                        (h as { title?: string }).title ??
                        ""
                    )
                  : ""
            )
            .filter(Boolean)
            .slice(0, 4)
        );
      }
    }
  }

  const resumes = (resumesRes.data ?? []).map((r) =>
    mapResumeVariantRow(r as Record<string, unknown>, timeZone)
  );
  const resumeById = new Map(resumes.map((r) => [r.id, r]));
  const defaultResume = resumes.find((r) => r.isDefault) ?? resumes[0] ?? null;

  const resumeOptions: BrowserPromptResumeOption[] = resumes.map((r) => ({
    id: r.id,
    name: r.name,
    version: r.version,
    archetype: r.archetype,
    isDefault: Boolean(r.isDefault),
    exportFilename: buildResumeExportFilename(r, "docx"),
  }));

  const targetJobs: TargetJob[] = [
    ...oppRows.map((opp) => {
      const domain = String(opp.company_domain ?? "");
      const hooks = hooksByDomain.get(domain) ?? [];
      const linkedResumeId =
        (opp.tailored_resume_id as string | null) ??
        (opp.resume_variant_id as string | null) ??
        defaultResume?.id ??
        null;
      const linkedResume = linkedResumeId
        ? resumeById.get(linkedResumeId)
        : defaultResume;

      return {
        id: String(opp.id),
        opportunityId: String(opp.id),
        discoveredJobId: (opp.discovered_job_id as string | null) ?? null,
        company: String(opp.company ?? ""),
        companyDomain: domain,
        role: String(opp.role ?? ""),
        team: "Executive Office",
        location: String(opp.location ?? "Remote"),
        remoteStatus: (opp.remote_status as RemoteStatus) ?? "Remote",
        hiringManager: "Hiring Team",
        matchScore: Number(opp.priority_score ?? opp.fit_score ?? 85),
        fitScore: Number(opp.fit_score ?? 0),
        conversionScore: Number(opp.conversion_score ?? 0),
        resumeVariant: linkedResume?.name ?? "Default Resume",
        resumeVariantId: linkedResume?.id ?? null,
        keySignals: Array.isArray(opp.tags) ? opp.tags.map(String).slice(0, 5) : [],
        productObservation: hooks[0] ?? "",
        proofAngle: linkedResume?.summary ?? "",
        technicalDepth: linkedResume?.highlights.join(" ") ?? "",
        referralContext: (opp.connection_summary as string | null) ?? undefined,
        outreachHooks: hooks,
        connectionTier:
          (opp.best_connection_tier as TargetJob["connectionTier"]) ?? "cold",
        connectionSummary: (opp.connection_summary as string | null) ?? null,
        applyUrl: String(opp.job_url ?? ""),
        stage: String(opp.stage ?? "Saved"),
      };
    }),
    ...inboxRows.map((job) => {
      const domain = String(job.company_domain ?? "");
      const hooks = hooksByDomain.get(domain) ?? [];
      const linkedResumeId =
        (job.recommended_resume_variant_id as string | null) ??
        defaultResume?.id ??
        null;
      const linkedResume = linkedResumeId
        ? resumeById.get(linkedResumeId)
        : defaultResume;

      return {
        id: String(job.id),
        opportunityId: null,
        discoveredJobId: String(job.id),
        company: String(job.company ?? ""),
        companyDomain: domain,
        role: String(job.title ?? ""),
        team: "Executive Office",
        location: String(job.location ?? "Remote"),
        remoteStatus: (job.remote_status as RemoteStatus) ?? "Remote",
        hiringManager: "Hiring Team",
        matchScore: Number(job.priority_score ?? job.fit_score ?? 80),
        fitScore: Number(job.fit_score ?? 0),
        conversionScore: Number(job.conversion_score ?? 0),
        resumeVariant: linkedResume?.name ?? "Default Resume",
        resumeVariantId: linkedResume?.id ?? null,
        keySignals: Array.isArray(job.skills)
          ? job.skills.map(String).slice(0, 5)
          : [],
        productObservation: hooks[0] ?? String(job.agent_summary ?? ""),
        proofAngle: linkedResume?.summary ?? "",
        technicalDepth: linkedResume?.highlights.join(" ") ?? "",
        outreachHooks: hooks,
        connectionTier:
          (job.best_connection_tier as TargetJob["connectionTier"]) ?? "cold",
        connectionSummary: (job.connection_summary as string | null) ?? null,
        description: String(job.description ?? ""),
        applyUrl: String(job.apply_url ?? job.canonical_url ?? ""),
        stage: "Inbox",
      };
    }),
  ];

  const promptTargets: BrowserPromptTargetOption[] = [
    ...oppRows.map((opp) => ({
      id: String(opp.id),
      opportunityId: String(opp.id),
      discoveredJobId: (opp.discovered_job_id as string | null) ?? null,
      company: String(opp.company ?? ""),
      role: String(opp.role ?? ""),
      stage: String(opp.stage ?? "Saved"),
      sourceUrl: String(opp.job_url ?? ""),
      resumeVariantId:
        (opp.tailored_resume_id as string | null) ??
        (opp.resume_variant_id as string | null) ??
        defaultResume?.id ??
        null,
      salaryMinUsd: (opp.salary_min_usd as number | null) ?? null,
      salaryMaxUsd: (opp.salary_max_usd as number | null) ?? null,
    })),
    ...inboxRows.map((job) => ({
      id: String(job.id),
      opportunityId: null,
      discoveredJobId: String(job.id),
      company: String(job.company ?? ""),
      role: String(job.title ?? ""),
      stage: "Inbox",
      sourceUrl: String(job.apply_url ?? job.canonical_url ?? ""),
      resumeVariantId:
        (job.recommended_resume_variant_id as string | null) ??
        defaultResume?.id ??
        null,
      salaryMinUsd: (job.salary_min_usd as number | null) ?? null,
      salaryMaxUsd: (job.salary_max_usd as number | null) ?? null,
    })),
  ];

  const avoidPhrases = Array.isArray(configRow.avoid_phrases)
    ? configRow.avoid_phrases.map(String)
    : [
        "delve",
        "thrilled to apply",
        "synergy",
        "passionate about",
        "hit the ground running",
      ];

  const intensityRaw = configRow.mirroring_intensity;
  const defaultIntensity: StyleIntensity =
    intensityRaw === "subtle" || intensityRaw === "strict"
      ? intensityRaw
      : "balanced";

  return {
    configured: true,
    authenticated: true,
    openRouterConfigured,
    candidateName,
    candidateEmail,
    candidateLocation,
    candidateTimezone: timeZone,
    applicationProfile,
    avoidPhrases,
    defaultIntensity,
    drafts: (draftsRes.data ?? []).map((row) =>
      mapCoverLetterRow(row as Record<string, unknown>, timeZone)
    ),
    templates:
      (templatesRes.data ?? []).length > 0
        ? (templatesRes.data ?? []).map((row) =>
            mapTemplateRow(row as Record<string, unknown>, timeZone)
          )
        : INITIAL_TEMPLATES,
    samples: (samplesRes.data ?? []).map((row) =>
      mapWritingSampleRow(row as Record<string, unknown>, timeZone)
    ),
    voiceRules: (voiceRulesRes.data ?? []).map((row) =>
      mapVoiceRuleRow(row as Record<string, unknown>)
    ),
    targetJobs,
    resumeOptions,
    promptTargets,
    applicationPrompts: (promptsRes.data ?? []).map((row) =>
      mapApplicationPromptRow(row as Record<string, unknown>)
    ),
  };
}
