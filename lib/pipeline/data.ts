import type { RemoteStatus } from "@/lib/dashboard/data";
import { CANONICAL_RESUME_VARIANTS } from "@/lib/bagchase/canonical";

export type PipelineResumeVariant =
  (typeof CANONICAL_RESUME_VARIANTS)[number]["name"];

export type KanbanStage =
  | "Saved"
  | "Applied"
  | "Outreach"
  | "Interviewing"
  | "Offer"
  | "Closed"
  | "Lost";

export type PipelineTrackKey = "ai-infra" | "fintech" | "devtools" | "saas";

export type PriorityLevel = "High" | "Medium" | "Low";

export type CoverLetterStatus = "None" | "Drafted" | "Ready";

export interface KanbanColumnDef {
  id: KanbanStage;
  title: string;
  description: string;
  wipLimit?: number;
}

export interface TrackDef {
  key: PipelineTrackKey;
  name: string;
  shortName: string;
  tone: "emerald" | "sky" | "violet" | "amber";
}

export interface PipelineSubtask {
  id: string;
  title: string;
  done: boolean;
}

export interface PipelineContact {
  id: string;
  name: string;
  role: string;
  degree: "1st" | "2nd" | "Recruiter";
  channel: "LinkedIn" | "Gmail";
  status: "Replied" | "Warm intro" | "Pending" | "Not contacted";
}

export interface PipelineActivity {
  id: string;
  kind: "gmail" | "linkedin" | "agent" | "stage" | "note";
  actor: string;
  message: string;
  timestamp: string;
}

export interface PipelineFollowUp {
  label: string;
  dueDate: string;
  state: "overdue" | "due-soon" | "scheduled" | "done";
}

export interface PipelineCard {
  id: string;
  code: string;
  trackKey: PipelineTrackKey;
  company: string;
  companyDomain: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  stage: KanbanStage;
  priority: PriorityLevel;
  matchScore: number;
  strengths: string[];
  gaps: string[];
  resumeVariant: PipelineResumeVariant;
  tailoredResumeReady: boolean;
  coverLetterStatus: CoverLetterStatus;
  salaryMin: number;
  salaryMax: number;
  targetComp: number;
  warmPaths: number;
  topConnection: string;
  contacts: PipelineContact[];
  gmailSynced: boolean;
  responded: boolean;
  lastEmailSubject?: string;
  lastEmailPreview?: string;
  lastActivityLabel: string;
  followUp: PipelineFollowUp | null;
  tags: string[];
  subtasks: PipelineSubtask[];
  activity: PipelineActivity[];
  jobUrl: string;
}

export const PIPELINE_COLUMNS: KanbanColumnDef[] = [
  {
    id: "Saved",
    title: "Saved",
    description: "Discovered roles queued for tailoring",
  },
  {
    id: "Applied",
    title: "Applied",
    description: "Submitted applications awaiting screen",
  },
  {
    id: "Outreach",
    title: "Outreach",
    description: "Active warm intros & recruiter threads",
    wipLimit: 5,
  },
  {
    id: "Interviewing",
    title: "Interviewing",
    description: "Active loops, screens & onsite rounds",
    wipLimit: 5,
  },
  {
    id: "Offer",
    title: "Offer",
    description: "Comp negotiation & final evaluation",
  },
  {
    id: "Closed",
    title: "Closed",
    description: "Withdrawn or archived roles",
  },
  {
    id: "Lost",
    title: "Lost",
    description: "Rejected, ghosted, or role filled",
  },
];

export const PIPELINE_TRACKS: TrackDef[] = [
  {
    key: "ai-infra",
    name: "AI & Infrastructure",
    shortName: "AI & Infra",
    tone: "emerald",
  },
  {
    key: "fintech",
    name: "Fintech & Payments",
    shortName: "Fintech",
    tone: "sky",
  },
  {
    key: "devtools",
    name: "Developer Tools",
    shortName: "DevTools",
    tone: "violet",
  },
  {
    key: "saas",
    name: "Growth SaaS",
    shortName: "Growth SaaS",
    tone: "amber",
  },
];

export const TRACK_MAP: Record<PipelineTrackKey, TrackDef> = Object.fromEntries(
  PIPELINE_TRACKS.map((t) => [t.key, t])
) as Record<PipelineTrackKey, TrackDef>;

