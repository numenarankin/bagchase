import type {
  AffinityReason,
  CandidateNode,
  ConnectionTier,
  ContactPersona,
  ContactRelationshipEdge,
  ContactSource,
  EmailVerificationStatus,
  GraphEdge,
  NetworkContact,
  OutreachStatus,
  RoleCategory,
  VoiceProfile,
} from "@/lib/network/types";

export * from "@/lib/network/types";

export const ROLE_CATEGORIES: RoleCategory[] = [
  "Target Executive",
  "Chief of Staff",
  "Hiring Manager",
  "Head of People / Recruiter",
  "Warm Bridge",
  "Peer / Operator",
];

export const CONNECTION_TIERS: Array<{
  value: ConnectionTier;
  label: string;
  shortLabel: string;
}> = [
  { value: "direct_1st", label: "1st-Degree", shortLabel: "1st-deg" },
  {
    value: "inferred_2nd_bridge",
    label: "2nd-Degree Bridge",
    shortLabel: "2nd-deg",
  },
  {
    value: "shared_affinity",
    label: "Shared Affinity",
    shortLabel: "Affinity",
  },
  { value: "cold", label: "Cold", shortLabel: "Cold" },
];

export const VOICE_PROFILES: VoiceProfile[] = [
  "Crisp Operator",
  "Warm & Direct",
  "Executive Brief",
];

export const OUTREACH_STATUSES: OutreachStatus[] = [
  "Not Contacted",
  "Draft Ready",
  "Sequenced",
  "Intro Requested",
  "Replied",
  "Bounced",
];

export const DEFAULT_CANDIDATE_NODE: CandidateNode = {
  id: "you",
  name: "You",
  initials: "ME",
  title: "Executive Assistant Search",
  location: "",
  affiliationLabels: [],
};

const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "fastmail.com",
  "hey.com",
]);

export function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function normalizeDomain(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  let host = trimmed;
  if (trimmed.includes("@")) {
    host = trimmed.split("@").pop() ?? "";
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
      host = trimmed;
    }
  } else if (trimmed.includes("/")) {
    host = trimmed.split("/")[0] ?? "";
  }

  host = host.replace(/^www\./, "").replace(/[^a-z0-9.-]/g, "");
  if (!host || !host.includes(".") || PERSONAL_DOMAINS.has(host)) {
    return null;
  }
  return host;
}

export function extractDomainFromEmail(email?: string | null): string | null {
  if (!email || !email.includes("@")) return null;
  return normalizeDomain(email);
}

export function getLinkedInUrl(handleOrUrl?: string | null): string | null {
  const clean = (handleOrUrl ?? "").trim();
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("linkedin.com/") || clean.startsWith("www.linkedin.com/")) {
    return `https://${clean}`;
  }
  if (clean.startsWith("in/")) return `https://www.linkedin.com/${clean}`;
  return `https://www.linkedin.com/in/${clean.replace(/^\/+/, "")}`;
}

export function extractLinkedInHandle(urlOrHandle?: string | null): string {
  const clean = (urlOrHandle ?? "").trim();
  if (!clean) return "";
  const match = clean.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (match?.[1]) return `in/${match[1].toLowerCase()}`;
  if (clean.startsWith("in/")) return clean;
  return clean.replace(/^\/+/, "");
}

export function inferRoleCategoryFromTitle(title: string): {
  roleCategory: RoleCategory;
  persona: ContactPersona;
} {
  const lower = title.toLowerCase();
  if (
    /\b(chief of staff|cos\b|vp of operations|vp operations|head of operations|director of operations|business operations)\b/.test(
      lower
    )
  ) {
    return { roleCategory: "Chief of Staff", persona: "chief_of_staff" };
  }
  if (
    /\b(ceo|coo|cfo|cto|cpo|cmo|founder|co-founder|president|managing partner|general partner|managing director|executive chair|chief executive|chief operating)\b/.test(
      lower
    )
  ) {
    return { roleCategory: "Target Executive", persona: "target_exec" };
  }
  if (
    /\b(recruiter|recruiting|talent|people ops|head of people|vp people|chief people|hr\b|human resources)\b/.test(
      lower
    )
  ) {
    return { roleCategory: "Head of People / Recruiter", persona: "recruiter" };
  }
  if (/\b(vp|vice president|director|head of|manager|lead)\b/.test(lower)) {
    return { roleCategory: "Hiring Manager", persona: "hiring_manager" };
  }
  return { roleCategory: "Peer / Operator", persona: "peer" };
}

