import {
  CANDIDATE_PROFILE,
  CANONICAL_OPPORTUNITIES,
} from "@/lib/bagchase/canonical";

export type TargetCompany = string;

export type ContactDegree = 1 | 2;

export type RoleCategory =
  | "Hiring Manager"
  | "Engineer"
  | "Recruiter"
  | "Executive";

export type OutreachStatus = "Not Contacted" | "Intro Requested" | "Replied";

export type DataSource = "Unipile" | "GTM API" | "Unipile + GTM";

export type VoiceProfile =
  | "Crisp Operator"
  | "Warm Craftsman"
  | "Technical Memo";

export type OutreachTone = VoiceProfile;

export type OutreachMode = "warm-intro" | "referral";

export interface NetworkContact {
  id: string;
  name: string;
  initials: string;
  title: string;
  company: string;
  /** Primary target company this contact belongs to or bridges into. */
  targetCompany: TargetCompany;
  /** Additional target companies this bridge can introduce into. */
  bridgedCompanies?: TargetCompany[];
  location: string;
  degree: ContactDegree;
  roleCategory: RoleCategory;
  /** Relationship strength score (0-100). */
  strength: number;
  /** Response probability label derived from Unipile interaction cadence. */
  responseLikelihood: string;
  /** Shared history or org relationship context. */
  sharedContext: string;
  /** Context between the bridge contact and this 2nd-degree target. */
  bridgeContext?: string;
  mutualCount: number;
  /** Ordered 1st-degree bridge contact IDs that connect to this 2nd-degree target. */
  bridgeIds: string[];
  targetRole: string;
  outreachStatus: OutreachStatus;
  lastTouchpoint: string;
  linkedinHandle: string;
  email?: string;
  emailVerified: boolean;
  source: DataSource;
  signals: string[];
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  weight: number;
  relationLabel: string;
}

export interface IntegrationSettings {
  unipileConnected: boolean;
  unipileAccountHandle: string;
  unipileAccountId: string;
  unipileApiKey: string;
  gtmConnected: boolean;
  gtmApiKey: string;
  syncCadence: "15m" | "1h" | "6h" | "manual";
  syncLinkedinMessages: boolean;
  autoDiscoverWarmPaths: boolean;
  enrichOrgCharts: boolean;
}

export const TARGET_COMPANIES: TargetCompany[] = [
  "Anthropic",
  "Stripe",
  "Linear",
  "Vercel",
];

export const ROLE_CATEGORIES: RoleCategory[] = [
  "Hiring Manager",
  "Engineer",
  "Recruiter",
  "Executive",
];

export const VOICE_PROFILES: VoiceProfile[] = [
  "Crisp Operator",
  "Warm Craftsman",
  "Technical Memo",
];

export const CANDIDATE_NODE = {
  id: "you",
  name: CANDIDATE_PROFILE.name,
  initials: CANDIDATE_PROFILE.initials,
  title: "Staff Product & Systems",
  location: CANDIDATE_PROFILE.location,
};

export const INITIAL_INTEGRATION_SETTINGS: IntegrationSettings = {
  unipileConnected: true,
  unipileAccountHandle: "linkedin.com/in/alex-rivera-eng",
  unipileAccountId: "unip_acc_9f42c81a",
  unipileApiKey: "uni_live_9f42c81a3d0b5e717e4b",
  gtmConnected: true,
  gtmApiKey: "gtm_prod_4c88e102a7f39b1d3a9c",
  syncCadence: "1h",
  syncLinkedinMessages: true,
  autoDiscoverWarmPaths: true,
  enrichOrgCharts: true,
};

export function findCanonicalOpportunity(company: string) {
  const normalized = company.trim().toLowerCase();
  return CANONICAL_OPPORTUNITIES.find(
    (opp) => opp.company.toLowerCase() === normalized
  );
}

export function getContactEmail(contact: NetworkContact): string {
  if (contact.email) return contact.email;
  const domain = contact.company.toLowerCase().replace(/[^a-z0-9]/g, "") + ".com";
  const handle = contact.name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, ".");
  return `${handle}@${domain}`;
}

export function getLinkedInUrl(handle: string): string {
  const clean = handle.trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith("linkedin.com/")) return `https://${clean}`;
  if (clean.startsWith("in/")) return `https://linkedin.com/${clean}`;
  return `https://linkedin.com/in/${clean.replace(/^\/+/, "")}`;
}

