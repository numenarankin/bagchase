import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isComposioConfigured,
  isExaConfigured,
  isFirecrawlConfigured,
  isSupabaseConfigured,
} from "@/lib/env";
import {
  computeInitials,
  DEFAULT_CANDIDATE_NODE,
  mapDbContactToNetworkContact,
  type DbContactRow,
} from "@/lib/network/data";
import { getHunterAccountStatus } from "@/lib/network/hunter";
import type {
  CandidateNode,
  ConnectionTier,
  ContactRelationshipEdge,
  EmailVerificationStatus,
  NetworkContact,
  NetworkIntegrationHealth,
  NetworkOpportunityOption,
  NetworkWorkspaceInitialData,
  SyncCadence,
} from "@/lib/network/types";
import { tryCreateAdminSupabaseClient } from "@/lib/supabase/admin";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";

const GRAPH_MAX_CONTACTS = 50;

export function buildEmptyIntegrationHealth(): NetworkIntegrationHealth {
  const exaEnv = isExaConfigured();
  const composioEnv = isComposioConfigured();
  return {
    linkedinCsv: {
      status: "disconnected",
      contactCount: 0,
      uniqueCompanies: 0,
      lastImportedAt: null,
    },
    gmail: {
      status: "disconnected",
      externalEmail: null,
      minedContactCount: 0,
      lastSyncedAt: null,
      autoMineGmail: true,
      composioConfigured: composioEnv,
    },
    exa: {
      status: exaEnv ? "connected" : "disconnected",
      source: exaEnv ? "server_env" : "unconfigured",
      keyLast4: null,
      autoDiscoverWarmPaths: true,
      crossReferenceAffiliations: true,
      firecrawlAvailable: isFirecrawlConfigured() || composioEnv,
    },
    hunter: {
      status: composioEnv ? "connected" : "disconnected",
      mode: composioEnv ? "composio" : "unconfigured",
      keyLast4: null,
      creditsRemaining: null,
      creditsLimit: null,
      autoVerifyEmails: true,
    },
    syncCadence: "1h",
    totalContactsCount: 0,
    lastSyncedAt: null,
  };
}

function extractAffiliationLabels(raw: unknown): string[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  const labels: string[] = [];

  if (Array.isArray(obj.schools)) {
    for (const s of obj.schools) {
      if (s && typeof s === "object") {
        const rec = s as Record<string, unknown>;
        const aliases = Array.isArray(rec.aliases) ? rec.aliases : [];
        const short = aliases.find(
          (a) => typeof a === "string" && a.trim().length >= 2 && a.trim().length <= 12
        );
        const name = String(short ?? rec.name ?? "").trim();
        if (name) labels.push(name);
      }
    }
  }
  if (Array.isArray(obj.pastEmployers)) {
    for (const e of obj.pastEmployers) {
      if (e && typeof e === "object") {
        const rec = e as Record<string, unknown>;
        const name = String(rec.name ?? "").trim();
        if (name) labels.push(name);
      }
    }
  }
  if (Array.isArray(obj.communities)) {
    for (const c of obj.communities) {
      const name = String(c ?? "").trim();
      if (name) labels.push(name);
    }
  }
  return Array.from(new Set(labels)).slice(0, 8);
}

/**
 * Loads sanitized integration health for `/network` (NEVER returns raw keys/tokens).
 */