export function normalizeRoleCategory(raw?: string | null, title = ""): RoleCategory {
  const val = (raw ?? "").trim();
  if (ROLE_CATEGORIES.includes(val as RoleCategory)) {
    return val as RoleCategory;
  }
  if (val === "Executive") return "Target Executive";
  if (val === "Recruiter") return "Head of People / Recruiter";
  if (val === "Engineer") return "Peer / Operator";
  if (val === "Hiring Manager") return "Hiring Manager";
  return inferRoleCategoryFromTitle(title).roleCategory;
}

export function formatRelativeTouchpoint(
  isoDate?: string | null,
  fallbackLabel?: string | null
): string {
  if (fallbackLabel && fallbackLabel.trim()) {
    return fallbackLabel.trim();
  }
  if (!isoDate) return "No touchpoints yet";
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return "No touchpoints yet";
  const diffMs = Date.now() - ts;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 2) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  return `${Math.floor(diffMonths / 12)}y ago`;
}

export function tierRank(tier: ConnectionTier): number {
  switch (tier) {
    case "direct_1st":
      return 4;
    case "inferred_2nd_bridge":
      return 3;
    case "shared_affinity":
      return 2;
    case "cold":
    default:
      return 1;
  }
}

export function getPrimaryAffinityLabel(contact: NetworkContact): string | null {
  const first = contact.affinityReasons[0];
  if (first?.label) return first.label;
  return null;
}

export function buildGraphEdges(
  contacts: NetworkContact[],
  relationships: ContactRelationshipEdge[] = []
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const relByPair = new Map<string, ContactRelationshipEdge>();

  for (const rel of relationships) {
    relByPair.set(`${rel.bridgeContactId}::${rel.targetContactId}`, rel);
  }

  for (const contact of contacts) {
    if (contact.connectionTier === "direct_1st") {
      edges.push({
        id: `edge-you-${contact.id}`,
        sourceId: "you",
        targetId: contact.id,
        weight: contact.strength,
        relationLabel: contact.sharedContext || "1st-degree connection",
        kind: "direct",
      });
    } else if (contact.connectionTier === "inferred_2nd_bridge") {
      for (const bridgeId of contact.bridgeIds) {
        const bridge = byId.get(bridgeId);
        if (!bridge) continue;
        const rel = relByPair.get(`${bridgeId}::${contact.id}`);
        edges.push({
          id: `edge-${bridgeId}-${contact.id}`,
          sourceId: bridgeId,
          targetId: contact.id,
          weight:
            rel?.weight ?? Math.round((bridge.strength + contact.strength) / 2),
          relationLabel:
            rel?.relationLabel ??
            contact.bridgeContext ??
            contact.sharedContext ??
            `Connected via ${bridge.name}`,
          kind: "bridge",
        });
      }
    } else if (contact.connectionTier === "shared_affinity") {
      const affinityLabel = getPrimaryAffinityLabel(contact) ?? "Shared Affinity";
      edges.push({
        id: `edge-affinity-${contact.id}`,
        sourceId: "you",
        targetId: contact.id,
        weight: Math.max(45, contact.affinityScore || contact.strength),
        relationLabel:
          contact.affinityReasons[0]?.detail ||
          contact.sharedContext ||
          affinityLabel,
        kind: "shared_affinity",
        affinityLabel,
      });
    }
  }

  return edges;
}

export interface WarmPathSummary {
  nodeIds: string[];
  edgeIds: string[];
  bridge: NetworkContact | null;
  alternateBridges: NetworkContact[];
  affinityReason: AffinityReason | null;
  hopsLabel: string;
  tierLabel: string;
}