export const INITIAL_CONTACTS: NetworkContact[] = [
  // 1st-degree bridge contacts
  {
    id: "bridge-maya",
    name: "Maya Lin",
    initials: "ML",
    title: "Staff Software Engineer",
    company: "Anthropic",
    targetCompany: "Anthropic",
    bridgedCompanies: ["Anthropic"],
    location: "San Francisco, CA",
    degree: 1,
    roleCategory: "Engineer",
    strength: 94,
    responseLikelihood: "92% likely",
    sharedContext: "Worked together at Figma · 2022–2024",
    mutualCount: 41,
    bridgeIds: [],
    targetRole: "Staff Product Engineer",
    outreachStatus: "Replied",
    lastTouchpoint: "Replied 3h ago via LinkedIn DM",
    linkedinHandle: "in/maya-lin-systems",
    email: "maya.lin@anthropic.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Active LinkedIn thread synced via Unipile (Nov 29)",
      "Collaborates directly with Claude Code hiring panel",
      "Strong endorsement overlap on TypeScript & AI Systems",
    ],
  },
  {
    id: "bridge-jordan",
    name: "Jordan Hayes",
    initials: "JH",
    title: "Engineering Manager, Billing",
    company: "Stripe",
    targetCompany: "Stripe",
    bridgedCompanies: ["Stripe"],
    location: "San Francisco, CA",
    degree: 1,
    roleCategory: "Hiring Manager",
    strength: 93,
    responseLikelihood: "91% likely",
    sharedContext: "Former squad partner at Plaid · 2020–2022",
    mutualCount: 38,
    bridgeIds: [],
    targetRole: "Staff Engineer, Billing UI",
    outreachStatus: "Replied",
    lastTouchpoint: "Debrief call · Yesterday",
    linkedinHandle: "in/jordan-hayes-stripe",
    email: "jordan.hayes@stripe.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Direct 1st-degree referral sponsor for Billing UI offer",
      "2 warm 2nd-degree routes unlocked inside Stripe Billing & Checkout",
      "High responsiveness on past architecture catch-ups",
    ],
  },
  {
    id: "bridge-jonas",
    name: "Jonas Lindqvist",
    initials: "JL",
    title: "Engineering Lead, Sync",
    company: "Linear",
    targetCompany: "Linear",
    bridgedCompanies: ["Linear"],
    location: "Remote (US / EU)",
    degree: 1,
    roleCategory: "Hiring Manager",
    strength: 86,
    responseLikelihood: "84% likely",
    sharedContext: "SF Local-First Systems Meetup & YC W21",
    mutualCount: 24,
    bridgeIds: [],
    targetRole: "Senior Product Engineer",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Exchanged DMs · 1mo ago",
    linkedinHandle: "in/jonas-lindqvist-dev",
    email: "jonas@linear.app",
    emailVerified: true,
    source: "Unipile",
    signals: [
      "Directly influences Product Engineering interview loops",
      "Commented on your local-first state post last month",
      "Direct 1st-degree referral path open",
    ],
  },
  {
    id: "bridge-priya",
    name: "Priya Nair",
    initials: "PN",
    title: "DX Engineering Lead",
    company: "Vercel",
    targetCompany: "Vercel",
    bridgedCompanies: ["Vercel"],
    location: "San Francisco, CA",
    degree: 1,
    roleCategory: "Hiring Manager",
    strength: 91,
    responseLikelihood: "89% likely",
    sharedContext: "Co-spoke at Next.js Conf · 2024",
    mutualCount: 36,
    bridgeIds: [],
    targetRole: "Staff DX Engineer",
    outreachStatus: "Intro Requested",
    lastTouchpoint: "Drafting preview trace notes · Today",
    linkedinHandle: "in/priya-nair-dx",
    email: "priya@vercel.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Hiring lead for Staff DX Engineer & build trace diagnostics",
      "2 warm 2nd-degree routes unlocked across Vercel DX & AI SDK",
      "Active Gmail draft ready in Inbox",
    ],
  },
  {
    id: "bridge-marcus",
    name: "Marcus Vance",
    initials: "MV",
    title: "Principal Frontend Engineer",
    company: "Vercel",
    targetCompany: "Vercel",
    bridgedCompanies: ["Vercel"],
    location: "New York, NY",
    degree: 1,
    roleCategory: "Engineer",
    strength: 89,
    responseLikelihood: "86% likely",
    sharedContext: "Co-built open-source design system · 2023",
    mutualCount: 29,
    bridgeIds: [],
    targetRole: "Staff DX Engineer",
    outreachStatus: "Intro Requested",
    lastTouchpoint: "Intro note sent · Yesterday",
    linkedinHandle: "in/marcus-vance-ui",
    email: "marcus@vercel.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Reports into Liam Takahashi's AI SDK & DX group",
      "Frequent GitHub & LinkedIn engagement in past 60d",
      "Unipile DM read receipt detected 5h ago",
    ],
  },
  {
    id: "bridge-rachel",
    name: "Rachel Kim",
    initials: "RK",
    title: "Director of Engineering",
    company: "Datadog",
    targetCompany: "Stripe",
    bridgedCompanies: ["Stripe", "Vercel"],
    location: "Seattle, WA",
    degree: 1,
    roleCategory: "Executive",
    strength: 82,
    responseLikelihood: "79% likely",
    sharedContext: "Stripe Alumni Mentor Circle · 2021",
    mutualCount: 52,
    bridgeIds: [],
    targetRole: "Staff Engineer, Billing UI",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Congratulated on launch · 2mo ago",
    linkedinHandle: "in/rachel-kim-eng",
    email: "rachel.kim@datadoghq.com",
    emailVerified: true,
    source: "GTM API",
    signals: [
      "Executive bridge to Stripe VP of Developer Infra",
      "Secondary warm path to Vercel Lead Engineering Recruiter",
      "Verified executive email via GTM API org-graph",
    ],
  },

  // 2nd-degree target contacts
  {
    id: "target-elena",
    name: "Elena Rostova",
    initials: "ER",
    title: "Engineering Manager, Claude Code",
    company: "Anthropic",
    targetCompany: "Anthropic",
    location: "San Francisco, CA",
    degree: 2,
    roleCategory: "Hiring Manager",
    strength: 92,
    responseLikelihood: "87% via Maya",
    sharedContext: "Worked together at Figma · 2022–2024 (via Maya Lin)",
    bridgeContext: "Partnered with Maya Lin on Agentic Runtime releases",
    mutualCount: 14,
    bridgeIds: ["bridge-maya"],
    targetRole: "Staff Product Engineer",
    outreachStatus: "Replied",
    lastTouchpoint: "Maya introduced you · Yesterday",
    linkedinHandle: "in/elena-rostova-ai",
    email: "elena@anthropic.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Confirmed hiring manager for Staff Product Engineer (96% match)",
      "Posted about scaling agentic IDE surfaces 4 days ago",
      "GTM API org-chart confirms 2 open Staff+ headcount slots",
    ],
  },
  {
    id: "target-derek",
    name: "Derek Sato",
    initials: "DS",
    title: "Recruiting Lead, Product Eng",
    company: "Anthropic",
    targetCompany: "Anthropic",
    location: "San Francisco, CA",
    degree: 2,
    roleCategory: "Recruiter",
    strength: 80,
    responseLikelihood: "84% via Maya",
    sharedContext: "Applied AI hiring partner (via Maya Lin)",
    bridgeContext: "Dedicated Staff+ recruiter for Maya's product org",
    mutualCount: 9,
    bridgeIds: ["bridge-maya"],
    targetRole: "Staff Product Engineer",
    outreachStatus: "Replied",
    lastTouchpoint: "Confirmed Dec 6 final loop · Today",
    linkedinHandle: "in/derek-sato-talent",
    email: "dsato@anthropic.com",
    emailVerified: true,
    source: "GTM API",
    signals: [
      "Coordinating final loop scheduling for Staff Product Engineer",
      "High reply velocity to employee-referred candidates",
    ],
  },
  {
    id: "target-daniel",
    name: "Daniel Park",
    initials: "DP",
    title: "Engineering Manager, Checkout API",
    company: "Stripe",
    targetCompany: "Stripe",
    location: "San Francisco, CA",
    degree: 2,
    roleCategory: "Hiring Manager",
    strength: 88,
    responseLikelihood: "85% via Jordan",
    sharedContext: "Plaid alumni overlap (via Jordan Hayes & Rachel Kim)",
    bridgeContext: "Co-launched Stripe Billing v3 with Jordan Hayes",
    mutualCount: 19,
    bridgeIds: ["bridge-jordan", "bridge-rachel"],
    targetRole: "Staff Engineer, Billing UI",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Enriched via GTM API · 4h ago",
    linkedinHandle: "in/daniel-park-stripe",
    email: "dpark@stripe.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "2 independent warm bridge paths (Jordan Hayes · 93, Rachel Kim · 82)",
      "Partner team for Billing UI & Elements roadmap",
      "Shared fintech background in payments ledger design",
    ],
  },
  {
    id: "target-lauren",
    name: "Lauren Cho",
    initials: "LC",
    title: "Staff Technical Recruiter",
    company: "Stripe",
    targetCompany: "Stripe",
    location: "Remote (US)",
    degree: 2,
    roleCategory: "Recruiter",
    strength: 86,
    responseLikelihood: "90% via Jordan",
    sharedContext: "Billing Platform recruiting partner (via Jordan Hayes)",
    bridgeContext: "Recruiting lead for Jordan's Billing Platform org",
    mutualCount: 11,
    bridgeIds: ["bridge-jordan"],
    targetRole: "Staff Engineer, Billing UI",
    outreachStatus: "Replied",
    lastTouchpoint: "Sent written offer breakdown · Today",
    linkedinHandle: "in/lauren-cho-recruiting",
    email: "lcho@stripe.com",
    emailVerified: true,
    source: "Unipile",
    signals: [
      "Active written offer thread synced in Gmail",
      "Responds within 24h on equity refresher & start-date questions",
    ],
  },
  {
    id: "target-david",
    name: "David Okafor",
    initials: "DO",
    title: "VP of Developer Infrastructure",
    company: "Stripe",
    targetCompany: "Stripe",
    location: "Seattle, WA",
    degree: 2,
    roleCategory: "Executive",
    strength: 81,
    responseLikelihood: "74% via Rachel",
    sharedContext: "Former engineering peer of Rachel Kim",
    bridgeContext: "Worked with Rachel Kim for 4 years at Stripe",
    mutualCount: 16,
    bridgeIds: ["bridge-rachel"],
    targetRole: "Staff Engineer, Billing UI",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Org-chart verified · 6h ago",
    linkedinHandle: "in/david-okafor-infra",
    email: "dokafor@stripe.com",
    emailVerified: true,
    source: "GTM API",
    signals: [
      "Executive sponsor for Developer Experience & API tooling",
      "GTM API detected recent team expansion (+6 reqs in Q4)",
    ],
  },
  {
    id: "target-karri",
    name: "Karri Saarinen",
    initials: "KS",
    title: "Co-founder & Head of Product",
    company: "Linear",
    targetCompany: "Linear",
    location: "Remote (US / EU)",
    degree: 2,
    roleCategory: "Executive",
    strength: 85,
    responseLikelihood: "82% via Jonas",
    sharedContext: "Linear core product leadership (via Jonas Lindqvist)",
    bridgeContext: "Direct leadership partner with Jonas on Sync Engine",
    mutualCount: 8,
    bridgeIds: ["bridge-jonas"],
    targetRole: "Senior Product Engineer",
    outreachStatus: "Replied",
    lastTouchpoint: "Product craft debrief · Today",
    linkedinHandle: "in/karrisaarinen",
    email: "karri@linear.app",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Final decision maker for Senior Product Engineer track",
      "Values craft-focused frontend & local-first architecture",
    ],
  },
  {
    id: "target-tessa",
    name: "Tessa Alvarez",
    initials: "TA",
    title: "Staff Frontend Engineer",
    company: "Linear",
    targetCompany: "Linear",
    location: "San Francisco, CA",
    degree: 2,
    roleCategory: "Engineer",
    strength: 80,
    responseLikelihood: "83% via Jonas",
    sharedContext: "Local-first & keyboard UX focus (via Jonas Lindqvist)",
    bridgeContext: "Co-maintains Linear client state engine with Jonas",
    mutualCount: 12,
    bridgeIds: ["bridge-jonas"],
    targetRole: "Senior Product Engineer",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Synced via Unipile · 2d ago",
    linkedinHandle: "in/tessa-alvarez-fe",
    email: "tessa@linear.app",
    emailVerified: true,
    source: "Unipile",
    signals: [
      "Peer interviewer for Linear UI architecture screen",
      "Spoke on high-density React performance last quarter",
    ],
  },
  {
    id: "target-liam",
    name: "Liam Takahashi",
    initials: "LT",
    title: "Director of AI SDK & DX",
    company: "Vercel",
    targetCompany: "Vercel",
    location: "San Francisco, CA",
    degree: 2,
    roleCategory: "Hiring Manager",
    strength: 87,
    responseLikelihood: "86% via Priya",
    sharedContext: "Open-source UI & DX tooling (via Priya Nair & Marcus Vance)",
    bridgeContext: "Ships DX & AI SDK releases weekly with Priya & Marcus",
    mutualCount: 17,
    bridgeIds: ["bridge-priya", "bridge-marcus"],
    targetRole: "Staff DX Engineer",
    outreachStatus: "Intro Requested",
    lastTouchpoint: "Marcus forwarding intro · 5h ago",
    linkedinHandle: "in/liam-takahashi-dx",
    email: "liam@vercel.com",
    emailVerified: true,
    source: "Unipile + GTM",
    signals: [
      "Hiring leader for Staff DX Engineer & AI SDK org",
      "2 warm bridge paths available (Priya Nair · 91, Marcus Vance · 89)",
      "Published AI SDK v5 streaming roadmap this week",
    ],
  },
  {
    id: "target-nina",
    name: "Nina Kowalski",
    initials: "NK",
    title: "Lead Engineering Recruiter",
    company: "Vercel",
    targetCompany: "Vercel",
    location: "New York, NY",
    degree: 2,
    roleCategory: "Recruiter",
    strength: 74,
    responseLikelihood: "78% via Priya",
    sharedContext: "DevTools engineering hiring (via Priya & Rachel)",
    bridgeContext: "Recruiting partner for Priya's DX org & Rachel's peers",
    mutualCount: 10,
    bridgeIds: ["bridge-priya", "bridge-rachel"],
    targetRole: "Staff DX Engineer",
    outreachStatus: "Not Contacted",
    lastTouchpoint: "Enriched via GTM API · 12h ago",
    linkedinHandle: "in/nina-kowalski-vercel",
    email: "nina@vercel.com",
    emailVerified: true,
    source: "GTM API",
    signals: [
      "2 bridge routes available (Priya Nair · 91, Rachel Kim · 82)",
      "Fast-tracks Staff candidates with hiring manager endorsements",
    ],
  },
];

