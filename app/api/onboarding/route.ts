import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  isComposioConfigured,
  isOpenRouterConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import {
  generateEmbedding,
  generateStructuredJson,
  toPgVectorLiteral,
} from "@/lib/ai/openrouter";
import {
  affiliationsStepSchema,
  applicationProfileStepSchema,
  buildDeterministicResumeParse,
  buildDeterministicRubric,
  completeStepSchema,
  DEFAULT_EA_DREAM_JOB_PROMPT,
  DEFAULT_RUBRIC,
  dreamJobRubricSchema,
  dreamJobStepSchema,
  extractResumeExperienceRows,
  gmailPreferencesStepSchema,
  normalizeCandidateAffiliations,
  normalizeOnboardingApplicationProfile,
  type DreamJobRubric,
  type ParsedResumeResult,
} from "@/components/onboarding/types";
import { parseLinkedInConnectionsCsv } from "@/components/onboarding/csv-parser";

const MAX_RESUME_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_CSV_BYTES = 15 * 1024 * 1024; // 15 MB

const openRouterRubricSchema = z.object({
  mustHaves: z.array(z.string()).min(1).max(8),
  idealTraits: z.array(z.string()).min(1).max(8),
  redFlags: z.array(z.string()).max(8),
  searchQueries: z.array(z.string()).min(1).max(6),
  targetTitles: z.array(z.string()).min(1).max(6),
});

const openRouterResumeSchema = z.object({
  candidateName: z.string().default(""),
  headline: z.string().default("Executive Assistant"),
  summary: z.string().default(""),
  skills: z.array(z.string()).max(25).default([]),
  highlights: z.array(z.string()).max(8).default([]),
  experience: z
    .array(
      z.object({
        company: z.string(),
        role: z.string(),
        years: z.string().default(""),
        bullets: z.array(z.string()).max(6).default([]),
      })
    )
    .max(10)
    .default([]),
  education: z
    .array(
      z.object({
        school: z.string(),
        degree: z.string().default(""),
        years: z.string().default(""),
      })
    )
    .max(6)
    .default([]),
  suggestedAffiliations: z
    .object({
      schools: z
        .array(
          z.object({
            name: z.string(),
            aliases: z.array(z.string()).default([]),
            degree: z.string().default(""),
            years: z.string().default(""),
          })
        )
        .default([]),
      pastEmployers: z
        .array(
          z.object({
            name: z.string(),
            aliases: z.array(z.string()).default([]),
            role: z.string().default(""),
            years: z.string().default(""),
          })
        )
        .default([]),
      cities: z.array(z.string()).default([]),
      communities: z.array(z.string()).default([]),
    })
    .default({
      schools: [],
      pastEmployers: [],
      cities: [],
      communities: [],
    }),
});

function setupRequiredResponse() {
  return NextResponse.json(
    {
      error:
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.",
      code: "SETUP_REQUIRED",
    },
    { status: 503 }
  );
}

async function extractTextFromUploadedResume(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<string> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (ext === "pdf" || mimeType === "application/pdf") {
    const { extractText } = await import("unpdf");
    const result = await extractText(new Uint8Array(buffer), {
      mergePages: true,
    });
    return result.text ?? "";
  }

  if (
    ext === "docx" ||
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const mammothModule = await import("mammoth");
    const mammoth = mammothModule.default ?? mammothModule;
    const result = await mammoth.extractRawText({ buffer });
    return result.value ?? "";
  }

  // .md, .txt, or plain text fallback
  return buffer.toString("utf-8");
}

function getSafeExtension(fileName: string, fallback = "txt"): string {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (["pdf", "docx", "md", "txt"].includes(ext)) return ext;
  return fallback;
}