export function resolveWarmPath(
  selected: NetworkContact | null,
  contactsById: Map<string, NetworkContact>,
  preferredBridgeId?: string | null
): WarmPathSummary {
  if (!selected) {
    return {
      nodeIds: ["you"],
      edgeIds: [],
      bridge: null,
      alternateBridges: [],
      affinityReason: null,
      hopsLabel: "Select a contact to inspect connection & affinity path",
      tierLabel: "",
    };
  }

  if (selected.connectionTier === "direct_1st") {
    return {
      nodeIds: ["you", selected.id],
      edgeIds: [`edge-you-${selected.id}`],
      bridge: null,
      alternateBridges: [],
      affinityReason: selected.affinityReasons[0] ?? null,
      hopsLabel: `You → ${selected.name} (1st-degree)`,
      tierLabel: "Direct · 1 hop",
    };
  }

  if (selected.connectionTier === "inferred_2nd_bridge") {
    const bridges = selected.bridgeIds
      .map((id) => contactsById.get(id))
      .filter((b): b is NetworkContact => Boolean(b));

    const effectivePref = preferredBridgeId ?? selected.preferredBridgeId;
    const activeBridge =
      (effectivePref
        ? bridges.find((b) => b.id === effectivePref)
        : undefined) ??
      bridges[0] ??
      null;

    if (activeBridge) {
      return {
        nodeIds: ["you", activeBridge.id, selected.id],
        edgeIds: [
          `edge-you-${activeBridge.id}`,
          `edge-${activeBridge.id}-${selected.id}`,
        ],
        bridge: activeBridge,
        alternateBridges: bridges,
        affinityReason: selected.affinityReasons[0] ?? null,
        hopsLabel: `You → ${activeBridge.name} → ${selected.name}`,
        tierLabel: "Warm bridge · 2 hops",
      };
    }
  }

  if (selected.connectionTier === "shared_affinity") {
    const primaryReason = selected.affinityReasons[0] ?? {
      kind: "community" as const,
      label: "Shared Affinity",
      detail: selected.sharedContext || "Shared background affiliation",
    };
    return {
      nodeIds: ["you", selected.id],
      edgeIds: [`edge-affinity-${selected.id}`],
      bridge: null,
      alternateBridges: [],
      affinityReason: primaryReason,
      hopsLabel: `You → [${primaryReason.label}] → ${selected.name}`,
      tierLabel: `Shared Affinity · ${primaryReason.label}`,
    };
  }

  return {
    nodeIds: ["you", selected.id],
    edgeIds: [],
    bridge: null,
    alternateBridges: [],
    affinityReason: null,
    hopsLabel: `You → ${selected.name} (Cold · Exa research hook)`,
    tierLabel: "Cold · Direct outreach",
  };
}

export interface DbContactRow {
  id: string;
  name: string;
  initials: string | null;
  title: string | null;
  company: string | null;
  company_domain: string | null;
  target_company: string | null;
  bridged_companies: string[] | null;
  location: string | null;
  connection_tier: ConnectionTier | null;
  affinity_score: number | null;
  affinity_reasons: unknown;
  role_category: string | null;
  persona: ContactPersona | null;
  strength: number | null;
  response_likelihood_label: string | null;
  shared_context: string | null;
  mutual_count: number | null;
  target_role: string | null;
  opportunity_id: string | null;
  outreach_status: OutreachStatus | null;
  last_touchpoint_label: string | null;
  last_touchpoint_at: string | null;
  linkedin_handle: string | null;
  linkedin_url: string | null;
  email: string | null;
  email_verification_status: EmailVerificationStatus | null;
  hunter_confidence: number | null;
  hunter_verified_at: string | null;
  source: ContactSource | null;
  sources: string[] | null;
  signals: unknown;
  preferred_bridge_id: string | null;
  connected_on: string | null;
}

