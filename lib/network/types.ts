export type ConnectionTier =
  | "direct_1st"
  | "inferred_2nd_bridge"
  | "shared_affinity"
  | "cold";

export type AffinityReasonKind =
  | "school"
  | "past_employer"
  | "city"
  | "community"
  | "direct_colleague"
  | "bridge";

export interface AffinityReason {
  kind: AffinityReasonKind;
  label: string;
  detail: string;
}

export type EmailVerificationStatus =
  | "unverified"
  | "valid"
  | "accept_all"
  | "invalid"
  | "bounced";

export type ContactPersona =
  | "target_exec"
  | "chief_of_staff"
  | "hiring_manager"
  | "recruiter"
  | "warm_bridge"
  | "peer";

export type RoleCategory =
  | "Target Executive"
  | "Chief of Staff"
  | "Hiring Manager"
  | "Head of People / Recruiter"
  | "Warm Bridge"
  | "Peer / Operator";

export type OutreachStatus =
  | "Not Contacted"
  | "Draft Ready"
  | "Sequenced"
  | "Intro Requested"
  | "Replied"
  | "Bounced";

export type ContactSource =
  | "gmail"
  | "exa"
  | "hunter"
  | "linkedin_csv"
  | "manual";

export type OutreachMode =
  | "direct"
  | "warm-intro"
  | "referral"
  | "shared-affinity"
  | "follow-up";

export type VoiceProfile =
  | "Crisp Operator"
  | "Warm & Direct"
  | "Executive Brief";

export type SyncCadence = "15m" | "1h" | "6h" | "manual";

export interface CandidateNode {
  id: "you";
  name: string;
  initials: string;
  title: string;
  location: string;
  affiliationLabels: string[];
}

export interface NetworkContact {
  id: string;
  name: string;
  initials: string;
  title: string;
  company: string;
  companyDomain: string | null;
  targetCompany: string;
  bridgedCompanies: string[];
  location: string;
  connectionTier: ConnectionTier;
  affinityScore: number;
  affinityReasons: AffinityReason[];
  roleCategory: RoleCategory;
  persona: ContactPersona | null;
  strength: number;
  responseLikelihood: string;
  sharedContext: string;
  bridgeContext?: string;
  mutualCount: number;
  bridgeIds: string[];
  preferredBridgeId: string | null;
  targetRole: string;
  opportunityId: string | null;
  outreachStatus: OutreachStatus;
  lastTouchpoint: string;
  lastTouchpointAt: string | null;
  linkedinHandle: string;
  linkedinUrl: string | null;
  email: string | null;
  emailVerificationStatus: EmailVerificationStatus;
  hunterConfidence: number | null;
  hunterVerifiedAt: string | null;
  source: ContactSource;
  sources: ContactSource[];
  signals: string[];
  connectedOn: string | null;
}

export interface ContactRelationshipEdge {
  id: string;
  bridgeContactId: string;
  targetContactId: string;
  weight: number;
  relationLabel: string;
  source: "gmail_cc" | "exa_overlap" | "linkedin_csv" | "manual";
  confidence: number;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  weight: number;
  relationLabel: string;
  kind: "direct" | "bridge" | "shared_affinity";
  affinityLabel?: string;
}

export interface NetworkOpportunityOption {
  id: string;
  code: string;
  company: string;
  companyDomain: string | null;
  role: string;
  stage: string;
}

export interface NetworkIntegrationHealth {
  linkedinCsv: {
    status: "connected" | "disconnected";
    contactCount: number;
    uniqueCompanies: number;
    lastImportedAt: string | null;
  };
  gmail: {
    status: "connected" | "disconnected" | "reauth_required" | "error";
    externalEmail: string | null;
    minedContactCount: number;
    lastSyncedAt: string | null;
    autoMineGmail: boolean;
    composioConfigured: boolean;
  };
  exa: {
    status: "connected" | "disconnected";
    source: "server_env" | "byok" | "unconfigured";
    keyLast4: string | null;
    autoDiscoverWarmPaths: boolean;
    crossReferenceAffiliations: boolean;
    firecrawlAvailable: boolean;
  };
  hunter: {
    status: "connected" | "disconnected";
    mode: "direct_env" | "direct_byok" | "composio" | "unconfigured";
    keyLast4: string | null;
    creditsRemaining: number | null;
    creditsLimit: number | null;
    autoVerifyEmails: boolean;
  };
  syncCadence: SyncCadence;
  totalContactsCount: number;
  lastSyncedAt: string | null;
}

export interface NetworkWorkspaceInitialData {
  persistenceMode: "supabase" | "setup_required" | "unauthenticated";
  setupReason: string | null;
  candidateNode: CandidateNode;
  contacts: NetworkContact[];
  relationships: ContactRelationshipEdge[];
  companies: string[];
  opportunities: NetworkOpportunityOption[];
  totalContactsCount: number;
  graphWindowed: boolean;
  integrations: NetworkIntegrationHealth;
}