export function buildGraphEdges(contacts: NetworkContact[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const byId = new Map(contacts.map((c) => [c.id, c]));

  for (const contact of contacts) {
    if (contact.degree === 1) {
      edges.push({
        id: `edge-you-${contact.id}`,
        sourceId: CANDIDATE_NODE.id,
        targetId: contact.id,
        weight: contact.strength,
        relationLabel: contact.sharedContext,
      });
    } else {
      for (const bridgeId of contact.bridgeIds) {
        const bridge = byId.get(bridgeId);
        if (!bridge) continue;
        edges.push({
          id: `edge-${bridgeId}-${contact.id}`,
          sourceId: bridgeId,
          targetId: contact.id,
          weight: Math.round((bridge.strength + contact.strength) / 2),
          relationLabel: contact.bridgeContext ?? contact.sharedContext,
        });
      }
    }
  }

  return edges;
}

export interface WarmPathSummary {
  nodeIds: string[];
  edgeIds: string[];
  bridge: NetworkContact | null;
  alternateBridges: NetworkContact[];
  hopsLabel: string;
}

export function resolveWarmPath(
  selected: NetworkContact | null,
  contactsById: Map<string, NetworkContact>,
  preferredBridgeId?: string | null
): WarmPathSummary {
  if (!selected) {
    return {
      nodeIds: [CANDIDATE_NODE.id],
      edgeIds: [],
      bridge: null,
      alternateBridges: [],
      hopsLabel: "Select a contact to trace path",
    };
  }

  if (selected.degree === 1) {
    return {
      nodeIds: [CANDIDATE_NODE.id, selected.id],
      edgeIds: [`edge-you-${selected.id}`],
      bridge: null,
      alternateBridges: [],
      hopsLabel: `You → ${selected.name}`,
    };
  }

  const bridges = selected.bridgeIds
    .map((id) => contactsById.get(id))
    .filter((b): b is NetworkContact => Boolean(b));

  const activeBridge =
    (preferredBridgeId
      ? bridges.find((b) => b.id === preferredBridgeId)
      : undefined) ??
    bridges[0] ??
    null;

  if (!activeBridge) {
    return {
      nodeIds: [CANDIDATE_NODE.id, selected.id],
      edgeIds: [],
      bridge: null,
      alternateBridges: [],
      hopsLabel: `You → ${selected.name}`,
    };
  }

  return {
    nodeIds: [CANDIDATE_NODE.id, activeBridge.id, selected.id],
    edgeIds: [
      `edge-you-${activeBridge.id}`,
      `edge-${activeBridge.id}-${selected.id}`,
    ],
    bridge: activeBridge,
    alternateBridges: bridges,
    hopsLabel: `You → ${activeBridge.name} → ${selected.name}`,
  };
}

export interface DraftMessage {
  recipientName: string;
  recipientSubtitle: string;
  recipientEmail: string;
  channel: string;
  subject: string;
  body: string;
}

export function buildOutreachDraft(
  target: NetworkContact,
  bridge: NetworkContact | null,
  mode: OutreachMode,
  voice: VoiceProfile
): DraftMessage {
  const firstName = target.name.split(" ")[0] ?? target.name;
  const companyName = target.targetCompany;

  // 1st-degree Check-In message
  if (target.degree === 1 && mode === "warm-intro") {
    const email = getContactEmail(target);
    if (voice === "Technical Memo") {
      return {
        recipientName: target.name,
        recipientSubtitle: `${target.title} · ${target.company}`,
        recipientEmail: email,
        channel: "Unipile · Check-In DM",
        subject: `Checking in + ${companyName} systems notes`,
        body: `Hey ${firstName} — hope the quarter is treating you well since ${target.sharedContext.toLowerCase()}.\n\nI've been following the engineering releases from ${companyName} closely (especially the performance and DX improvements lately). No big ask — just wanted to say hi and compare notes if you have 15 minutes for coffee or a quick call over the next couple weeks.\n\nBest,\nAlex`,
      };
    }

    if (voice === "Warm Craftsman") {
      return {
        recipientName: target.name,
        recipientSubtitle: `${target.title} · ${target.company}`,
        recipientEmail: email,
        channel: "Unipile · Check-In DM",
        subject: `Quick hello — hope you're doing well!`,
        body: `Hey ${firstName}! Been thinking back to ${target.sharedContext.toLowerCase()} and wanted to drop a quick hello.\n\nHow has the ${target.company} team been treating you this year? Would love to hear what you're building right now and catch up over coffee whenever your calendar has a quiet window.\n\nHope all is great,\nAlex`,
      };
    }

    return {
      recipientName: target.name,
      recipientSubtitle: `${target.title} · ${target.company}`,
      recipientEmail: email,
      channel: "Unipile · Check-In DM",
      subject: `Quick check-in · ${companyName}`,
      body: `Hey ${firstName} — hope your week is off to a strong start. It's been a minute since ${target.sharedContext.toLowerCase()}, so I wanted to check in and see how things are going on the ${target.company} side.\n\nI'm exploring a few Staff+ opportunities in the new year — would love to catch up for 10 minutes whenever you have a breather.\n\nBest,\nAlex`,
    };
  }

  // Direct referral request (1st-degree referral or 2nd-degree referral via bridge)
  if (target.degree === 1 || mode === "referral") {
    const recipient = target.degree === 1 ? target : (bridge ?? target);
    const rFirst = recipient.name.split(" ")[0] ?? recipient.name;
    const email = getContactEmail(recipient);

    if (voice === "Technical Memo") {
      return {
        recipientName: recipient.name,
        recipientSubtitle: `${recipient.title} · ${recipient.company}`,
        recipientEmail: email,
        channel: "Unipile · LinkedIn DM",
        subject: `${target.targetRole} at ${companyName} — quick architecture question`,
        body: `Hey ${rFirst} — hope your week is going well. Since ${recipient.sharedContext.toLowerCase()}, I've been following the architecture work coming out of ${companyName} closely.\n\nI'm exploring the ${target.targetRole} role there and it maps directly to the TypeScript, low-latency UI, and AI systems work I've been shipping. Would you be open to a quick 10-minute chat or putting in a referral if you think there's a fit? Happy to send over a tailored resume + recent build notes.\n\nBest,\nAlex`,
      };
    }

    if (voice === "Warm Craftsman") {
      return {
        recipientName: recipient.name,
        recipientSubtitle: `${recipient.title} · ${recipient.company}`,
        recipientEmail: email,
        channel: "Unipile · LinkedIn DM",
        subject: `Catching up + ${companyName}`,
        body: `Hey ${rFirst}! Hope you've been doing great since ${recipient.sharedContext.toLowerCase()}.\n\nI'm starting to explore my next Staff/Senior role and ${companyName}'s ${target.targetRole} opening jumped straight to the top of my list. Would love to hear how you're liking the team — and if it feels right, I'd really appreciate a referral or a quick pointer on who to connect with.\n\nHope we can catch up soon!\nAlex`,
      };
    }

    return {
      recipientName: recipient.name,
      recipientSubtitle: `${recipient.title} · ${recipient.company}`,
      recipientEmail: email,
      channel: "Unipile · LinkedIn DM",
      subject: `Quick ask — ${target.targetRole} at ${companyName}`,
      body: `Hey ${rFirst}, hope all is well. I noticed ${companyName} is hiring for ${target.targetRole}, which aligns closely with my background from ${recipient.sharedContext.toLowerCase()}.\n\nIf you're comfortable, would you be open to submitting a referral or sharing quick context on the team? Happy to send a 2-sentence blurb and resume to make it effortless.\n\nThanks so much,\nAlex`,
    };
  }

  // 2nd-degree warm intro request sent to the 1st-degree bridge
  const recipient = bridge ?? target;
  const bridgeName = bridge?.name ?? "your connection";
  const bridgeFirst = bridgeName.split(" ")[0] ?? bridgeName;
  const bridgeShared = bridge?.sharedContext ?? target.sharedContext;
  const targetOverlap =
    target.bridgeContext ?? `works closely with you at ${target.company}`;
  const email = getContactEmail(recipient);

  if (voice === "Technical Memo") {
    return {
      recipientName: bridgeName,
      recipientSubtitle: `${bridge?.title ?? "1st-degree bridge"} · Intro to ${target.name}`,
      recipientEmail: email,
      channel: "Unipile · Double Opt-In Intro",
      subject: `Warm intro to ${target.name} (${target.company})?`,
      body: `Hey ${bridgeFirst} — hope things are going well! I'm interviewing for Staff/Product Eng roles right now and saw you're connected with ${target.name} (${target.title} at ${target.company}).\n\nI'm targeting their ${target.targetRole} opening — it maps directly to the product infrastructure and AI systems work I shipped during ${bridgeShared.toLowerCase()}. Since ${targetOverlap.toLowerCase()}, would you feel comfortable making a brief double opt-in intro to ${firstName}?\n\nHappy to drop a forwardable 3-line summary + resume if so. Zero pressure either way!\n\nBest,\nAlex`,
    };
  }

  if (voice === "Warm Craftsman") {
    return {
      recipientName: bridgeName,
      recipientSubtitle: `${bridge?.title ?? "1st-degree bridge"} · Intro to ${target.name}`,
      recipientEmail: email,
      channel: "Unipile · Double Opt-In Intro",
      subject: `Quick favor — intro to ${firstName} at ${target.company}?`,
      body: `Hey ${bridgeFirst}! Hope your week is treating you well since ${bridgeShared.toLowerCase()}.\n\nI'm actively exploring the ${target.targetRole} role at ${target.company} and noticed you know ${target.name} (${target.title}). Would you be up for connecting us via a quick intro email or LinkedIn message? I can send a short forwardable blurb so it takes 30 seconds on your end.\n\nReally appreciate it — and owe you coffee either way!\nAlex`,
    };
  }

  return {
    recipientName: bridgeName,
    recipientSubtitle: `${bridge?.title ?? "1st-degree bridge"} · Intro to ${target.name}`,
    recipientEmail: email,
    channel: "Unipile · Double Opt-In Intro",
    subject: `Intro request: ${target.name} · ${target.company}`,
    body: `Hey ${bridgeFirst}, hope you're doing well. I'm applying for ${target.targetRole} at ${target.company} and saw you're closely connected with ${target.name} (${target.title}).\n\nGiven our overlap (${bridgeShared}), would you be open to making a quick warm intro to ${firstName}? I'll send a concise forwardable note and my tailored resume right away if you're comfortable.\n\nThanks a ton,\nAlex`,
  };
}
