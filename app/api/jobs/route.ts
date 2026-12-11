import { NextResponse } from "next/server";
import {
  mapDbRowToDiscoveredJob,
  mapSearchConfigRowToSnapshot,
} from "@/lib/jobs/queries";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured yet.", setupRequired: true },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const search = searchParams.get("search")?.trim();
  const remote = searchParams.get("remote");
  const connectionTier = searchParams.get("connectionTier");
  const minScore = Number.parseInt(searchParams.get("minScore") ?? "", 10);
  const minCompUsd = Number.parseInt(searchParams.get("minCompUsd") ?? "", 10);
  const maxCompUsd = Number.parseInt(searchParams.get("maxCompUsd") ?? "", 10);
  const directHireOnly = searchParams.get("directHireOnly") === "true";
  const healthcareOnly = searchParams.get("healthcareOnly") === "true";
  const w2Only = searchParams.get("w2Only") === "true";
  const sort = searchParams.get("sort") ?? "priority";
  const limitRaw = Number.parseInt(searchParams.get("limit") ?? "100", 10);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, limitRaw))
    : 100;

  let query = supabase
    .from("discovered_jobs")
    .select("*")
    .eq("user_id", user.id);

  if (status === "inbox" || status === "pipeline" || status === "dismissed") {
    query = query.eq("status", status);
  }
  if (
    remote === "true_remote" ||
    remote === "state_restricted" ||
    remote === "hybrid_disguised" ||
    remote === "onsite"
  ) {
    query = query.eq("remote_verification", remote);
  }
  if (
    connectionTier === "direct_1st" ||
    connectionTier === "inferred_2nd_bridge" ||
    connectionTier === "shared_affinity" ||
    connectionTier === "cold"
  ) {
    query = query.eq("best_connection_tier", connectionTier);
  }
  if (Number.isFinite(minScore) && minScore > 0) {
    query = query.gte("priority_score", minScore);
  }
  if (Number.isFinite(minCompUsd) && minCompUsd > 0) {
    query = query.gte("salary_max_usd", minCompUsd);
  }
  if (Number.isFinite(maxCompUsd) && maxCompUsd > 0) {
    query = query.lte("salary_min_usd", maxCompUsd);
  }
  if (directHireOnly) {
    query = query.eq("employer_kind", "direct_hire");
  }
  if (healthcareOnly) {
    query = query.eq("healthcare_status", "confirmed");
  }
  if (w2Only) {
    query = query.in("employment_type", ["w2_full_time", "w2_part_time"]);
  }
  if (search) {
    const escaped = search.replace(/[%_,]/g, "");
    if (escaped) {
      query = query.or(
        `title.ilike.%${escaped}%,company.ilike.%${escaped}%,location.ilike.%${escaped}%`
      );
    }
  }

  switch (sort) {
    case "fit":
      query = query.order("fit_score", { ascending: false });
      break;
    case "conversion":
      query = query.order("conversion_score", { ascending: false });
      break;
    case "newest":
      query = query.order("discovered_at", { ascending: false });
      break;
    case "comp":
      query = query.order("salary_max_usd", { ascending: false, nullsFirst: false });
      break;
    case "priority":
    default:
      query = query
        .order("priority_score", { ascending: false })
        .order("discovered_at", { ascending: false });
      break;
  }

  query = query.limit(limit);

  const [jobsRes, oppsRes, resumesRes, configRes, runRes] = await Promise.all([
    query,
    supabase
      .from("opportunities")
      .select("id, code, discovered_job_id")
      .eq("user_id", user.id)
      .not("discovered_job_id", "is", null),
    supabase.from("resume_variants").select("id, name").eq("user_id", user.id),
    supabase
      .from("search_configs")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("discovery_runs")
      .select(
        "id, trigger_kind, channels_used, status, evaluated_count, matched_count, deduped_count, error_message, started_at, completed_at"
      )
      .eq("user_id", user.id)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (jobsRes.error) {
    return NextResponse.json(
      { error: "Failed to load discovered jobs", detail: jobsRes.error.message },
      { status: 500 }
    );
  }

  const opportunityByJobId = new Map<string, { id: string; code: string }>();
  for (const opp of (oppsRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof opp.discovered_job_id === "string" && typeof opp.id === "string") {
      opportunityByJobId.set(opp.discovered_job_id, {
        id: opp.id,
        code: String(opp.code ?? ""),
      });
    }
  }

  const resumeNameById = new Map<string, string>();
  for (const rv of (resumesRes.data ?? []) as Array<Record<string, unknown>>) {
    if (typeof rv.id === "string" && typeof rv.name === "string") {
      resumeNameById.set(rv.id, rv.name);
    }
  }

  const jobs = ((jobsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (row) => mapDbRowToDiscoveredJob(row, { opportunityByJobId, resumeNameById })
  );

  return NextResponse.json({
    ok: true,
    jobs,
    latestRun: runRes.data ?? null,
    searchConfig: mapSearchConfigRowToSnapshot(
      configRes.data as Record<string, unknown> | null
    ),
  });
}
