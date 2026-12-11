import { NextResponse } from "next/server";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import { formatConnectionBadgeShort } from "@/lib/dashboard/data";
import type { ConnectionTier } from "@/lib/dashboard/types";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  secondaryHref?: string;
  secondaryLabel?: string;
}

export interface LiveSearchResponse {
  query: string;
  sections: {
    opportunities: SearchResultItem[];
    jobs: SearchResultItem[];
    threads: SearchResultItem[];
    contacts: SearchResultItem[];
    resumes: SearchResultItem[];
    coverLetters: SearchResultItem[];
  };
}

/**
 * Strips PostgREST `.or()` structural delimiters and escapes LIKE wildcards.
 */
function sanitizeSearchTerm(raw: string): string {
  return raw
    .trim()
    .slice(0, 100)
    .replace(/[(),*]/g, " ")
    .replace(/\\/g, "")
    .replace(/[%_]/g, "\\$&")
    .replace(/\s+/g, " ")
    .trim();
}

export async function GET(req: Request) {
  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: "Supabase is not configured.",
        setupRequired: true,
      },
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

  const url = new URL(req.url);
  const rawQuery = url.searchParams.get("q") ?? "";
  const limitParam = Number.parseInt(url.searchParams.get("limit") ?? "5", 10);
  const limit = Number.isFinite(limitParam)
    ? Math.max(1, Math.min(10, limitParam))
    : 5;

  const cleanQuery = sanitizeSearchTerm(rawQuery);
  const pattern = cleanQuery ? `%${cleanQuery}%` : null;

  // Build parallel user-scoped queries
  let oppsQuery = supabase
    .from("opportunities")
    .select(
      "id, code, company, role, stage, priority_score, fit_score, primary_thread_id"
    )
    .eq("user_id", user.id)
    .order("last_activity_at", { ascending: false })
    .limit(limit);

  let jobsQuery = supabase
    .from("discovered_jobs")
    .select(
      "id, company, title, priority_score, fit_score, conversion_score, best_connection_tier, status"
    )
    .eq("user_id", user.id)
    .eq("is_expired", false)
    .neq("status", "dismissed")
    .order("priority_score", { ascending: false })
    .limit(limit);

  let threadsQuery = supabase
    .from("email_threads")
    .select(
      "id, subject, snippet, from_name, from_email, needs_reply, opportunity_id"
    )
    .eq("user_id", user.id)
    .eq("trashed", false)
    .order("last_message_at", { ascending: false })
    .limit(limit);

  let contactsQuery = supabase
    .from("contacts")
    .select(
      "id, name, company, title, connection_tier, email, opportunity_id"
    )
    .eq("user_id", user.id)
    .order("strength", { ascending: false })
    .limit(limit);

  let resumesQuery = supabase
    .from("resume_variants")
    .select("id, name, archetype, version, is_default")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(limit);

  let coverLettersQuery = supabase
    .from("cover_letters")
    .select("id, title, company, role, status")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (pattern) {
    oppsQuery = oppsQuery.or(
      `company.ilike.${pattern},role.ilike.${pattern},code.ilike.${pattern},stage.ilike.${pattern}`
    );
    jobsQuery = jobsQuery.or(
      `company.ilike.${pattern},title.ilike.${pattern},location.ilike.${pattern},connection_summary.ilike.${pattern}`
    );
    threadsQuery = threadsQuery.or(
      `subject.ilike.${pattern},snippet.ilike.${pattern},from_name.ilike.${pattern},from_email.ilike.${pattern}`
    );
    contactsQuery = contactsQuery.or(
      `name.ilike.${pattern},company.ilike.${pattern},title.ilike.${pattern},email.ilike.${pattern}`
    );
    resumesQuery = resumesQuery.or(
      `name.ilike.${pattern},archetype.ilike.${pattern},version.ilike.${pattern}`
    );
    coverLettersQuery = coverLettersQuery.or(
      `title.ilike.${pattern},company.ilike.${pattern},role.ilike.${pattern}`
    );
  }

  const [
    oppsRes,
    jobsRes,
    threadsRes,
    contactsRes,
    resumesRes,
    coverLettersRes,
  ] = await Promise.all([
    oppsQuery,
    jobsQuery,
    threadsQuery,
    contactsQuery,
    resumesQuery,
    coverLettersQuery,
  ]);

  const opportunities: SearchResultItem[] = (oppsRes.data ?? []).map((o) => ({
    id: `opp-${o.id}`,
    title: `${o.company} — ${o.role}`,
    subtitle: `${o.stage}${o.priority_score ? ` · Priority ${o.priority_score}%` : ""}`,
    meta: o.code || undefined,
    href: bagchaseHref.pipeline(o.id),
    secondaryHref: o.primary_thread_id
      ? bagchaseHref.inbox({ thread: o.primary_thread_id })
      : undefined,
    secondaryLabel: o.primary_thread_id ? "Inbox" : undefined,
  }));

  const jobs: SearchResultItem[] = (jobsRes.data ?? []).map((j) => {
    const tierBadge = formatConnectionBadgeShort(
      (j.best_connection_tier as ConnectionTier) || "cold"
    );
    return {
      id: `job-${j.id}`,
      title: `${j.company} — ${j.title}`,
      subtitle: `${tierBadge ? `${tierBadge} · ` : ""}F${j.fit_score ?? 0} · C${j.conversion_score ?? 0}`,
      meta: `${j.priority_score ?? 0}%`,
      href: bagchaseHref.jobs(j.id),
    };
  });

  const threads: SearchResultItem[] = (threadsRes.data ?? []).map((t) => ({
    id: `thread-${t.id}`,
    title: t.subject || "(no subject)",
    subtitle:
      [t.from_name, t.from_email].filter(Boolean).join(" · ") ||
      t.snippet ||
      undefined,
    meta: t.needs_reply ? "Needs reply" : "Inbox",
    href: bagchaseHref.inbox({ thread: t.id }),
  }));

  const contacts: SearchResultItem[] = (contactsRes.data ?? []).map((c) => {
    const tierBadge = formatConnectionBadgeShort(
      (c.connection_tier as ConnectionTier) || "cold"
    );
    return {
      id: `contact-${c.id}`,
      title: c.name,
      subtitle: [c.title, c.company].filter(Boolean).join(" · ") || c.email || undefined,
      meta: tierBadge ?? "Network",
      href: bagchaseHref.network({ contact: c.id }),
    };
  });

  const resumes: SearchResultItem[] = (resumesRes.data ?? []).map((r) => ({
    id: `resume-${r.id}`,
    title: r.name,
    subtitle: r.is_default
      ? `Default · ${r.archetype || "Resume"}`
      : r.archetype || "Resume variant",
    meta: r.version || undefined,
    href: bagchaseHref.resumes({ variant: r.id }),
  }));

  const coverLetters: SearchResultItem[] = (coverLettersRes.data ?? []).map(
    (cl) => ({
      id: `cl-${cl.id}`,
      title: cl.title || `${cl.company} — ${cl.role}`,
      subtitle: [cl.company, cl.role].filter(Boolean).join(" · ") || undefined,
      meta: cl.status || "Draft",
      href: bagchaseHref.coverLetters({ draft: cl.id }),
    })
  );

  const payload: LiveSearchResponse = {
    query: rawQuery.trim(),
    sections: {
      opportunities,
      jobs,
      threads,
      contacts,
      resumes,
      coverLetters,
    },
  };

  return NextResponse.json(payload);
}
