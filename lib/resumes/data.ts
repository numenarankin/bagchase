import type {
  CandidateContextItem,
  CandidateProfileSummary,
  ContextCategory,
  ResumeArchetype,
  ResumeVariant,
  TargetRole,
} from "./types";

export const SUGGESTED_ARCHETYPES: ResumeArchetype[] = [
  "C-Suite Executive Assistant",
  "Founder / Startup EA",
  "Chief of Staff & Operations",
  "Board & Investor Relations",
  "Operations & Executive Support",
  "Generalist",
];

/** Backwards-compatible alias for archetype selector presets. */
export const ARCHETYPE_OPTIONS: ResumeArchetype[] = SUGGESTED_ARCHETYPES;

export const CONTEXT_CATEGORY_META: Record<
  ContextCategory,
  { label: string; shortLabel: string; description: string }
> = {
  highlights: {
    label: "Experience Highlights",
    shortLabel: "Highlights",
    description:
      "Quantified wins, executive support scope, and deep proof stories that may not fit every 1-page variant.",
  },
  skills: {
    label: "Core Skills & Tools",
    shortLabel: "Skills",
    description:
      "Verified domain competencies, executive tooling (Google Workspace, Notion, Slack, Concur), and operational strengths.",
  },
  preferences: {
    label: "Target Role & Comp",
    shortLabel: "Role & Comp",
    description:
      "Target compensation floor, W-2 + healthcare benefits, remote work policy, and executive level preferences.",
  },
  dealbreakers: {
    label: "Dealbreakers",
    shortLabel: "Dealbreakers",
    description:
      "Hard constraints (e.g., no 1099/VA agencies, no mandatory onsite) used to flag mismatches automatically.",
  },
  goals: {
    label: "Career Goals",
    shortLabel: "Goals",
    description:
      "18–24 month trajectory, ownership scope, and long-term executive partnership goals.",
  },
  notes: {
    label: "Personal Notes",
    shortLabel: "Notes",
    description:
      "Positioning angles, availability window, shared affiliations, and recruiter context.",
  },
};

export const FALLBACK_CANDIDATE_PROFILE: CandidateProfileSummary = {
  fullName: "Candidate Name",
  replyToEmail: "you@example.com",
  headline: "Senior Executive Assistant · C-Suite & Remote Operations",
  location: "Dallas, TX (US Remote)",
  timezone: "America/Chicago",
  linkedinUrl: "",
  defaultResumeVariantId: null,
};

/**
 * Preview-mode fallback data used ONLY when Supabase is unconfigured locally.
 * Once Supabase is connected, `/resumes` hydrates exclusively from user DB rows.
 */
export const INITIAL_RESUME_VARIANTS: ResumeVariant[] = [
  {
    id: "preview-ea-csuite",
    name: "C-Suite Executive Assistant",
    shortName: "C-Suite EA",
    version: "v1.0",
    archetype: "C-Suite Executive Assistant",
    updatedAt: "Preview",
    candidateName: FALLBACK_CANDIDATE_PROFILE.fullName,
    headline:
      "Senior Executive Assistant · C-Suite Calendar, Board Prep & Remote Operations",
    contactLine: "Dallas, TX (US Remote) · you@example.com",
    summary:
      "High-trust Executive Assistant with 8+ years partnering directly with CEOs, Founders, and C-suite leaders in distributed environments. Known for proactive multi-timezone calendar strategy, confidential board materials, complex international travel, and calm cross-functional follow-through.",
    skills: [
      "Executive Calendar Management",
      "Board & Investor Prep",
      "International Travel Logistics",
      "Google Workspace",
      "Microsoft 365",
      "Slack & Notion",
      "Expense & Vendor Ops",
      "Offsite Planning",
      "Stakeholder Communications",
      "Confidentiality & Discretion",
    ],
    highlights: [
      "Reclaimed 12+ executive hours/week via proactive calendar audits & inbox triage",
      "Coordinated quarterly Board of Directors meetings and 40-person leadership offsites",
      "Supported 3 C-suite executives across US & EU time zones in a 100% remote org",
    ],
    experience: [
      {
        id: "exp-preview-1",
        company: "Northstar Growth Partners",
        role: "Senior Executive Assistant to the CEO & COO",
        period: "2022 – Present",
        location: "Remote (US)",
        bullets: [
          "Managed complex multi-timezone calendars, priority inbox triage, and daily prep briefs for CEO and COO, reclaiming 12+ leadership hours per week.",
          "Orchestrated quarterly Board of Directors meetings, investor roadshows, and semi-annual 45-person remote leadership offsites on budget ($180k annual events scope).",
          "Built Notion executive operating cadence, weekly leadership agendas, and action-item tracking that improved cross-functional follow-through across 6 department heads.",
        ],
      },
      {
        id: "exp-preview-2",
        company: "Meridian Advisory Group",
        role: "Executive Assistant",
        period: "2019 – 2022",
        location: "Dallas, TX",
        bullets: [
          "Supported 3 Managing Directors with domestic/international travel itineraries, Concur expense reconciliation, and client executive briefings.",
          "Standardized onboarding workflows and executive vendor contracts, cutting quarterly admin turnaround time by 40%.",
        ],
      },
    ],
    education: [
      {
        id: "edu-preview-1",
        school: "Southern Methodist University (SMU)",
        degree: "B.A. Corporate Communications & Public Affairs",
        year: "2018",
      },
    ],
    isDefault: true,
    revisionNumber: 1,
  },
];

