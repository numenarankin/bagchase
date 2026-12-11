import { NextResponse } from "next/server";
import { tailorApplyRequestSchema } from "@/lib/resumes/schemas";
import { applyTweaksToVariant } from "@/lib/resumes/scoring";
import {
  computeResumeContentHash,
  mapResumeVariantRow,
  mapTweakRow,
  requireAuthedSupabase,
} from "@/lib/resumes/server";

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = tailorApplyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const {
    baseVariantId,
    opportunityId,
    discoveredJobId,
    customJob,
    tweakIds,
    customTweaks,
  } = parsed.data;

  const isCustomApply = Boolean(
    customJob && !opportunityId && !discoveredJobId && customTweaks?.length
  );

  const [baseRes, tweaksRes] = await Promise.all([
    supabase
      .from("resume_variants")
      .select("*")
      .eq("id", baseVariantId)
      .eq("user_id", user.id)
      .maybeSingle(),
    !isCustomApply && tweakIds && tweakIds.length > 0
      ? supabase
          .from("resume_tailoring_suggestions")
          .select("*")
          .eq("user_id", user.id)
          .eq("base_variant_id", baseVariantId)
          .in("id", tweakIds)
      : Promise.resolve({ data: [] }),
  ]);

  if (!baseRes.data) {
    return NextResponse.json(
      { error: "Base resume variant not found" },
      { status: 404 }
    );
  }

  const selectedTweaks = isCustomApply
    ? (customTweaks ?? []).map((tw) => ({
        ...tw,
        status: "pending" as const,
      }))
    : (tweaksRes.data ?? []).map((row) =>
        mapTweakRow(row as Record<string, unknown>)
      );
  if (selectedTweaks.length === 0) {
    return NextResponse.json(
      { error: "No matching tailoring suggestions found to apply." },
      { status: 404 }
    );
  }

  const baseVariant = mapResumeVariantRow(
    baseRes.data as Record<string, unknown>
  );

  // Resolve target company/title (only persist owned target IDs)
  let targetCompany = customJob?.company?.trim() || "Target Company";
  let targetRoleTitle = customJob?.title?.trim() || "Executive Assistant";
  let resolvedOpportunityId: string | null = null;
  let resolvedDiscoveredJobId: string | null = null;

  if (opportunityId) {
    const { data: opp } = await supabase
      .from("opportunities")
      .select("id, company, role, discovered_job_id")
      .eq("id", opportunityId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!opp) {
      return NextResponse.json(
        { error: "Target opportunity not found." },
        { status: 404 }
      );
    }
    resolvedOpportunityId = String(opp.id);
    targetCompany = String(opp.company);
    targetRoleTitle = String(opp.role);
    if (opp.discovered_job_id) {
      resolvedDiscoveredJobId = String(opp.discovered_job_id);
    }
  } else if (discoveredJobId) {
    const { data: job } = await supabase
      .from("discovered_jobs")
      .select("id, company, title")
      .eq("id", discoveredJobId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!job) {
      return NextResponse.json(
        { error: "Target discovered job not found." },
        { status: 404 }
      );
    }
    resolvedDiscoveredJobId = String(job.id);
    targetCompany = String(job.company);
    targetRoleTitle = String(job.title);
  }

  const merged = applyTweaksToVariant(baseVariant, selectedTweaks);

  // Count prior tailored versions for this target
  let priorCount = 0;
  if (resolvedOpportunityId || resolvedDiscoveredJobId) {
    let priorQuery = supabase
      .from("resume_variants")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

    if (resolvedOpportunityId) {
      priorQuery = priorQuery.eq("target_opportunity_id", resolvedOpportunityId);
    } else if (resolvedDiscoveredJobId) {
      priorQuery = priorQuery.eq(
        "target_discovered_job_id",
        resolvedDiscoveredJobId
      );
    }
    const { count } = await priorQuery;
    priorCount = count ?? 0;
  }

  const companySlug =
    targetCompany
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 14) || "tailored";
  const versionSuffix =
    (priorCount ?? 0) > 0
      ? `${companySlug}.${(priorCount ?? 0) + 1}`
      : companySlug;

  const baseRootName = baseVariant.lineage?.parentName || baseVariant.name;
  const tailoredName = `${targetCompany} · ${baseRootName}`.slice(0, 120);
  const tailoredVersion = `${baseVariant.version}-${versionSuffix}`.slice(
    0,
    40
  );

  const totalLift = selectedTweaks.reduce((sum, t) => sum + t.scoreLift, 0);
  const projectedScore = Math.min(98, 82 + totalLift);

  const lineageMeta = {
    parentId: baseVariant.id,
    parentName: baseRootName,
    targetRoleId: resolvedOpportunityId ?? resolvedDiscoveredJobId ?? "",
    targetCompany,
    targetRoleTitle,
    appliedTweaksCount: selectedTweaks.length,
    projectedScore,
  };

  const contentHash = computeResumeContentHash({
    name: tailoredName,
    version: tailoredVersion,
    archetype: baseVariant.archetype,
    candidateName: baseVariant.candidateName,
    headline: baseVariant.headline,
    contactLine: baseVariant.contactLine,
    summary: merged.summary,
    skills: merged.skills,
    highlights: merged.highlights,
    experience: merged.experience,
    education: baseVariant.education,
  });

  const { data: created, error: createError } = await supabase
    .from("resume_variants")
    .insert({
      user_id: user.id,
      name: tailoredName,
      short_name: `${targetCompany} EA`.slice(0, 32),
      version: tailoredVersion,
      archetype: baseVariant.archetype,
      candidate_name: baseVariant.candidateName,
      headline: baseVariant.headline,
      contact_line: baseVariant.contactLine,
      summary: merged.summary,
      skills: merged.skills,
      highlights: merged.highlights,
      experience: merged.experience,
      education: baseVariant.education,
      parent_variant_id: baseVariant.id,
      target_opportunity_id: resolvedOpportunityId,
      target_discovered_job_id: resolvedDiscoveredJobId,
      lineage_meta: lineageMeta,
      is_default: false,
      parse_status: "ready",
      content_hash: contentHash,
      revision_number: 1,
    })
    .select("*")
    .single();

  if (createError || !created) {
    return NextResponse.json(
      { error: createError?.message || "Failed to save tailored variant" },
      { status: 500 }
    );
  }

  // Write rev 1 snapshot
  await supabase.from("resume_variant_revisions").insert({
    user_id: user.id,
    variant_id: created.id,
    revision_number: 1,
    change_summary: `Tailored for ${targetCompany} (${selectedTweaks.length} AI tweaks applied)`,
    snapshot: {
      name: tailoredName,
      version: tailoredVersion,
      archetype: baseVariant.archetype,
      candidateName: baseVariant.candidateName,
      headline: baseVariant.headline,
      contactLine: baseVariant.contactLine,
      summary: merged.summary,
      skills: merged.skills,
      highlights: merged.highlights,
      experience: merged.experience,
      education: baseVariant.education,
    },
  });

  // Mark applied tweaks (only for persisted DB suggestions)
  if (!isCustomApply && selectedTweaks.length > 0) {
    await supabase
      .from("resume_tailoring_suggestions")
      .update({ status: "applied", applied_variant_id: created.id })
      .eq("user_id", user.id)
      .in(
        "id",
        selectedTweaks.map((t) => t.id)
      );
  }

  // Link opportunity.tailored_resume_id and log activity
  if (resolvedOpportunityId) {
    await Promise.all([
      supabase
        .from("opportunities")
        .update({
          tailored_resume_id: created.id,
          last_activity_at: new Date().toISOString(),
        })
        .eq("id", resolvedOpportunityId)
        .eq("user_id", user.id),
      supabase.from("opportunity_activities").insert({
        user_id: user.id,
        opportunity_id: resolvedOpportunityId,
        kind: "agent",
        actor: "BagChase Resumes",
        message: `Created tailored resume "${tailoredName}" (${tailoredVersion}) with ${selectedTweaks.length} grounded edits.`,
        metadata: {
          tailoredVariantId: created.id,
          baseVariantId: baseVariant.id,
          appliedTweaksCount: selectedTweaks.length,
        },
      }),
    ]);
  }

  return NextResponse.json(
    {
      variant: mapResumeVariantRow(created as Record<string, unknown>),
      appliedCount: selectedTweaks.length,
    },
    { status: 201 }
  );
}
