import type {
  CoverLetterTemplate,
  EmphasisOption,
  SavedDraft,
  StyleProfilePreset,
  TargetJob,
  WritingSample,
} from "./types";

export const STYLE_PROFILES: StyleProfilePreset[] = [
  {
    id: "crisp-operator",
    name: "Crisp & Executive",
    shortLabel: "Crisp & Executive",
    tagline:
      "Tight declarative sentences, outcome-anchored proof, zero filler.",
    toneLabel: "Direct & Executive",
    directnessBase: 91,
    targetSentenceLength: 14.2,
    cadenceLabel: "Punchy · Short-Medium Rhythm",
    signaturePatterns: [
      "Leads with a concrete company or executive signal over generic intro",
      "Anchors every claim to hours reclaimed, board cadence, or operational outcomes",
      "Zero throat-clearing openings or buzzword padding",
      "Low-friction, confident closing ask",
    ],
    avoidedCliches: [
      "delve",
      "thrilled to apply",
      "synergy",
      "passionate about",
      "fast-paced environment",
      "hit the ground running",
      "leverage my skillset",
      "rockstar",
      "unparalleled",
    ],
  },
  {
    id: "warm-craftsman",
    name: "Warm & Polished",
    shortLabel: "Warm & Polished",
    tagline:
      "Human, calm, high-EQ executive partnership tone with clear proof.",
    toneLabel: "Warm & Composed",
    directnessBase: 80,
    targetSentenceLength: 17.4,
    cadenceLabel: "Measured · Conversational Arc",
    signaturePatterns: [
      "Opens with genuine curiosity or shared affiliation",
      "Connects calm operational ownership to executive peace of mind",
      "Balances crisp proof points with thoughtful relational warmth",
      "Collaborative, low-pressure closing invitation",
    ],
    avoidedCliches: [
      "delve",
      "thrilled to apply",
      "synergy",
      "dynamic team",
      "esteemed organization",
      "leverage my skillset",
      "tapestry",
      "ninja",
    ],
  },
  {
    id: "executive-brief",
    name: "Structured Brief",
    shortLabel: "Structured Brief",
    tagline:
      "Scannable 3-bullet impact summary designed for busy CEOs and founders.",
    toneLabel: "Executive Brief",
    directnessBase: 95,
    targetSentenceLength: 12.8,
    cadenceLabel: "Structured · Scannable Bullets",
    signaturePatterns: [
      "Explicit context → 3 proof bullets → crisp close",
      "Scannable bullets with bold operational metrics",
      "High signal-to-word ratio (<210 words)",
      "Zero fluff or corporate clichés",
    ],
    avoidedCliches: [
      "delve",
      "thrilled to apply",
      "synergy",
      "passionate about",
      "results-driven",
      "self-starter",
      "proven track record",
      "hit the ground running",
    ],
  },
];

export const EMPHASIS_OPTIONS: EmphasisOption[] = [
  {
    id: "quantified-impact",
    label: "Quantified impact",
    hint: "Highlight hours saved, board cycles, event budgets, and exec leverage",
  },
  {
    id: "company-hook",
    label: "Exa company / exec hook",
    hint: "Lead with a real news, funding, or leadership signal",
  },
  {
    id: "warm-affinity",
    label: "Connection / shared affinity",
    hint: "Weave 1st-degree bridge or shared affiliation naturally",
  },
  {
    id: "exec-partnership",
    label: "Executive support scope",
    hint: "Spotlight C-suite calendaring, travel, board prep, and discretion",
  },
  {
    id: "ultra-concise",
    label: "Ultra-concise (<200w)",
    hint: "Compress transitions for busy executives and hiring managers",
  },
];

export const TARGET_JOBS: TargetJob[] = [
  {
    id: "preview-ea-ceo",
    company: "Northstar Growth",
    role: "Executive Assistant to the CEO",
    team: "Executive Office",
    location: "US Remote",
    remoteStatus: "Remote",
    hiringManager: "Hiring Team",
    matchScore: 93,
    resumeVariant: "C-Suite Executive Assistant",
    keySignals: [
      "Multi-timezone CEO calendar strategy",
      "Quarterly board deck & offsite prep",
      "True Remote W-2 + Healthcare",
    ],
    productObservation:
      "Scaling a distributed leadership team across four time zones while preparing for Series C requires calm, anticipatory calendar and board operations.",
    proofAngle:
      "Most recently I partnered directly with a CEO and COO in a fully remote organization—reclaiming 12+ leadership hours weekly and coordinating 12 consecutive quarterly board meetings.",
    technicalDepth:
      "I own executive inbox triage, international travel, Notion leadership operating rhythms, and confidential vendor/board workflows end-to-end.",
    outreachHooks: [
      "Recently expanded remote leadership team across US and European hubs",
    ],
  },
];