export async function loadNetworkIntegrationHealth(
  supabase: SupabaseClient,
  userId: string
): Promise<NetworkIntegrationHealth> {
  const [
    integrationsRes,
    totalCountRes,
    csvCountRes,
    gmailCountRes,
    hunterStatus,
  ] = await Promise.all([
    supabase
      .from("connected_integrations")
      .select(
        "id, provider, status, external_email, sync_cadence, config, last_synced_at"
      )
      .eq("user_id", userId)
      .in("provider", ["linkedin_csv", "gmail", "exa_network", "hunter"]),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .contains("sources", ["linkedin_csv"]),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .contains("sources", ["gmail"]),
    getHunterAccountStatus(userId),
  ]);

  const rows = integrationsRes.data ?? [];
  const csvRow = rows.find((r) => r.provider === "linkedin_csv");
  const gmailRow = rows.find((r) => r.provider === "gmail");
  const exaRow = rows.find((r) => r.provider === "exa_network");
  const hunterRow = rows.find((r) => r.provider === "hunter");

  const csvConfig = (csvRow?.config ?? {}) as Record<string, unknown>;
  const gmailConfig = (gmailRow?.config ?? {}) as Record<string, unknown>;
  const exaConfig = (exaRow?.config ?? {}) as Record<string, unknown>;
  const hunterConfig = (hunterRow?.config ?? {}) as Record<string, unknown>;

  // Safely look up BYOK key_last4 for Exa via service_role (never returning encrypted or plaintext key)
  let exaKeyLast4: string | null = null;
  if (exaRow?.id) {
    const admin = tryCreateAdminSupabaseClient();
    if (admin) {
      const { data: sec } = await admin
        .from("integration_secrets")
        .select("key_last4")
        .eq("integration_id", exaRow.id)
        .eq("user_id", userId)
        .maybeSingle();
      if (sec?.key_last4) exaKeyLast4 = String(sec.key_last4);
    }
  }

  const exaSource = exaKeyLast4
    ? "byok"
    : isExaConfigured()
      ? "server_env"
      : "unconfigured";

  const rawCadence = String(
    exaRow?.sync_cadence ?? gmailRow?.sync_cadence ?? "1h"
  );
  const syncCadence: SyncCadence =
    rawCadence === "15m" ||
    rawCadence === "1h" ||
    rawCadence === "6h" ||
    rawCadence === "manual"
      ? rawCadence
      : "1h";

  const syncedTimestamps = [
    csvRow?.last_synced_at,
    gmailRow?.last_synced_at,
    exaRow?.last_synced_at,
  ]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .sort((a, b) => Date.parse(b) - Date.parse(a));

  const csvContactCount = csvCountRes.count ?? 0;

  return {
    linkedinCsv: {
      status:
        csvRow?.status === "connected" || csvContactCount > 0
          ? "connected"
          : "disconnected",
      contactCount: csvContactCount,
      uniqueCompanies: Number(csvConfig.uniqueCompanies ?? 0),
      lastImportedAt: csvRow?.last_synced_at ?? null,
    },
    gmail: {
      status:
        (gmailRow?.status as NetworkIntegrationHealth["gmail"]["status"]) ??
        "disconnected",
      externalEmail: gmailRow?.external_email ?? null,
      minedContactCount: gmailCountRes.count ?? 0,
      lastSyncedAt: gmailRow?.last_synced_at ?? null,
      autoMineGmail:
        typeof gmailConfig.autoMineGmail === "boolean"
          ? gmailConfig.autoMineGmail
          : true,
      composioConfigured: isComposioConfigured(),
    },
    exa: {
      status: exaSource !== "unconfigured" ? "connected" : "disconnected",
      source: exaSource,
      keyLast4: exaKeyLast4,
      autoDiscoverWarmPaths:
        typeof exaConfig.autoDiscoverWarmPaths === "boolean"
          ? exaConfig.autoDiscoverWarmPaths
          : true,
      crossReferenceAffiliations:
        typeof exaConfig.crossReferenceAffiliations === "boolean"
          ? exaConfig.crossReferenceAffiliations
          : true,
      firecrawlAvailable: isFirecrawlConfigured() || isComposioConfigured(),
    },
    hunter: {
      status:
        hunterStatus.mode !== "unconfigured" ? "connected" : "disconnected",
      mode: hunterStatus.mode,
      keyLast4: hunterStatus.keyLast4,
      creditsRemaining: hunterStatus.creditsRemaining,
      creditsLimit: hunterStatus.creditsLimit,
      autoVerifyEmails:
        typeof hunterConfig.autoVerifyEmails === "boolean"
          ? hunterConfig.autoVerifyEmails
          : true,
    },
    syncCadence,
    totalContactsCount: totalCountRes.count ?? 0,
    lastSyncedAt: syncedTimestamps[0] ?? null,
  };
}