export function parseAffinityReasons(raw: unknown): AffinityReason[] {
  if (!Array.isArray(raw)) return [];
  const validKinds = new Set([
    "school",
    "past_employer",
    "city",
    "community",
    "direct_colleague",
    "bridge",
  ]);
  const out: AffinityReason[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const kind = String(rec.kind ?? "");
    const label = String(rec.label ?? "").trim();
    const detail = String(rec.detail ?? "").trim();
    if (validKinds.has(kind) && label) {
      out.push({
        kind: kind as AffinityReason["kind"],
        label,
        detail: detail || label,
      });
    }
  }
  return out;
}

export function parseStringSignals(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object" && "label" in item) {
        return String((item as Record<string, unknown>).label ?? "").trim();
      }
      return "";
    })
    .filter(Boolean);
}

export function mapDbContactToNetworkContact(
  row: DbContactRow,
  bridgeMap?: Map<string, { bridgeIds: string[]; topRelationLabel?: string }>
): NetworkContact {
  const tier: ConnectionTier = row.connection_tier ?? "cold";
  const title = row.title ?? "";
  const company = row.company ?? "";
  const relInfo = bridgeMap?.get(row.id);
  const bridgeIds = relInfo?.bridgeIds ?? [];
  const affinityReasons = parseAffinityReasons(row.affinity_reasons);
  const signals = parseStringSignals(row.signals);
  const strength = typeof row.strength === "number" ? row.strength : 50;
  const affinityScore =
    typeof row.affinity_score === "number" ? row.affinity_score : 0;

  const defaultResponseLabel =
    tier === "direct_1st"
      ? `${Math.min(95, Math.max(60, strength))}% likely`
      : tier === "inferred_2nd_bridge"
        ? "Warm bridge path"
        : tier === "shared_affinity"
          ? `${affinityReasons[0]?.label ?? "Shared affinity"} angle`
          : "Cold · Hook-led";

  const source: ContactSource = row.source ?? "manual";
  const rawSources = Array.isArray(row.sources) ? row.sources : [];
  const sources = Array.from(
    new Set([
      source,
      ...rawSources.filter((s): s is ContactSource =>
        ["gmail", "exa", "hunter", "linkedin_csv", "manual"].includes(s)
      ),
    ])
  );

  return {
    id: row.id,
    name: row.name,
    initials: row.initials?.trim() || computeInitials(row.name),
    title,
    company,
    companyDomain: row.company_domain ?? extractDomainFromEmail(row.email),
    targetCompany: row.target_company?.trim() || company || "Target Company",
    bridgedCompanies: Array.isArray(row.bridged_companies)
      ? row.bridged_companies
      : [],
    location: row.location ?? "",
    connectionTier: tier,
    affinityScore,
    affinityReasons,
    roleCategory: normalizeRoleCategory(row.role_category, title),
    persona: row.persona ?? inferRoleCategoryFromTitle(title).persona,
    strength,
    responseLikelihood: row.response_likelihood_label || defaultResponseLabel,
    sharedContext: row.shared_context ?? "",
    bridgeContext: relInfo?.topRelationLabel,
    mutualCount: row.mutual_count ?? 0,
    bridgeIds,
    preferredBridgeId: row.preferred_bridge_id ?? null,
    targetRole: row.target_role ?? "",
    opportunityId: row.opportunity_id ?? null,
    outreachStatus: row.outreach_status ?? "Not Contacted",
    lastTouchpoint: formatRelativeTouchpoint(
      row.last_touchpoint_at,
      row.last_touchpoint_label
    ),
    lastTouchpointAt: row.last_touchpoint_at ?? null,
    linkedinHandle:
      row.linkedin_handle?.trim() || extractLinkedInHandle(row.linkedin_url),
    linkedinUrl: row.linkedin_url ?? getLinkedInUrl(row.linkedin_handle),
    email: row.email ?? null,
    emailVerificationStatus: row.email_verification_status ?? "unverified",
    hunterConfidence: row.hunter_confidence ?? null,
    hunterVerifiedAt: row.hunter_verified_at ?? null,
    source,
    sources,
    signals,
    connectedOn: row.connected_on ?? null,
  };
}