export const INITIAL_TEMPLATES: CoverLetterTemplate[] = [
  {
    id: "tpl-exec-partner",
    name: "Executive Partner Brief",
    kind: "template",
    description:
      "Crisp, high-trust note tailored for CEO, Founder, and C-suite EA roles.",
    structure: [
      "1. Company / Exec Hook",
      "2. Operational Proof",
      "3. Executive Leverage",
      "4. Direct Close",
    ],
    tags: ["C-Suite EA", "Remote", "Concise"],
    wordTarget: "180–220 words",
    useCount: 0,
    updatedAt: "System Seed",
    isSystemSeed: true,
    body: `Dear {{hiring_manager}},

{{company_hook}}

As an Executive Assistant who thrives as a force multiplier for senior leaders, I specialize in turning complex schedules, board preparation, and cross-functional priorities into calm, predictable execution. {{proof_paragraph}}

What excites me most about supporting {{company}}'s leadership team as {{role}} is the chance to bring proactive calendar ownership, discreet communication, and smooth remote operations from day one.

I would welcome a brief conversation about how I can give your executive team meaningful hours back every week.

Best regards,
{{candidate_name}}`,
  },
  {
    id: "tpl-warm-affinity",
    name: "Warm Affinity Opener",
    kind: "template",
    description:
      "Leads naturally with a shared alma mater, past employer, or community connection.",
    structure: [
      "1. Shared Affinity Hook",
      "2. Relevant Experience",
      "3. Why This Team",
      "4. Warm Close",
    ],
    tags: ["Shared Affinity", "Warm Outreach", "Direct"],
    wordTarget: "170–210 words",
    useCount: 0,
    updatedAt: "System Seed",
    isSystemSeed: true,
    body: `Hi {{hiring_manager}},

{{affinity_hook}} I was excited to see {{company}} hiring a {{role}}.

{{proof_paragraph}}

I am looking for a long-term, remote W-2 partnership where I can take ownership of executive workflows, travel logistics, and stakeholder coordination so leadership stays focused on highest-leverage decisions.

Would love to connect if my background aligns with what you need.

Warmly,
{{candidate_name}}`,
  },
  {
    id: "tpl-cos-ops",
    name: "Operations & Chief of Staff Bridge",
    kind: "template",
    description:
      "Positions an experienced EA for hybrid EA / Operations / Chief of Staff scope.",
    structure: [
      "1. Strategic Context",
      "2. Systems & Projects",
      "3. Exec Support Track Record",
      "4. Close",
    ],
    tags: ["Chief of Staff / Ops", "High Growth", "Systems"],
    wordTarget: "210–250 words",
    useCount: 0,
    updatedAt: "System Seed",
    isSystemSeed: true,
    body: `Dear {{hiring_manager}},

{{company_hook}}

Across my career supporting senior executives, I have paired airtight day-to-day calendar and travel management with operational systems—board decks, leadership offsites, vendor coordination, and internal comms—that keep fast-moving teams aligned.

{{proof_paragraph}}

I would love to bring that same blend of executive judgment and operational follow-through to the {{role}} role at {{company}}.

Best,
{{candidate_name}}`,
  },
];

export const INITIAL_WRITING_SAMPLES: WritingSample[] = [
  {
    id: "sample-preview-exec-note",
    title: "Executive Follow-Up Note (Preview)",
    sourceType: "Email",
    active: true,
    addedAt: "Preview",
    excerpt:
      "Great speaking today about how you're scaling leadership operations ahead of Q3. One detail stood out: your exec team is spending six hours a week coordinating board prep manually...",
    fullText:
      "Great speaking today about how you're scaling leadership operations ahead of Q3. One detail stood out: your exec team is spending six hours a week coordinating board prep manually. At my last company, I built a recurring Notion board-packet cadence and daily 7 a.m. calendar brief that gave our CEO twelve hours back every week. Happy to walk through how I set that up whenever helpful.",
    avgSentenceWords: 17.5,
    directnessScore: 90,
    wordCount: 70,
    detectedPatterns: [
      "Direct opening",
      "Quantified operational proof",
      "Low-friction close",
    ],
  },
];

export const INITIAL_SAVED_DRAFTS: SavedDraft[] = [];