/**
 * Loads the focused graph subgraph + relationships for a user.
 * When the user has >40 contacts (e.g., 2,000+ LinkedIn CSV rows), prioritizes
 * contacts linked to active pipeline opportunities, 2nd-deg targets, shared-affinity
 * matches, and their required 1st-degree bridges (capped at ~50 visible nodes).
 */
export async function loadGraphSubgraph(
  supabase: SupabaseClient,
  userId: string,
  filters?: {
    company?: string;
    tier?: ConnectionTier | "all";
    role?: string;
    q?: string;
  }
): Promise<{
  contacts: NetworkContact[];
  relationships: ContactRelationshipEdge[];
  companies: string[];
  opportunities: NetworkOpportunityOption[];
  totalContactsCount: number;
  graphWindowed: boolean;
}> {
  const [totalRes, oppsRes, relsRes] = await Promise.all([
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("opportunities")
      .select("id, code, company, company_domain, role, stage")
      .eq("user_id", userId)
      .not("stage", "in", "(Closed,Lost)")
      .order("priority_score", { ascending: false })
      .limit(50),
    supabase
      .from("contact_relationships")
      .select(
        "id, bridge_contact_id, target_contact_id, weight, relation_label, source, confidence"
      )
      .eq("user_id", userId)
      .order("weight", { ascending: false })
      .limit(300),
  ]);

  const totalContactsCount = totalRes.count ?? 0;
  const opportunities: NetworkOpportunityOption[] = (oppsRes.data ?? []).map(
    (o) => ({
      id: String(o.id),
      code: String(o.code ?? ""),
      company: String(o.company ?? ""),
      companyDomain: o.company_domain ? String(o.company_domain) : null,
      role: String(o.role ?? ""),
      stage: String(o.stage ?? "Saved"),
    })
  );

  const relationships: ContactRelationshipEdge[] = (relsRes.data ?? []).map(
    (r) => ({
      id: String(r.id),
      bridgeContactId: String(r.bridge_contact_id),
      targetContactId: String(r.target_contact_id),
      weight: Number(r.weight ?? 70),
      relationLabel: String(r.relation_label ?? ""),
      source: r.source as ContactRelationshipEdge["source"],
      confidence: Number(r.confidence ?? 75),
    })
  );

  // Build bridge map per target
  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();
  for (const rel of relationships) {
    const existing = bridgeMap.get(rel.targetContactId) ?? {
      bridgeIds: [],
      topRelationLabel: rel.relationLabel,
    };
    if (!existing.bridgeIds.includes(rel.bridgeContactId)) {
      existing.bridgeIds.push(rel.bridgeContactId);
    }
    bridgeMap.set(rel.targetContactId, existing);
  }

  // Fetch focused set of contacts
  let query = supabase
    .from("contacts")
    .select("*")
    .eq("user_id", userId);

  if (filters?.company && filters.company !== "all") {
    const safeCo = filters.company.replace(/[,()]/g, "");
    query = query.or(
      `company.ilike.%${safeCo}%,target_company.ilike.%${safeCo}%`
    );
  }
  if (filters?.tier && filters.tier !== "all") {
    query = query.eq("connection_tier", filters.tier);
  }
  if (filters?.role && filters.role !== "all") {
    query = query.eq("role_category", filters.role);
  }
  if (filters?.q && filters.q.trim()) {
    const safeQ = filters.q.trim().replace(/[,()]/g, "");
    query = query.or(
      `name.ilike.%${safeQ}%,company.ilike.%${safeQ}%,title.ilike.%${safeQ}%`
    );
  }

  // Prioritize opportunity-linked, non-cold decision makers, and top-strength contacts
  const { data: primaryRows } = await query
    .order("opportunity_id", { ascending: false, nullsFirst: false })
    .order("affinity_score", { ascending: false })
    .order("strength", { ascending: false })
    .limit(GRAPH_MAX_CONTACTS);

  const selectedMap = new Map<string, DbContactRow>();
  for (const row of (primaryRows ?? []) as DbContactRow[]) {
    selectedMap.set(row.id, row);
  }

  // Ensure any 1st-degree bridge referenced by a visible target is also fetched
  const missingBridgeIds = new Set<string>();
  for (const row of selectedMap.values()) {
    const bInfo = bridgeMap.get(row.id);
    if (bInfo) {
      for (const bId of bInfo.bridgeIds) {
        if (!selectedMap.has(bId)) missingBridgeIds.add(bId);
      }
    }
    if (row.preferred_bridge_id && !selectedMap.has(row.preferred_bridge_id)) {
      missingBridgeIds.add(row.preferred_bridge_id);
    }
  }

  if (missingBridgeIds.size > 0) {
    const { data: bridgeRows } = await supabase
      .from("contacts")
      .select("*")
      .eq("user_id", userId)
      .in("id", Array.from(missingBridgeIds).slice(0, 30));

    for (const row of (bridgeRows ?? []) as DbContactRow[]) {
      selectedMap.set(row.id, row);
    }
  }

  const contacts = Array.from(selectedMap.values()).map((row) =>
    mapDbContactToNetworkContact(row, bridgeMap)
  );

  // Build company options from opportunities + visible contacts
  const companySet = new Set<string>();
  for (const o of opportunities) {
    if (o.company.trim()) companySet.add(o.company.trim());
  }
  for (const c of contacts) {
    if (c.targetCompany.trim() && c.targetCompany !== "Target Company") {
      companySet.add(c.targetCompany.trim());
    }
    if (c.company.trim()) companySet.add(c.company.trim());
  }
  const companies = Array.from(companySet).sort((a, b) => a.localeCompare(b));

  return {
    contacts,
    relationships,
    companies,
    opportunities,
    totalContactsCount,
    graphWindowed: totalContactsCount > contacts.length,
  };
}