async function handleResumeStep(
  supabase: NonNullable<Awaited<ReturnType<typeof tryCreateServerSupabaseClient>>>,
  userId: string,
  params: {
    file?: File | null;
    rawText?: string;
    name?: string;
  }
) {
  let rawText = (params.rawText ?? "").trim();
  let sourceStoragePath: string | null = null;
  let sourceFileName: string | null = null;
  let sourceMimeType: string | null = null;
  let storageWarning: string | null = null;

  if (params.file && params.file.size > 0) {
    if (params.file.size > MAX_RESUME_BYTES) {
      return NextResponse.json(
        { error: "Resume file exceeds the 10 MB limit." },
        { status: 400 }
      );
    }

    const ext = getSafeExtension(params.file.name, "");
    if (!ext) {
      return NextResponse.json(
        { error: "Supported resume formats are .pdf, .docx, .md, and .txt." },
        { status: 400 }
      );
    }

    const arrayBuffer = await params.file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    sourceFileName = params.file.name;
    sourceMimeType = params.file.type || "application/octet-stream";

    const storagePath = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error: uploadError } = await supabase.storage
      .from("resume-uploads")
      .upload(storagePath, buffer, {
        contentType: sourceMimeType,
        upsert: false,
      });

    if (uploadError) {
      storageWarning = uploadError.message;
    } else {
      sourceStoragePath = storagePath;
    }

    try {
      rawText = (
        await extractTextFromUploadedResume(
          buffer,
          params.file.name,
          sourceMimeType
        )
      ).trim();
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? `Could not extract text from ${params.file.name}: ${err.message}`
              : "Could not parse uploaded resume file. Try pasting the text instead.",
        },
        { status: 422 }
      );
    }
  } else if (rawText.length > 0) {
    // Store pasted resume text in `resume-uploads` as UTF-8 `.txt` snapshot (best effort)
    sourceFileName = "pasted-resume.txt";
    sourceMimeType = "text/plain";
    const storagePath = `${userId}/${crypto.randomUUID()}.txt`;
    const { error: uploadError } = await supabase.storage
      .from("resume-uploads")
      .upload(storagePath, Buffer.from(rawText, "utf-8"), {
        contentType: "text/plain",
        upsert: false,
      });
    if (uploadError) {
      storageWarning = uploadError.message;
    } else {
      sourceStoragePath = storagePath;
    }
  }

  if (rawText.length < 40) {
    return NextResponse.json(
      {
        error:
          "Please upload a readable resume file or paste at least a short resume (40+ characters).",
      },
      { status: 400 }
    );
  }

  let parsed: ParsedResumeResult = buildDeterministicResumeParse(rawText);
  let aiUsed = false;
  let aiWarning: string | null = null;

  if (isOpenRouterConfigured()) {
    try {
      const { object } = await generateStructuredJson({
        tier: "fast",
        zdr: true,
        userId,
        feature: "onboarding_resume_parse",
        schema: openRouterResumeSchema,
        schemaName: "ParsedResume",
        system:
          "You parse candidate resumes for an Agentic Job-Search CRM focused on Executive Assistant and operations roles. Extract strictly truthful facts directly from the resume text—never invent employers, dates, or schools. For suggestedAffiliations, include schools (with common aliases like SMU for Southern Methodist University), past employers (with company name, role, and years), cities, and communities mentioned.",
        prompt: `Parse this resume into structured JSON:\n\n${rawText.slice(0, 18000)}`,
        temperature: 0.1,
        maxOutputTokens: 6144,
      });
      parsed = {
        candidateName: object.candidateName,
        headline: object.headline || "Executive Assistant",
        summary: object.summary,
        skills: object.skills,
        highlights: object.highlights,
        experience: object.experience,
        education: object.education,
        suggestedAffiliations: object.suggestedAffiliations,
      };
      aiUsed = true;
    } catch {
      aiWarning =
        "AI resume extraction was temporarily unavailable — saved your resume with basic parsing. You can add past employers and schools below.";
    }
  }

  const variantName =
    params.name?.trim() ||
    (sourceFileName && sourceFileName !== "pasted-resume.txt"
      ? sourceFileName.replace(/\.[^.]+$/, "")
      : "Master EA Resume");

  const shortName =
    variantName.length > 26 ? `${variantName.slice(0, 23)}...` : variantName;

  const contentHash = crypto
    .createHash("sha256")
    .update(rawText)
    .digest("hex")
    .slice(0, 16);

  // Demote previous defaults for this user
  await supabase
    .from("resume_variants")
    .update({ is_default: false })
    .eq("user_id", userId)
    .eq("is_default", true);

  const { data: variant, error: insertError } = await supabase
    .from("resume_variants")
    .insert({
      user_id: userId,
      name: variantName,
      short_name: shortName,
      version: "v1.0",
      archetype: "Executive Assistant",
      candidate_name: parsed.candidateName,
      headline: parsed.headline,
      summary: parsed.summary,
      skills: parsed.skills,
      highlights: parsed.highlights,
      experience: parsed.experience,
      education: parsed.education,
      parsed_json: parsed,
      raw_text: rawText.slice(0, 50000),
      is_default: true,
      source_storage_path: sourceStoragePath,
      source_file_name: sourceFileName,
      source_mime_type: sourceMimeType,
      parse_status: "ready",
      content_hash: contentHash,
    })
    .select("id, name, version, headline, skills, experience, source_file_name")
    .single();

  if (insertError || !variant) {
    return NextResponse.json(
      { error: insertError?.message ?? "Failed to save resume variant." },
      { status: 500 }
    );
  }

  // Link default resume variant onto profile (and hydrate empty full_name / headline)
  const { data: existingProfile } = await supabase
    .from("profiles")
    .select("full_name, headline")
    .eq("id", userId)
    .maybeSingle();

  const profilePatch: Record<string, unknown> = {
    default_resume_variant_id: variant.id,
  };
  if (!existingProfile?.full_name && parsed.candidateName) {
    profilePatch.full_name = parsed.candidateName;
  }
  if (!existingProfile?.headline && parsed.headline) {
    profilePatch.headline = parsed.headline;
  }

  await supabase.from("profiles").update(profilePatch).eq("id", userId);

  // Seed starter candidate_context_notes if user has none yet
  const { count: existingNotesCount } = await supabase
    .from("candidate_context_notes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((existingNotesCount ?? 0) === 0 && parsed.highlights.length > 0) {
    const starterNotes = parsed.highlights.slice(0, 5).map((h) => ({
      user_id: userId,
      category: "highlights",
      title: h.length > 72 ? `${h.slice(0, 69)}...` : h,
      detail: h,
      tags: ["resume-import"],
      impact_weight: 3,
      severity: "soft",
      active: true,
    }));
    await supabase.from("candidate_context_notes").insert(starterNotes);
  }

  const experienceRows = extractResumeExperienceRows(variant.experience);
  const skillsList = Array.isArray(variant.skills)
    ? variant.skills.filter((s): s is string => typeof s === "string")
    : [];

  // Ensure every parsed experience entry is represented in suggestedAffiliations.pastEmployers
  const normalizedSuggested = normalizeCandidateAffiliations(
    parsed.suggestedAffiliations
  );
  const existingEmpKeys = new Set(
    normalizedSuggested.pastEmployers.map(
      (e) => `${e.name.toLowerCase()}::${(e.role ?? "").toLowerCase()}`
    )
  );
  for (const exp of experienceRows) {
    if (!exp.company) continue;
    const key = `${exp.company.toLowerCase()}::${exp.role.toLowerCase()}`;
    if (!existingEmpKeys.has(key)) {
      existingEmpKeys.add(key);
      normalizedSuggested.pastEmployers.push({
        name: exp.company,
        aliases: [],
        role: exp.role,
        years: exp.years,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    aiUsed,
    aiWarning,
    storageWarning,
    candidateName: parsed.candidateName || null,
    variant: {
      id: variant.id,
      name: variant.name,
      version: variant.version,
      headline: variant.headline,
      experienceCount: experienceRows.length,
      skillCount: skillsList.length,
      sourceFileName: variant.source_file_name,
      hasRawText: true,
      experience: experienceRows,
      skills: skillsList.slice(0, 12),
    },
    suggestedAffiliations: normalizedSuggested,
  });
}

async function handleConnectionsImport(
  supabase: NonNullable<Awaited<ReturnType<typeof tryCreateServerSupabaseClient>>>,
  userId: string,
  params: { file?: File | null; csvText?: string }
) {
  let csvText = params.csvText ?? "";

  if (params.file && params.file.size > 0) {
    if (params.file.size > MAX_CSV_BYTES) {
      return NextResponse.json(
        { error: "Connections CSV exceeds the 15 MB limit." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await params.file.arrayBuffer());
    csvText = buffer.toString("utf-8");

    // Best-effort archival upload into document-uploads
    const storagePath = `${userId}/connections-${Date.now()}.csv`;
    await supabase.storage
      .from("document-uploads")
      .upload(storagePath, buffer, {
        contentType: "text/csv",
        upsert: false,
      });
  }

  if (!csvText.trim()) {
    return NextResponse.json(
      { error: "Please select a LinkedIn Connections.csv file to import." },
      { status: 400 }
    );
  }

  const parsed = parseLinkedInConnectionsCsv(csvText);
  if (parsed.contacts.length === 0) {
    return NextResponse.json(
      {
        error:
          "No contacts were found in that CSV. Make sure it is LinkedIn's Connections.csv export with First Name and Last Name columns.",
      },
      { status: 400 }
    );
  }

  // Fetch existing contacts for this user to perform idempotent merge
  // (PostgREST upsert cannot target partial unique indexes with WHERE clauses)
  const { data: existingRows, error: fetchError } = await supabase
    .from("contacts")
    .select("id, name, company, email, linkedin_url, sources")
    .eq("user_id", userId);

  if (fetchError) {
    return NextResponse.json(
      { error: fetchError.message },
      { status: 500 }
    );
  }

  const byUrl = new Map<string, { id: string; sources: string[] }>();
  const byEmail = new Map<string, { id: string; sources: string[] }>();
  const byNameCompany = new Map<string, { id: string; sources: string[] }>();

  for (const row of existingRows ?? []) {
    const entry = {
      id: row.id as string,
      sources: Array.isArray(row.sources) ? (row.sources as string[]) : [],
    };
    if (row.linkedin_url) {
      byUrl.set(String(row.linkedin_url).toLowerCase(), entry);
    }
    if (row.email) {
      byEmail.set(String(row.email).toLowerCase(), entry);
    }
    const nk = `${String(row.name ?? "").toLowerCase()}::${String(row.company ?? "").toLowerCase()}`;
    byNameCompany.set(nk, entry);
  }

  const toInsert: Record<string, unknown>[] = [];
  const toUpdate: Array<{ id: string; patch: Record<string, unknown> }> = [];

  for (const contact of parsed.contacts) {
    const urlKey = contact.linkedinUrl?.toLowerCase();
    const emailKey = contact.email?.toLowerCase();
    const nk = `${contact.name.toLowerCase()}::${contact.company.toLowerCase()}`;

    const match =
      (urlKey ? byUrl.get(urlKey) : undefined) ??
      (emailKey ? byEmail.get(emailKey) : undefined) ??
      byNameCompany.get(nk);

    if (match) {
      const mergedSources = Array.from(
        new Set([...match.sources, "linkedin_csv"])
      );
      toUpdate.push({
        id: match.id,
        patch: {
          title: contact.title || undefined,
          company: contact.company || undefined,
          company_domain: contact.companyDomain ?? undefined,
          linkedin_url: contact.linkedinUrl ?? undefined,
          linkedin_handle: contact.linkedinHandle ?? undefined,
          email: contact.email ?? undefined,
          connected_on: contact.connectedOn ?? undefined,
          connection_tier: "direct_1st",
          sources: mergedSources,
        },
      });
    } else {
      toInsert.push({
        user_id: userId,
        name: contact.name,
        initials: contact.initials,
        title: contact.title,
        company: contact.company,
        company_domain: contact.companyDomain,
        connection_tier: "direct_1st",
        strength: 75,
        linkedin_url: contact.linkedinUrl,
        linkedin_handle: contact.linkedinHandle,
        email: contact.email,
        connected_on: contact.connectedOn,
        source: "linkedin_csv",
        sources: ["linkedin_csv"],
      });
    }
  }

  // Insert in chunks of 100
  let insertedCount = 0;
  for (let i = 0; i < toInsert.length; i += 100) {
    const chunk = toInsert.slice(i, i + 100);
    const { error: insertErr } = await supabase.from("contacts").insert(chunk);
    if (insertErr) {
      // Fallback row-by-row if a partial unique constraint collided mid-chunk
      for (const single of chunk) {
        const { error: singleErr } = await supabase
          .from("contacts")
          .insert(single);
        if (!singleErr) insertedCount++;
      }
    } else {
      insertedCount += chunk.length;
    }
  }

  // Update existing matched contacts (capped batch concurrency)
  let updatedCount = 0;
  for (let i = 0; i < toUpdate.length; i += 25) {
    const batch = toUpdate.slice(i, i + 25);
    await Promise.all(
      batch.map(async ({ id, patch }) => {
        const cleaned = Object.fromEntries(
          Object.entries(patch).filter(([, v]) => v !== undefined)
        );
        const { error: updErr } = await supabase
          .from("contacts")
          .update(cleaned)
          .eq("id", id)
          .eq("user_id", userId);
        if (!updErr) updatedCount++;
      })
    );
  }

  const nowIso = new Date().toISOString();

  await supabase.from("connected_integrations").upsert(
    {
      user_id: userId,
      provider: "linkedin_csv",
      status: "connected",
      permission_scope: "read-only",
      last_synced_at: nowIso,
      config: {
        importedCount: insertedCount,
        updatedCount,
        uniqueCompanies: parsed.uniqueCompanies,
        skippedRows: parsed.skippedRows,
      },
    },
    { onConflict: "user_id,provider" }
  );

  return NextResponse.json({
    ok: true,
    importedCount: insertedCount,
    updatedCount,
    totalProcessed: insertedCount + updatedCount,
    uniqueCompanies: parsed.uniqueCompanies,
    skippedRows: parsed.skippedRows,
    lastImportedAt: nowIso,
  });
}

// ---------------------------------------------------------------------------
// GET /api/onboarding
// ---------------------------------------------------------------------------

export async function GET() {
  if (!isSupabaseConfigured()) {
    return setupRequiredResponse();
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) return setupRequiredResponse();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [profileRes, configRes, resumeRes, integrationsRes, contactsCountRes] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase
        .from("search_configs")
        .select(
          "dream_job_prompt, dream_job_rubric, work_modes, requires_healthcare, employment_types, exclude_agencies, comp_floor_usd, comp_target_usd, config_version"
        )
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("resume_variants")
        .select(
          "id, name, version, headline, skills, experience, source_file_name, raw_text"
        )
        .eq("user_id", user.id)
        .order("is_default", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("connected_integrations")
        .select(
          "provider, status, external_email, permission_scope, daily_send_limit, last_synced_at"
        )
        .eq("user_id", user.id)
        .in("provider", ["gmail", "linkedin_csv"]),
      supabase
        .from("contacts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("source", "linkedin_csv"),
    ]);

  const profile = profileRes.data;
  const config = configRes.data;
  const resume = resumeRes.data;
  const integrations = integrationsRes.data ?? [];
  const gmailRow = integrations.find((i) => i.provider === "gmail");
  const csvRow = integrations.find((i) => i.provider === "linkedin_csv");

  const rubricParsed = dreamJobRubricSchema.safeParse(config?.dream_job_rubric);

  return NextResponse.json({
    ok: true,
    supabaseConfigured: true,
    openrouterConfigured: isOpenRouterConfigured(),
    composioConfigured: isComposioConfigured(),
    userEmail: user.email ?? "",
    onboardingCompletedAt: profile?.onboarding_completed_at ?? null,
    profile: {
      fullName: profile?.full_name ?? "",
      replyToEmail: profile?.reply_to_email || user.email || "",
      headline: profile?.headline ?? "",
      location: profile?.location ?? "",
      timezone: profile?.timezone || "America/Chicago",
      affiliations: normalizeCandidateAffiliations(profile?.affiliations),
      applicationProfile: normalizeOnboardingApplicationProfile(
        profile?.application_profile
      ),
    },
    dreamJob: {
      prompt: config?.dream_job_prompt || DEFAULT_EA_DREAM_JOB_PROMPT,
      rubric: rubricParsed.success ? rubricParsed.data : DEFAULT_RUBRIC,
      workModes: Array.isArray(config?.work_modes) && config.work_modes.length > 0
        ? config.work_modes
        : ["Remote"],
      requiresHealthcare: config?.requires_healthcare ?? true,
      employmentTypes:
        Array.isArray(config?.employment_types) &&
        config.employment_types.length > 0
          ? config.employment_types
          : ["w2_full_time"],
      excludeAgencies: config?.exclude_agencies ?? true,
      compFloorUsd: config?.comp_floor_usd ?? 90000,
      compTargetUsd: config?.comp_target_usd ?? 115000,
      configVersion: config?.config_version ?? 1,
    },
    resume: resume
      ? (() => {
          const expRows = extractResumeExperienceRows(resume.experience);
          const skillsList = Array.isArray(resume.skills)
            ? resume.skills.filter((s): s is string => typeof s === "string")
            : [];
          return {
            id: resume.id,
            name: resume.name,
            version: resume.version,
            headline: resume.headline,
            experienceCount: expRows.length,
            skillCount: skillsList.length,
            sourceFileName: resume.source_file_name,
            hasRawText: Boolean(resume.raw_text),
            experience: expRows,
            skills: skillsList.slice(0, 12),
          };
        })()
      : null,
    connections: {
      importedCount: contactsCountRes.count ?? 0,
      lastImportedAt: csvRow?.last_synced_at ?? null,
    },
    gmail: {
      status: gmailRow?.status ?? "disconnected",
      externalEmail: gmailRow?.external_email ?? null,
      permissionScope: gmailRow?.permission_scope ?? "draft-creation",
      dailySendLimit: gmailRow?.daily_send_limit ?? 20,
    },
  });
}

// ---------------------------------------------------------------------------
// POST /api/onboarding
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return setupRequiredResponse();
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) return setupRequiredResponse();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contentType = request.headers.get("content-type") ?? "";

  // Handle multipart file uploads (Step 2 Resume & Step 5 Connections.csv)
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const step = String(formData.get("step") ?? "");

    if (step === "resume") {
      const file = formData.get("file");
      const rawText = formData.get("rawText");
      const name = formData.get("name");

      return handleResumeStep(supabase, user.id, {
        file: file instanceof File ? file : null,
        rawText: typeof rawText === "string" ? rawText : undefined,
        name: typeof name === "string" ? name : undefined,
      });
    }

    if (step === "connections") {
      const file = formData.get("file");
      const csvText = formData.get("csvText");

      return handleConnectionsImport(supabase, user.id, {
        file: file instanceof File ? file : null,
        csvText: typeof csvText === "string" ? csvText : undefined,
      });
    }

    return NextResponse.json(
      { error: `Unsupported multipart onboarding step: ${step}` },
      { status: 400 }
    );
  }

  // Handle JSON payloads
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const step = String(body.step ?? "");

  // ── Step 1: Dream Job Prompt + Rubric Distillation + Embedding ────────────
  if (step === "dream_job") {
    const parsed = dreamJobStepSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid Dream Job input." },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const fallback = buildDeterministicRubric(input);
    let rubric: DreamJobRubric = input.rubricOverride ?? fallback.rubric;
    let targetTitles: string[] = fallback.targetTitles;
    let embeddingLiteral: string | null = null;
    let aiUsed = false;
    let aiWarning: string | null = null;

    if (isOpenRouterConfigured()) {
      const tasks: Promise<void>[] = [];

      if (!input.rubricOverride) {
        tasks.push(
          generateStructuredJson({
            tier: "fast",
            zdr: true,
            userId: user.id,
            feature: "onboarding_dream_job_distill",
            schema: openRouterRubricSchema,
            schemaName: "DreamJobRubric",
            system:
              "You distill a job-seeker's plain-English Dream Job description into a concise, transparent search rubric for an Agentic GTM Job-Search CRM (remote Executive Assistant focus). Keep items crisp (2-8 words each). Generate 3-5 targeted search queries suitable for ATS & Exa discovery.",
            prompt: [
              `Dream Job Prompt: ${input.dreamJobPrompt}`,
              `Work Modes: ${input.workModes.join(", ")}`,
              `Requires Healthcare Benefits: ${input.requiresHealthcare ? "Yes" : "No"}`,
              `Employment Types: ${input.employmentTypes.join(", ")}`,
              `Exclude VA/Staffing Agencies: ${input.excludeAgencies ? "Yes" : "No"}`,
              `Annual Compensation Floor (USD): $${input.compFloorUsd.toLocaleString("en-US")}`,
            ].join("\n"),
            temperature: 0.2,
            maxOutputTokens: 4096,
          })
            .then(({ object }) => {
              rubric = {
                mustHaves: object.mustHaves,
                idealTraits: object.idealTraits,
                redFlags: object.redFlags,
                searchQueries: object.searchQueries,
              };
              targetTitles = object.targetTitles;
              aiUsed = true;
            })
            .catch(() => {
              aiWarning =
                "OpenRouter distillation was temporarily unavailable — applied deterministic EA rubric rules.";
            })
        );
      }

      tasks.push(
        generateEmbedding(input.dreamJobPrompt, {
          userId: user.id,
          feature: "onboarding_dream_job_embed",
          zdr: true,
        })
          .then((vec) => {
            if (Array.isArray(vec) && vec.length === 1536) {
              embeddingLiteral = toPgVectorLiteral(vec);
            }
          })
          .catch(() => {
            // Embedding is optional when provider fails
          })
      );

      await Promise.all(tasks);
    }

    const { data: existingConfig } = await supabase
      .from("search_configs")
      .select("config_version")
      .eq("user_id", user.id)
      .maybeSingle();

    const nextVersion = (existingConfig?.config_version ?? 0) + 1;
    const compTargetUsd =
      input.compTargetUsd && input.compTargetUsd >= input.compFloorUsd
        ? input.compTargetUsd
        : Math.max(input.compFloorUsd + 20000, input.compFloorUsd);

    const upsertPayload: Record<string, unknown> = {
      user_id: user.id,
      dream_job_prompt: input.dreamJobPrompt,
      dream_job_rubric: rubric,
      target_titles: targetTitles,
      work_modes: input.workModes,
      requires_healthcare: input.requiresHealthcare,
      employment_types: input.employmentTypes,
      exclude_agencies: input.excludeAgencies,
      comp_floor_usd: input.compFloorUsd,
      comp_target_usd: compTargetUsd,
      config_version: nextVersion,
    };

    if (embeddingLiteral) {
      upsertPayload.dream_job_embedding = embeddingLiteral;
    }

    const { error: upsertError } = await supabase
      .from("search_configs")
      .upsert(upsertPayload, { onConflict: "user_id" });

    if (upsertError) {
      return NextResponse.json(
        { error: upsertError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      rubric,
      targetTitles,
      aiUsed,
      aiWarning,
      embedded: Boolean(embeddingLiteral),
      configVersion: nextVersion,
    });
  }

  // ── Step 2 (JSON text paste): Master Resume ───────────────────────────────
  if (step === "resume") {
    return handleResumeStep(supabase, user.id, {
      rawText: typeof body.rawText === "string" ? body.rawText : "",
      name: typeof body.name === "string" ? body.name : undefined,
    });
  }

  // ── Step 3: Background & Affiliations ─────────────────────────────────────
  if (step === "affiliations") {
    const parsed = affiliationsStepSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid affiliations payload.",
        },
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          affiliations: parsed.data.affiliations,
        },
        { onConflict: "id" }
      );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      affiliations: parsed.data.affiliations,
    });
  }

  // ── Step 4: Application Profile ───────────────────────────────────────────
  if (step === "application_profile") {
    const parsed = applicationProfileStepSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Please check your application profile fields.",
        },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const computedLocation =
      d.location ||
      [d.applicationProfile.city, d.applicationProfile.state]
        .filter(Boolean)
        .join(", ");

    const { error } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          full_name: d.fullName,
          reply_to_email: d.replyToEmail,
          headline: d.headline,
          location: computedLocation,
          timezone: d.timezone,
          application_profile: d.applicationProfile,
        },
        { onConflict: "id" }
      );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  }

  // ── Step 5 (JSON CSV text): LinkedIn Connections.csv ──────────────────────
  if (step === "connections") {
    return handleConnectionsImport(supabase, user.id, {
      csvText: typeof body.csvText === "string" ? body.csvText : "",
    });
  }

  // ── Step 6a: Save Gmail preferences (scope + daily send cap) ──────────────
  if (step === "gmail_preferences") {
    const parsed = gmailPreferencesStepSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid Gmail preferences." },
        { status: 400 }
      );
    }

    const { data: existing } = await supabase
      .from("connected_integrations")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("provider", "gmail")
      .maybeSingle();

    const { error } = await supabase.from("connected_integrations").upsert(
      {
        user_id: user.id,
        provider: "gmail",
        status: existing?.status ?? "disconnected",
        permission_scope: parsed.data.permissionScope,
        daily_send_limit: parsed.data.dailySendLimit,
      },
      { onConflict: "user_id,provider" }
    );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  }

  // ── Step 6b: Complete Onboarding ──────────────────────────────────────────
  if (step === "complete") {
    const parsed = completeStepSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }

    const completedAt = new Date().toISOString();
    const { error } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          onboarding_completed_at: completedAt,
        },
        { onConflict: "id" }
      );

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Mirror flag to JWT user_metadata so proxy.ts fast-path skips DB query
    await supabase.auth.updateUser({
      data: { onboarding_completed: true },
    });

    return NextResponse.json({
      ok: true,
      onboardingCompletedAt: completedAt,
      redirectTo: "/",
    });
  }

  return NextResponse.json(
    { error: `Unknown onboarding step: ${step}` },
    { status: 400 }
  );
}