export const INITIAL_CONTEXT_ITEMS: CandidateContextItem[] = [
  {
    id: "ctx-preview-board",
    category: "highlights",
    title: "Board deck compilation & quarterly offsite ownership",
    detail:
      "Owned end-to-end logistics, speaker prep, and board packet coordination for 12 consecutive quarterly board meetings and two 45-person executive offsites.",
    tags: ["Board Prep", "Offsites", "C-Suite"],
    active: true,
    matchKeywords: ["board", "ceo", "founder", "offsite", "executive", "investor"],
    impactWeight: 4,
    severity: "soft",
    impactMetric: "12 board cycles · $180k event budget",
    updatedAt: "Preview",
  },
  {
    id: "ctx-preview-tools",
    category: "skills",
    title: "Remote executive tech stack fluency",
    detail:
      "Expert in Google Workspace, Microsoft 365, Slack, Notion, Asana, Zoom, Concur/Navan travel, and Rippling/Expensify.",
    tags: ["Google Workspace", "Notion", "Slack", "Travel"],
    active: true,
    matchKeywords: ["google", "notion", "slack", "travel", "calendar", "remote"],
    impactWeight: 3,
    severity: "soft",
    updatedAt: "Preview",
  },
  {
    id: "ctx-preview-dealbreaker",
    category: "dealbreakers",
    title: "True US Remote W-2 with healthcare benefits (no VA agencies)",
    detail:
      "Seeking full-time direct-hire W-2 roles with full healthcare benefits and $90k+ base compensation. Declining 1099 fractional contracts and VA staffing agencies.",
    tags: ["True Remote", "W-2 + Healthcare", "Direct Hire"],
    active: true,
    matchKeywords: ["remote", "w-2", "healthcare", "direct"],
    impactWeight: 3,
    severity: "hard",
    updatedAt: "Preview",
  },
];

export const TARGET_ROLES: TargetRole[] = [
  {
    id: "preview-role-1",
    company: "Sample Growth Co",
    title: "Executive Assistant to the CEO (Remote)",
    location: "US Remote",
    remoteMode: "Remote",
    compRange: "$105k – $125k",
    compMidK: 115,
    stage: "Saved",
    recommendedArchetype: "C-Suite Executive Assistant",
    preferredVariantId: "preview-ea-csuite",
    requiredSkills: [
      "Executive Calendar Management",
      "Board & Investor Prep",
      "Travel Logistics",
      "Google Workspace",
      "Notion",
      "Stakeholder Communications",
    ],
    preferredSignals: [
      "ceo",
      "board",
      "remote",
      "offsite",
      "calendar",
      "travel",
      "executive",
    ],
    roleSummary:
      "Partner directly with the CEO of a 120-person distributed company to own executive calendaring, quarterly board preparation, travel logistics, and leadership operating rhythms. Full-time US Remote W-2 with comprehensive healthcare.",
    tweaks: [],
  },
];