export interface DirectoryQueryParams {
  q?: string;
  company?: string;
  tier?: ConnectionTier | "all";
  role?: string;
  verificationStatus?: EmailVerificationStatus | "all";
  opportunityId?: string;
  page?: number;
  pageSize?: number;
}

export interface DirectoryQueryResult {
  contacts: NetworkContact[];
  relationships: ContactRelationshipEdge[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Server-side paginated Directory query backed by `pg_trgm` / btree indexes
 * so 2,000+ imported LinkedIn connections scroll and filter cleanly.
 */
export async function queryDirectoryContacts(
  supabase: SupabaseClient,
  userId: string,
  params: DirectoryQueryParams
): Promise<DirectoryQueryResult> {
  const pageSize = Math.min(100, Math.max(10, params.pageSize ?? 50));
  const page = Math.max(1, params.page ?? 1);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("contacts")
    .select("*", { count: "exact" })
    .eq("user_id", userId);

  if (params.company && params.company !== "all") {
    const safeCo = params.company.replace(/[,()]/g, "");
    query = query.or(
      `company.ilike.%${safeCo}%,target_company.ilike.%${safeCo}%`
    );
  }
  if (params.tier && params.tier !== "all") {
    query = query.eq("connection_tier", params.tier);
  }
  if (params.role && params.role !== "all") {
    query = query.eq("role_category", params.role);
  }
  if (params.verificationStatus && params.verificationStatus !== "all") {
    query = query.eq("email_verification_status", params.verificationStatus);
  }
  if (params.opportunityId) {
    query = query.eq("opportunity_id", params.opportunityId);
  }
  if (params.q && params.q.trim()) {
    const safeQ = params.q.trim().replace(/[,()]/g, "");
    query = query.or(
      `name.ilike.%${safeQ}%,company.ilike.%${safeQ}%,title.ilike.%${safeQ}%,email.ilike.%${safeQ}%`
    );
  }

  const { data: rows, count } = await query
    .order("affinity_score", { ascending: false })
    .order("strength", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, to);

  const pageRows = (rows ?? []) as DbContactRow[];
  const pageIds = pageRows.map((r) => r.id);

  let relationships: ContactRelationshipEdge[] = [];
  const bridgeMap = new Map<
    string,
    { bridgeIds: string[]; topRelationLabel?: string }
  >();

  if (pageIds.length > 0) {
    const { data: relRows } = await supabase
      .from("contact_relationships")
      .select(
        "id, bridge_contact_id, target_contact_id, weight, relation_label, source, confidence"
      )
      .eq("user_id", userId)
      .in("target_contact_id", pageIds);

    relationships = (relRows ?? []).map((r) => ({
      id: String(r.id),
      bridgeContactId: String(r.bridge_contact_id),
      targetContactId: String(r.target_contact_id),
      weight: Number(r.weight ?? 70),
      relationLabel: String(r.relation_label ?? ""),
      source: r.source as ContactRelationshipEdge["source"],
      confidence: Number(r.confidence ?? 75),
    }));

    for (const rel of relationships) {
      const existing = bridgeMap.get(rel.targetContactId) ?? {
        bridgeIds: [],
        topRelationLabel: rel.relationLabel,
      };
      if (!existing.bridgeIds.includes(rel.bridgeContactId)) {
        existing.bridgeIds.push(rel.bridgeContactId);
      }
      bridgeMap.set(rel.targetContactId, existing);
    }
  }

  const totalCount = count ?? pageRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    contacts: pageRows.map((r) => mapDbContactToNetworkContact(r, bridgeMap)),
    relationships,
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

/**
 * Primary server loader for `app/network/page.tsx`.
 * Safe to call when Supabase is not configured yet (returns clean setup_required payload).
 */
export async function loadNetworkWorkspaceData(): Promise<NetworkWorkspaceInitialData> {
  if (!isSupabaseConfigured()) {
    return {
      persistenceMode: "setup_required",
      setupReason:
        "Supabase environment variables are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local to load your network graph.",
      candidateNode: DEFAULT_CANDIDATE_NODE,
      contacts: [],
      relationships: [],
      companies: [],
      opportunities: [],
      totalContactsCount: 0,
      graphWindowed: false,
      integrations: buildEmptyIntegrationHealth(),
    };
  }

  const supabase = await tryCreateServerSupabaseClient();
  if (!supabase) {
    return {
      persistenceMode: "setup_required",
      setupReason: "Supabase server client could not be initialized.",
      candidateNode: DEFAULT_CANDIDATE_NODE,
      contacts: [],
      relationships: [],
      companies: [],
      opportunities: [],
      totalContactsCount: 0,
      graphWindowed: false,
      integrations: buildEmptyIntegrationHealth(),
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      persistenceMode: "unauthenticated",
      setupReason: "Sign in to access your network graph and contact enrichment.",
      candidateNode: DEFAULT_CANDIDATE_NODE,
      contacts: [],
      relationships: [],
      companies: [],
      opportunities: [],
      totalContactsCount: 0,
      graphWindowed: false,
      integrations: buildEmptyIntegrationHealth(),
    };
  }

  const [profileRes, graphData, integrations] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, headline, location, affiliations")
      .eq("id", user.id)
      .maybeSingle(),
    loadGraphSubgraph(supabase, user.id),
    loadNetworkIntegrationHealth(supabase, user.id),
  ]);

  const profile = profileRes.data;
  const fullName =
    profile?.full_name?.trim() ||
    user.email?.split("@")[0] ||
    "You";

  const candidateNode: CandidateNode = {
    id: "you",
    name: fullName,
    initials: computeInitials(fullName),
    title: profile?.headline?.trim() || "Executive Assistant Search",
    location: profile?.location?.trim() || "",
    affiliationLabels: extractAffiliationLabels(profile?.affiliations),
  };

  return {
    persistenceMode: "supabase",
    setupReason: null,
    candidateNode,
    contacts: graphData.contacts,
    relationships: graphData.relationships,
    companies: graphData.companies,
    opportunities: graphData.opportunities,
    totalContactsCount: graphData.totalContactsCount,
    graphWindowed: graphData.graphWindowed,
    integrations,
  };
}