export const RESUME_VARIANTS: PipelineResumeVariant[] =
  CANONICAL_RESUME_VARIANTS.map((v) => v.name);

export const REMOTE_STATUSES: RemoteStatus[] = ["Remote", "Hybrid", "On-site"];

export const PRIORITY_LEVELS: PriorityLevel[] = ["High", "Medium", "Low"];

export function formatCompK(amount: number): string {
  return `$${Math.round(amount / 1000)}k`;
}

export function formatCompRange(min: number, max: number): string {
  return `${formatCompK(min)}–${formatCompK(max)}`;
}

export const INITIAL_PIPELINE_CARDS: PipelineCard[] = [
  // ── Offer ─────────────────────────────────────────────────────────────
  {
    id: "opp-stripe",
    code: "BC-101",
    trackKey: "fintech",
    company: "Stripe",
    companyDomain: "stripe.com",
    role: "Staff Engineer, Billing UI",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Offer",
    priority: "High",
    matchScore: 94,
    strengths: [
      "8+ yrs high-density financial dashboards & React performance",
      "Strong design-system architecture and accessibility rigor",
      "Direct 1st-degree referral from Jordan Hayes (EM)",
    ],
    gaps: [
      "Limited Ruby/Sorbet backend production exposure",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 240000,
    salaryMax: 275000,
    targetComp: 255000,
    warmPaths: 5,
    topConnection: "Jordan Hayes (1st · EM)",
    contacts: [
      {
        id: "c-stripe-1",
        name: "Jordan Hayes",
        role: "Engineering Manager, Billing",
        degree: "1st",
        channel: "LinkedIn",
        status: "Replied",
      },
      {
        id: "c-stripe-2",
        name: "Lauren Cho",
        role: "Staff Technical Recruiter",
        degree: "Recruiter",
        channel: "Gmail",
        status: "Replied",
      },
    ],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Stripe Staff Offer Breakdown & Equity Schedule",
    lastEmailPreview:
      "Attached the written offer summary — happy to walk through refreshers and start date flexibility tomorrow.",
    lastActivityLabel: "Today, 9:05 AM",
    followUp: {
      label: "Counter equity + sign-on package",
      dueDate: "Dec 5",
      state: "scheduled",
    },
    tags: ["Offer", "Warm Intro", "Tailored CV"],
    subtasks: [
      { id: "st-1", title: "Review total comp & RSU vesting schedule", done: true },
      { id: "st-2", title: "Benchmark Staff UI comp against Anthropic loop", done: true },
      { id: "st-3", title: "Schedule team-match call with Billing Platform lead", done: false },
    ],
    activity: [
      {
        id: "act-st-1",
        kind: "gmail",
        actor: "Lauren Cho",
        message: "Sent written offer details for Staff Engineer, Billing UI ($255k base + equity).",
        timestamp: "Today, 9:05 AM",
      },
      {
        id: "act-st-2",
        kind: "agent",
        actor: "Orion",
        message: "Moved card from Interviewing → Offer after detecting offer packet in Gmail.",
        timestamp: "Today, 9:06 AM",
      },
      {
        id: "act-st-3",
        kind: "linkedin",
        actor: "Jordan Hayes",
        message: "Congratulated on final debrief; offered to answer roadmap questions.",
        timestamp: "Yesterday, 4:40 PM",
      },
    ],
    jobUrl: "https://stripe.com/jobs",
  },

  // ── Interviewing ──────────────────────────────────────────────────────
  {
    id: "opp-anthropic",
    code: "BC-102",
    trackKey: "ai-infra",
    company: "Anthropic",
    companyDomain: "anthropic.com",
    role: "Staff Product Engineer",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Interviewing",
    priority: "High",
    matchScore: 96,
    strengths: [
      "Deep agentic UX, streaming interfaces & tool-use orchestration",
      "Led production TypeScript/Next.js architecture at scale",
      "Warm endorsement from Maya Lin (Staff Eng)",
    ],
    gaps: [
      "Hybrid 3x/wk in SF requires travel/relocation plan",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 250000,
    salaryMax: 285000,
    targetComp: 265000,
    warmPaths: 4,
    topConnection: "Maya Lin (1st · Staff Eng)",
    contacts: [
      {
        id: "c-anth-1",
        name: "Maya Lin",
        role: "Staff Engineer, Claude Surfaces",
        degree: "1st",
        channel: "LinkedIn",
        status: "Replied",
      },
      {
        id: "c-anth-2",
        name: "Derek Sato",
        role: "Recruiting Lead, Product Eng",
        degree: "Recruiter",
        channel: "Gmail",
        status: "Replied",
      },
    ],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Anthropic Final Loop Schedule — Dec 6",
    lastEmailPreview:
      "Confirming your architecture deep-dive + live product pairing sessions for Friday morning PT.",
    lastActivityLabel: "Today, 8:42 AM",
    followUp: {
      label: "Confirm loop prep & share Stripe deadline",
      dueDate: "Today",
      state: "due-soon",
    },
    tags: ["Top Match", "Gmail Reply", "Warm Intro"],
    subtasks: [
      { id: "an-1", title: "Submit tailored AI Product Engineer resume + portfolio deck", done: true },
      { id: "an-2", title: "Complete hiring manager screen", done: true },
      { id: "an-3", title: "Prep streaming UX architecture case study", done: false },
      { id: "an-4", title: "Send thank-you + timeline note to Derek", done: false },
    ],
    activity: [
      {
        id: "act-an-1",
        kind: "gmail",
        actor: "Derek Sato",
        message: "Shared onsite panel agenda (4 rounds: Product Architecture, Pairing, Systems, Values).",
        timestamp: "Today, 8:42 AM",
      },
      {
        id: "act-an-2",
        kind: "agent",
        actor: "Orion",
        message: "Created follow-up reminder: notify Anthropic recruiter of Stripe offer timeline.",
        timestamp: "Today, 8:45 AM",
      },
    ],
    jobUrl: "https://anthropic.com/careers",
  },
  {
    id: "opp-linear",
    code: "BC-103",
    trackKey: "devtools",
    company: "Linear",
    companyDomain: "linear.app",
    role: "Senior Product Engineer",
    location: "Remote (US/EU)",
    remoteStatus: "Remote",
    stage: "Interviewing",
    priority: "High",
    matchScore: 95,
    strengths: [
      "Craft-first keyboard UX, local-first sync & zero-latency interactions",
      "Strong overlap with Founding Full-Stack Engineer portfolio case studies",
      "Direct intro via Karri Saarinen (Co-Founder)",
    ],
    gaps: [
      "Sync-engine CRDT internals less documented on current resume",
    ],
    resumeVariant: "Founding Full-Stack Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 220000,
    salaryMax: 250000,
    targetComp: 235000,
    warmPaths: 3,
    topConnection: "Karri Saarinen (1st · Co-Founder)",
    contacts: [
      {
        id: "c-lin-1",
        name: "Karri Saarinen",
        role: "Co-Founder & CEO",
        degree: "1st",
        channel: "LinkedIn",
        status: "Replied",
      },
    ],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Linear Work Trial — Kickoff Notes",
    lastEmailPreview:
      "Excited for the 2-day paid work trial next week. Repo access and scope doc are attached.",
    lastActivityLabel: "Today, 8:12 AM",
    followUp: {
      label: "Confirm work-trial dates",
      dueDate: "Dec 5",
      state: "scheduled",
    },
    tags: ["Top Match", "Remote", "Gmail Reply"],
    subtasks: [
      { id: "ln-1", title: "Craft prose-mirrored cover note", done: true },
      { id: "ln-2", title: "Pass founder product walkthrough", done: true },
      { id: "ln-3", title: "Review paid work-trial environment setup", done: false },
    ],
    activity: [
      {
        id: "act-ln-1",
        kind: "gmail",
        actor: "Linear Recruiting",
        message: "Invited to 2-day paid work trial after strong product-craft interview.",
        timestamp: "Today, 8:12 AM",
      },
    ],
    jobUrl: "https://linear.app/careers",
  },
  {
    id: "opp-modal",
    code: "BC-104",
    trackKey: "ai-infra",
    company: "Modal",
    companyDomain: "modal.com",
    role: "Senior Full-Stack Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Interviewing",
    priority: "High",
    matchScore: 93,
    strengths: [
      "Developer dashboards, telemetry logs & real-time streaming UI",
      "Strong full-stack TypeScript + Python familiarity",
    ],
    gaps: [
      "Rust container-runtime experience is nice-to-have",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Drafted",
    salaryMin: 220000,
    salaryMax: 250000,
    targetComp: 235000,
    warmPaths: 3,
    topConnection: "Devon Park (1st · Eng Lead)",
    contacts: [
      {
        id: "c-mod-1",
        name: "Devon Park",
        role: "Engineering Lead, Console",
        degree: "1st",
        channel: "LinkedIn",
        status: "Replied",
      },
    ],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Modal Technical Deep Dive — Confirmed",
    lastEmailPreview:
      "You're all set for Thursday at 11am CT with Devon and Erik on console observability UX.",
    lastActivityLabel: "Today, 7:15 AM",
    followUp: null,
    tags: ["Remote", "Warm Intro", "Tailored CV"],
    subtasks: [
      { id: "md-1", title: "Tailor AI Product Engineer resume for observability metrics", done: true },
      { id: "md-2", title: "Build sample Modal app to reference in interview", done: true },
      { id: "md-3", title: "Prepare architecture questions for Devon", done: false },
    ],
    activity: [
      {
        id: "act-mod-1",
        kind: "gmail",
        actor: "Modal Recruiting",
        message: "Confirmed technical deep-dive session for Dec 4 at 11:00 AM.",
        timestamp: "Today, 7:15 AM",
      },
    ],
    jobUrl: "https://modal.com/careers",
  },
  {
    id: "opp-ramp",
    code: "BC-105",
    trackKey: "fintech",
    company: "Ramp",
    companyDomain: "ramp.com",
    role: "Senior Product Engineer",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    stage: "Interviewing",
    priority: "Medium",
    matchScore: 90,
    strengths: [
      "Fast shipping cadence on high-volume B2B financial workflows",
      "Warm connection with Claire Bennett (PM)",
    ],
    gaps: [
      "NYC hybrid cadence vs. remote preference",
    ],
    resumeVariant: "Founding Full-Stack Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Drafted",
    salaryMin: 215000,
    salaryMax: 240000,
    targetComp: 228000,
    warmPaths: 3,
    topConnection: "Claire Bennett (1st · PM)",
    contacts: [
      {
        id: "c-rmp-1",
        name: "Claire Bennett",
        role: "Senior PM, Treasury",
        degree: "1st",
        channel: "LinkedIn",
        status: "Warm intro",
      },
    ],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Next Steps: Ramp Product Design & Eng Pair",
    lastEmailPreview:
      "Great chatting earlier — send over 3 windows that work next week for the pairing round.",
    lastActivityLabel: "Yesterday, 5:40 PM",
    followUp: {
      label: "Reply with 3 interview windows",
      dueDate: "Overdue",
      state: "overdue",
    },
    tags: ["Follow-Up Due", "Gmail Reply"],
    subtasks: [
      { id: "rm-1", title: "Complete initial technical screen", done: true },
      { id: "rm-2", title: "Send pairing round availability in Gmail", done: false },
    ],
    activity: [
      {
        id: "act-rm-1",
        kind: "gmail",
        actor: "Ramp Recruiting",
        message: "Requested availability for pairing round with Treasury team.",
        timestamp: "Yesterday, 5:40 PM",
      },
    ],
    jobUrl: "https://ramp.com/careers",
  },

  // ── Outreach ──────────────────────────────────────────────────────────
  {
    id: "opp-cursor",
    code: "BC-106",
    trackKey: "ai-infra",
    company: "Cursor",
    companyDomain: "cursor.com",
    role: "Product Engineer, Agent UX",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Outreach",
    priority: "High",
    matchScore: 92,
    strengths: [
      "Direct experience building agent drawers, composers & diff workflows",
      "Strong overlap with code-editor UI latency requirements",
    ],
    gaps: [
      "VS Code / Electron extension internals not emphasized yet",
    ],
    resumeVariant: "Founding Full-Stack Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 235000,
    salaryMax: 270000,
    targetComp: 250000,
    warmPaths: 3,
    topConnection: "Samir Patel (2nd · Design Eng)",
    contacts: [
      {
        id: "c-cur-1",
        name: "Samir Patel",
        role: "Design Engineer",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Pending",
      },
    ],
    gmailSynced: true,
    responded: false,
    lastActivityLabel: "Yesterday, 4:20 PM",
    followUp: {
      label: "Follow up on warm intro via Maya Lin",
      dueDate: "Tomorrow",
      state: "due-soon",
    },
    tags: ["High Match", "Follow-Up Due", "Warm Intro"],
    subtasks: [
      { id: "cu-1", title: "Ask Maya for 2nd-degree intro to Samir Patel", done: true },
      { id: "cu-2", title: "Record 90s Loom demo of agent composer work", done: false },
      { id: "cu-3", title: "Send concise founder note via LinkedIn", done: false },
    ],
    activity: [
      {
        id: "act-cu-1",
        kind: "linkedin",
        actor: "Unipile Sync",
        message: "Identified 3 warm paths via Maya Lin → Samir Patel (Design Eng at Cursor).",
        timestamp: "Yesterday, 4:20 PM",
      },
    ],
    jobUrl: "https://cursor.com/careers",
  },
  {
    id: "opp-vercel",
    code: "BC-107",
    trackKey: "devtools",
    company: "Vercel",
    companyDomain: "vercel.com",
    role: "Staff DX Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Outreach",
    priority: "High",
    matchScore: 91,
    strengths: [
      "Deep Next.js 16, Turbopack, App Router & AI SDK fluency",
      "1st-degree connection with Priya Nair (DX Lead)",
    ],
    gaps: [
      "Public conference speaking / DevRel writing could be highlighted more",
    ],
    resumeVariant: "Founding Full-Stack Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "Drafted",
    salaryMin: 220000,
    salaryMax: 250000,
    targetComp: 235000,
    warmPaths: 4,
    topConnection: "Priya Nair (1st · DX Lead)",
    contacts: [
      {
        id: "c-ver-1",
        name: "Priya Nair",
        role: "DX Engineering Lead",
        degree: "1st",
        channel: "LinkedIn",
        status: "Pending",
      },
    ],
    gmailSynced: false,
    responded: false,
    lastActivityLabel: "Yesterday, 1:50 PM",
    followUp: {
      label: "Nudge Priya with tailored DX resume",
      dueDate: "Tomorrow",
      state: "due-soon",
    },
    tags: ["Remote", "Warm Intro", "Follow-Up Due"],
    subtasks: [
      { id: "vc-1", title: "Generate DX-focused resume tweaks", done: false },
      { id: "vc-2", title: "Send LinkedIn DM to Priya Nair", done: true },
    ],
    activity: [
      {
        id: "act-vc-1",
        kind: "linkedin",
        actor: "You",
        message: "Sent outreach message to Priya Nair referencing Next.js cache components work.",
        timestamp: "Yesterday, 1:50 PM",
      },
    ],
    jobUrl: "https://vercel.com/careers",
  },
  {
    id: "opp-notion",
    code: "BC-108",
    trackKey: "saas",
    company: "Notion",
    companyDomain: "notion.so",
    role: "Senior Product Engineer, AI",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    stage: "Outreach",
    priority: "Medium",
    matchScore: 86,
    strengths: [
      "Rich-text editors, block models & AI inline assistance",
    ],
    gaps: [
      "Requires hybrid presence in NYC",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "None",
    salaryMin: 210000,
    salaryMax: 240000,
    targetComp: 225000,
    warmPaths: 2,
    topConnection: "Owen Grant (2nd · EM)",
    contacts: [
      {
        id: "c-not-1",
        name: "Owen Grant",
        role: "Engineering Manager, AI Workspace",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Pending",
      },
    ],
    gmailSynced: false,
    responded: false,
    lastActivityLabel: "Dec 1",
    followUp: {
      label: "Check if Owen accepted connection",
      dueDate: "Dec 6",
      state: "scheduled",
    },
    tags: ["Warm Intro"],
    subtasks: [
      { id: "nt-1", title: "Request intro to Owen Grant", done: true },
      { id: "nt-2", title: "Draft style-mirrored cover letter", done: false },
    ],
    activity: [
      {
        id: "act-nt-1",
        kind: "agent",
        actor: "Orion",
        message: "Recommended 'AI Product Engineer' resume variant (+6pt match lift over Founding Full-Stack).",
        timestamp: "Dec 1, 6:05 PM",
      },
    ],
    jobUrl: "https://notion.so/careers",
  },

  // ── Applied ───────────────────────────────────────────────────────────
  {
    id: "opp-mercury",
    code: "BC-109",
    trackKey: "fintech",
    company: "Mercury",
    companyDomain: "mercury.com",
    role: "Staff Full-Stack Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Applied",
    priority: "Medium",
    matchScore: 89,
    strengths: [
      "Clean, calm financial UI craft & end-to-end TypeScript ownership",
      "Fully remote US culture match",
    ],
    gaps: [
      "Haskell backend familiarity is a plus",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 205000,
    salaryMax: 235000,
    targetComp: 220000,
    warmPaths: 2,
    topConnection: "Noah Alvarez (2nd · Staff Eng)",
    contacts: [
      {
        id: "c-mer-1",
        name: "Noah Alvarez",
        role: "Staff Engineer",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: true,
    responded: false,
    lastEmailSubject: "Thanks for applying to Mercury!",
    lastEmailPreview: "We received your application for Staff Full-Stack Engineer.",
    lastActivityLabel: "Dec 1",
    followUp: {
      label: "Send warm follow-up via Noah Alvarez",
      dueDate: "Dec 6",
      state: "scheduled",
    },
    tags: ["Remote", "Tailored CV"],
    subtasks: [
      { id: "me-1", title: "Submit application with Staff Systems Engineer CV", done: true },
      { id: "me-2", title: "Reach out to Noah Alvarez for internal referral", done: false },
    ],
    activity: [
      {
        id: "act-me-1",
        kind: "gmail",
        actor: "Mercury Recruiting",
        message: "Auto-matched application confirmation email in Gmail.",
        timestamp: "Dec 1, 11:30 AM",
      },
    ],
    jobUrl: "https://mercury.com/jobs",
  },
  {
    id: "opp-supabase",
    code: "BC-110",
    trackKey: "devtools",
    company: "Supabase",
    companyDomain: "supabase.com",
    role: "Senior Dashboard Engineer",
    location: "Remote (Global)",
    remoteStatus: "Remote",
    stage: "Applied",
    priority: "Medium",
    matchScore: 89,
    strengths: [
      "PostgreSQL/data-table UX, open-source tooling & async remote team",
    ],
    gaps: [
      "Comp ceiling slightly below top AI/Fintech tier",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Drafted",
    salaryMin: 195000,
    salaryMax: 225000,
    targetComp: 210000,
    warmPaths: 2,
    topConnection: "Liam O'Connor (2nd · Eng)",
    contacts: [
      {
        id: "c-sup-1",
        name: "Liam O'Connor",
        role: "Senior Engineer, Studio",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: true,
    responded: false,
    lastActivityLabel: "Dec 1",
    followUp: null,
    tags: ["Remote", "Tailored CV"],
    subtasks: [
      { id: "su-1", title: "Submit tailored application", done: true },
      { id: "su-2", title: "Open small PR or share Studio feedback", done: false },
    ],
    activity: [
      {
        id: "act-su-1",
        kind: "stage",
        actor: "You",
        message: "Moved from Saved → Applied with Staff Systems Engineer v3.2.",
        timestamp: "Dec 1, 9:45 AM",
      },
    ],
    jobUrl: "https://supabase.com/careers",
  },
  {
    id: "opp-perplexity",
    code: "BC-111",
    trackKey: "ai-infra",
    company: "Perplexity",
    companyDomain: "perplexity.ai",
    role: "Senior Frontend Systems Eng",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Applied",
    priority: "Medium",
    matchScore: 88,
    strengths: [
      "High-throughput streaming citation UI and fast search interactions",
    ],
    gaps: [
      "Needs stronger consumer growth metrics in cover letter",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Drafted",
    salaryMin: 215000,
    salaryMax: 245000,
    targetComp: 230000,
    warmPaths: 2,
    topConnection: "Elena Cho (2nd · Product)",
    contacts: [
      {
        id: "c-ppx-1",
        name: "Elena Cho",
        role: "Product Lead, Search",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: true,
    responded: false,
    lastActivityLabel: "Dec 1",
    followUp: {
      label: "Follow up after 5 business days",
      dueDate: "Dec 8",
      state: "scheduled",
    },
    tags: ["Remote"],
    subtasks: [
      { id: "px-1", title: "Submit application", done: true },
      { id: "px-2", title: "Request warm path via Elena Cho", done: false },
    ],
    activity: [
      {
        id: "act-px-1",
        kind: "gmail",
        actor: "Perplexity Recruiting",
        message: "Application confirmation synced from Gmail.",
        timestamp: "Dec 1, 2:10 PM",
      },
    ],
    jobUrl: "https://perplexity.ai/hub/careers",
  },
  {
    id: "opp-figma",
    code: "BC-112",
    trackKey: "saas",
    company: "Figma",
    companyDomain: "figma.com",
    role: "Staff Design Systems Eng",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Applied",
    priority: "Low",
    matchScore: 87,
    strengths: [
      "Token systems, Radix/Base UI primitives & component API design",
    ],
    gaps: [
      "WebGL/C++ canvas rendering experience not present",
    ],
    resumeVariant: "Founding Full-Stack Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "None",
    salaryMin: 230000,
    salaryMax: 260000,
    targetComp: 245000,
    warmPaths: 2,
    topConnection: "Hannah Brooks (1st · Design)",
    contacts: [
      {
        id: "c-fig-1",
        name: "Hannah Brooks",
        role: "Staff Product Designer",
        degree: "1st",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: true,
    responded: false,
    lastActivityLabel: "Dec 2",
    followUp: null,
    tags: ["Warm Intro"],
    subtasks: [
      { id: "fg-1", title: "Apply via Hannah's referral link", done: true },
    ],
    activity: [
      {
        id: "act-fg-1",
        kind: "stage",
        actor: "You",
        message: "Applied to Staff Design Systems Eng.",
        timestamp: "Dec 2, 10:30 AM",
      },
    ],
    jobUrl: "https://figma.com/careers",
  },

  // ── Saved ─────────────────────────────────────────────────────────────
  {
    id: "opp-brex",
    code: "BC-113",
    trackKey: "fintech",
    company: "Brex",
    companyDomain: "brex.com",
    role: "Principal UI Architect",
    location: "San Francisco, CA",
    remoteStatus: "On-site",
    stage: "Saved",
    priority: "Low",
    matchScore: 84,
    strengths: [
      "Enterprise fintech architecture & multi-team design systems",
    ],
    gaps: [
      "On-site SF requirement conflicts with remote preference",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "None",
    salaryMin: 225000,
    salaryMax: 255000,
    targetComp: 240000,
    warmPaths: 1,
    topConnection: "Tessa Kim (2nd · Recruiting)",
    contacts: [
      {
        id: "c-brx-1",
        name: "Tessa Kim",
        role: "Technical Recruiting",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: false,
    responded: false,
    lastActivityLabel: "Nov 30",
    followUp: null,
    tags: ["Needs Tailoring"],
    subtasks: [
      { id: "bx-1", title: "Confirm remote exception possibility", done: false },
      { id: "bx-2", title: "Tailor Staff Systems Engineer resume", done: false },
    ],
    activity: [
      {
        id: "act-bx-1",
        kind: "agent",
        actor: "Orion",
        message: "Extracted comp range ($225k–$255k) and flagged On-site status as potential dealbreaker.",
        timestamp: "Nov 30, 3:18 PM",
      },
    ],
    jobUrl: "https://brex.com/careers",
  },
  {
    id: "opp-loom",
    code: "BC-114",
    trackKey: "saas",
    company: "Atlassian / Loom",
    companyDomain: "loom.com",
    role: "Senior Frontend Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Saved",
    priority: "Low",
    matchScore: 82,
    strengths: [
      "Remote-first team, rich media interaction & browser APIs",
    ],
    gaps: [
      "Target comp below $220k floor",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "None",
    salaryMin: 190000,
    salaryMax: 215000,
    targetComp: 205000,
    warmPaths: 1,
    topConnection: "Rachel Wu (2nd · Eng)",
    contacts: [
      {
        id: "c-loo-1",
        name: "Rachel Wu",
        role: "Senior Engineer",
        degree: "2nd",
        channel: "LinkedIn",
        status: "Not contacted",
      },
    ],
    gmailSynced: false,
    responded: false,
    lastActivityLabel: "Nov 29",
    followUp: null,
    tags: ["Remote", "Needs Tailoring"],
    subtasks: [
      { id: "lo-1", title: "Decide whether to apply or archive", done: false },
    ],
    activity: [
      {
        id: "act-lo-1",
        kind: "agent",
        actor: "Orion",
        message: "Scored 82% match — strong remote fit, lower comp band.",
        timestamp: "Nov 29, 12:00 PM",
      },
    ],
    jobUrl: "https://atlassian.com/company/careers",
  },

  // ── Closed ────────────────────────────────────────────────────────────
  {
    id: "opp-databricks",
    code: "BC-098",
    trackKey: "ai-infra",
    company: "Databricks",
    companyDomain: "databricks.com",
    role: "Staff UI Engineer, Mosaic AI",
    location: "Mountain View, CA",
    remoteStatus: "Hybrid",
    stage: "Closed",
    priority: "Low",
    matchScore: 85,
    strengths: [
      "Strong data-notebook & AI platform UI background",
    ],
    gaps: [
      "Withdrew — commute & team scope misaligned with product-eng goals",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 235000,
    salaryMax: 265000,
    targetComp: 250000,
    warmPaths: 2,
    topConnection: "Marcus Vance (1st · Eng)",
    contacts: [],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Re: Databricks Mosaic AI — Following Up",
    lastEmailPreview: "Appreciate the transparency — let's stay in touch for future remote roles.",
    lastActivityLabel: "Nov 25",
    followUp: null,
    tags: ["Withdrew"],
    subtasks: [
      { id: "db-1", title: "Send polite withdrawal note", done: true },
    ],
    activity: [
      {
        id: "act-db-1",
        kind: "stage",
        actor: "You",
        message: "Withdrew after recruiter call due to South Bay commute.",
        timestamp: "Nov 25, 2:15 PM",
      },
    ],
    jobUrl: "https://databricks.com/company/careers",
  },
  {
    id: "opp-rippling",
    code: "BC-097",
    trackKey: "fintech",
    company: "Rippling",
    companyDomain: "rippling.com",
    role: "Staff Frontend Engineer",
    location: "San Francisco, CA",
    remoteStatus: "On-site",
    stage: "Closed",
    priority: "Low",
    matchScore: 79,
    strengths: [
      "Complex B2B platform workflows & permissions modeling",
    ],
    gaps: [
      "5-day on-site requirement — passed early",
    ],
    resumeVariant: "Staff Systems Engineer",
    tailoredResumeReady: false,
    coverLetterStatus: "None",
    salaryMin: 220000,
    salaryMax: 250000,
    targetComp: 235000,
    warmPaths: 1,
    topConnection: "Danica Ortiz (2nd · EM)",
    contacts: [],
    gmailSynced: true,
    responded: true,
    lastActivityLabel: "Nov 22",
    followUp: null,
    tags: ["Passed"],
    subtasks: [],
    activity: [
      {
        id: "act-rp-1",
        kind: "stage",
        actor: "You",
        message: "Closed — 5x/wk in-office dealbreaker.",
        timestamp: "Nov 22, 4:00 PM",
      },
    ],
    jobUrl: "https://rippling.com/careers",
  },

  // ── Lost ──────────────────────────────────────────────────────────────
  {
    id: "opp-scale",
    code: "BC-096",
    trackKey: "ai-infra",
    company: "Scale AI",
    companyDomain: "scale.com",
    role: "Staff Frontend Engineer, GenAI",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Lost",
    priority: "Low",
    matchScore: 86,
    strengths: [
      "Strong evaluation tooling & high-density data review UI experience",
    ],
    gaps: [
      "Team filled headcount with an internal transfer after onsite",
    ],
    resumeVariant: "AI Product Engineer",
    tailoredResumeReady: true,
    coverLetterStatus: "Ready",
    salaryMin: 240000,
    salaryMax: 270000,
    targetComp: 255000,
    warmPaths: 2,
    topConnection: "Kevin Zhou (2nd · Eng)",
    contacts: [],
    gmailSynced: true,
    responded: true,
    lastEmailSubject: "Update on your Scale AI application",
    lastEmailPreview:
      "Thank you for spending time with the team — we moved forward with an internal candidate for this req.",
    lastActivityLabel: "Nov 20",
    followUp: null,
    tags: ["Lost"],
    subtasks: [],
    activity: [
      {
        id: "act-sc-1",
        kind: "gmail",
        actor: "Scale AI Recruiting",
        message: "Role filled internally after final loop; invited to reconnect in Q1.",
        timestamp: "Nov 20, 3:10 PM",
      },
    ],
    jobUrl: "https://scale.com/careers",
  },
];
