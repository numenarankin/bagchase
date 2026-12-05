import { bagchaseHref } from "@/lib/bagchase/canonical";

export type PipelineStage =
  | "Saved"
  | "Applied"
  | "Outreach"
  | "Interviewing"
  | "Offer";

export type RemoteStatus = "Remote" | "Hybrid" | "On-site";

export type CanonicalResumeVariant =
  | "Staff Systems Engineer"
  | "AI Product Engineer"
  | "Founding Full-Stack Engineer";

export type ResumeVariant =
  | CanonicalResumeVariant
  | "AI Systems"
  | "Product Eng"
  | "Staff Full-Stack";

export interface OpportunityRow {
  id: string;
  trackKey: string;
  company: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  stage: PipelineStage;
  /** AI-assisted resume + context match score (0–100). */
  matchScore: number;
  resumeVariant: ResumeVariant;
  /** Number of LinkedIn warm introduction routes identified. */
  warmPaths: number;
  topConnection: string;
  /** Target total comp midpoint in USD. */
  targetComp: number;
  /** Whether a recruiter/company email thread has replied. */
  responded: boolean;
  /** Whether Gmail or LinkedIn activity occurred today. */
  activeToday: boolean;
  lastActivityAt: string;
  /** Number of follow-up reminders due within 48h. */
  followUpsDue: number;
  /** Follow-up adherence rate (0–1). */
  followUpAdherence: number;
  /** Applications submitted in the last 7 days (0 or 1 per role). */
  applied7d: number;
  /** Short-window (7d) and 30d match/momentum moves. */
  matchChange7d: number | null;
  matchChange30d: number | null;
}

export interface TrackSummaryRow {
  key: string;
  name: string;
  activeRoles: number;
  activeChange7d: number | null;
  activeChange30d: number | null;
  avgMatch: number;
  matchChange7d: number | null;
  matchChange30d: number | null;
  warmPaths: number;
  avgTargetComp: number;
  responseRate: number;
  responseChange7d: number | null;
  responseChange30d: number | null;
  followUpsDue: number;
  activeToday: boolean;
  lastActivityAt: string;
}

export interface ActivitySeriesPoint {
  /** ISO date ("YYYY-MM-DD") for daily/weekly buckets, or "YYYY-MM" for monthly. */
  date: string;
  applications: number;
  responses: number;
  interviews: number;
  outreach: number;
  avgMatch: number;
  followUpAdherence: number;
}

export interface TrackActivitySeries {
  trackKey: string;
  daily: ActivitySeriesPoint[];
  monthly: ActivitySeriesPoint[];
}

export type TaskCategory = "Follow-up" | "Outreach" | "Application" | "Prep";

export interface DashboardTask {
  id: string;
  title: string;
  company: string;
  category: TaskCategory;
  /** Short context tag tied to BagChase integrations (Gmail, LinkedIn, Resume, etc.). */
  sourceTag: string;
  /** Human-readable due label ("Today", "Tomorrow", "Dec 5"). */
  dueLabel: string;
  dueToday: boolean;
  completed: boolean;
  /** Canonical BagChase destination route for this task. */
  targetHref: string;
}

export interface DiscoveredJob {
  id: string;
  company: string;
  role: string;
  location: string;
  remoteStatus: RemoteStatus;
  salaryMin: number;
  salaryMax: number;
  matchScore: number;
  matchNote: string;
  recommendedResume: ResumeVariant;
  warmPaths: number;
  topConnection: string | null;
  foundLabel: string;
  source: string;
}

export interface GoalSnapshot {
  overallPct: number;
  weeklyApps: { done: number; target: number };
  warmOutreach: { done: number; target: number };
  followUpAdherencePct: number;
}

export interface DashboardSnapshot {
  applications7d: number;
  applicationsChange7d: number;
  applicationsChange30d: number;
  responseRate: number;
  responseChange7d: number;
  responseChange30d: number;
  interviewConversion: number;
  interviewChange7d: number;
  interviewChange30d: number;
  goals: GoalSnapshot;
  tracks: TrackSummaryRow[];
  opportunities: OpportunityRow[];
  tasks: DashboardTask[];
  discoveredJobs: DiscoveredJob[];
  dailyByTrack: TrackActivitySeries[];
  monthlyAll: ActivitySeriesPoint[];
  briefSummary: {
    activeCount: number;
    interviewCount: number;
    followUpsDue: number;
    repliedCompanies: string[];
    warmPathsTotal: number;
    avgMatchTop: number;
    discoveredCount: number;
    weeklyAppsDone: number;
    weeklyAppsTarget: number;
  };
}

const TRACK_META: Record<
  string,
  {
    name: string;
    activeChange7d: number;
    activeChange30d: number;
    matchChange7d: number;
    matchChange30d: number;
    responseChange7d: number;
    responseChange30d: number;
  }
> = {
  "ai-infra": {
    name: "AI & Infrastructure",
    activeChange7d: 0.25,
    activeChange30d: 0.3333,
    matchChange7d: 0.024,
    matchChange30d: 0.048,
    responseChange7d: 0.083,
    responseChange30d: 0.125,
  },
  fintech: {
    name: "Fintech & Payments",
    activeChange7d: 0.1429,
    activeChange30d: 0.2,
    matchChange7d: 0.016,
    matchChange30d: 0.031,
    responseChange7d: 0.05,
    responseChange30d: 0.092,
  },
  devtools: {
    name: "Developer Tools",
    activeChange7d: 0.0,
    activeChange30d: 0.25,
    matchChange7d: 0.012,
    matchChange30d: 0.029,
    responseChange7d: 0.042,
    responseChange30d: 0.075,
  },
  saas: {
    name: "Growth SaaS",
    activeChange7d: -0.1,
    activeChange30d: 0.0833,
    matchChange7d: -0.008,
    matchChange30d: 0.015,
    responseChange7d: -0.025,
    responseChange30d: 0.038,
  },
};

const OPPORTUNITIES: OpportunityRow[] = [
  // AI & Infrastructure
  {
    id: "opp-anthropic",
    trackKey: "ai-infra",
    company: "Anthropic",
    role: "Staff Product Engineer",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Interviewing",
    matchScore: 96,
    resumeVariant: "AI Product Engineer",
    warmPaths: 4,
    topConnection: "Maya Lin (1st · Staff Eng)",
    targetComp: 265000,
    responded: true,
    activeToday: true,
    lastActivityAt: "2026-12-03T08:42",
    followUpsDue: 1,
    followUpAdherence: 1.0,
    applied7d: 1,
    matchChange7d: 0.032,
    matchChange30d: 0.051,
  },
  {
    id: "opp-modal",
    trackKey: "ai-infra",
    company: "Modal",
    role: "Senior Full-Stack Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Interviewing",
    matchScore: 93,
    resumeVariant: "AI Product Engineer",
    warmPaths: 3,
    topConnection: "Devon Park (1st · Eng Lead)",
    targetComp: 235000,
    responded: true,
    activeToday: true,
    lastActivityAt: "2026-12-03T07:15",
    followUpsDue: 0,
    followUpAdherence: 0.96,
    applied7d: 1,
    matchChange7d: 0.021,
    matchChange30d: 0.044,
  },
  {
    id: "opp-cursor",
    trackKey: "ai-infra",
    company: "Cursor",
    role: "Product Engineer, Agent UX",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Outreach",
    matchScore: 92,
    resumeVariant: "AI Product Engineer",
    warmPaths: 3,
    topConnection: "Samir Patel (2nd · Design Eng)",
    targetComp: 250000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-02T16:20",
    followUpsDue: 1,
    followUpAdherence: 0.92,
    applied7d: 1,
    matchChange7d: 0.018,
    matchChange30d: 0.036,
  },
  {
    id: "opp-perplexity",
    trackKey: "ai-infra",
    company: "Perplexity",
    role: "Senior Frontend Systems Eng",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Applied",
    matchScore: 88,
    resumeVariant: "AI Product Engineer",
    warmPaths: 2,
    topConnection: "Elena Cho (2nd · Product)",
    targetComp: 230000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-01T14:10",
    followUpsDue: 0,
    followUpAdherence: 0.9,
    applied7d: 1,
    matchChange7d: 0.011,
    matchChange30d: 0.025,
  },

  // Fintech & Payments
  {
    id: "opp-stripe",
    trackKey: "fintech",
    company: "Stripe",
    role: "Staff Engineer, Billing UI",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Offer",
    matchScore: 94,
    resumeVariant: "Staff Systems Engineer",
    warmPaths: 5,
    topConnection: "Lauren Cho (1st · Recruiting)",
    targetComp: 255000,
    responded: true,
    activeToday: true,
    lastActivityAt: "2026-12-03T09:05",
    followUpsDue: 0,
    followUpAdherence: 1.0,
    applied7d: 0,
    matchChange7d: 0.026,
    matchChange30d: 0.049,
  },
  {
    id: "opp-ramp",
    trackKey: "fintech",
    company: "Ramp",
    role: "Senior Product Engineer",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    stage: "Interviewing",
    matchScore: 90,
    resumeVariant: "Founding Full-Stack Engineer",
    warmPaths: 3,
    topConnection: "Claire Bennett (1st · PM)",
    targetComp: 225000,
    responded: true,
    activeToday: false,
    lastActivityAt: "2026-12-02T17:40",
    followUpsDue: 1,
    followUpAdherence: 0.94,
    applied7d: 0,
    matchChange7d: 0.014,
    matchChange30d: 0.028,
  },
  {
    id: "opp-mercury",
    trackKey: "fintech",
    company: "Mercury",
    role: "Staff Full-Stack Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Applied",
    matchScore: 89,
    resumeVariant: "Founding Full-Stack Engineer",
    warmPaths: 2,
    topConnection: "Noah Alvarez (2nd · Staff Eng)",
    targetComp: 220000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-01T11:30",
    followUpsDue: 0,
    followUpAdherence: 0.91,
    applied7d: 1,
    matchChange7d: 0.009,
    matchChange30d: 0.022,
  },
  {
    id: "opp-brex",
    trackKey: "fintech",
    company: "Brex",
    role: "Principal UI Architect",
    location: "San Francisco, CA",
    remoteStatus: "On-site",
    stage: "Saved",
    matchScore: 84,
    resumeVariant: "Staff Systems Engineer",
    warmPaths: 1,
    topConnection: "Tessa Kim (2nd · Recruiting)",
    targetComp: 240000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-11-30T15:18",
    followUpsDue: 0,
    followUpAdherence: 0.88,
    applied7d: 0,
    matchChange7d: -0.005,
    matchChange30d: 0.012,
  },

  // Developer Tools
  {
    id: "opp-linear",
    trackKey: "devtools",
    company: "Linear",
    role: "Senior Product Engineer",
    location: "Remote (US/EU)",
    remoteStatus: "Remote",
    stage: "Interviewing",
    matchScore: 95,
    resumeVariant: "Staff Systems Engineer",
    warmPaths: 3,
    topConnection: "Karri Saarinen (1st · Co-Founder)",
    targetComp: 230000,
    responded: true,
    activeToday: true,
    lastActivityAt: "2026-12-03T08:12",
    followUpsDue: 0,
    followUpAdherence: 0.98,
    applied7d: 0,
    matchChange7d: 0.028,
    matchChange30d: 0.045,
  },
  {
    id: "opp-vercel",
    trackKey: "devtools",
    company: "Vercel",
    role: "Staff DX Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Outreach",
    matchScore: 91,
    resumeVariant: "Staff Systems Engineer",
    warmPaths: 4,
    topConnection: "Priya Nair (1st · DX Lead)",
    targetComp: 235000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-02T13:50",
    followUpsDue: 1,
    followUpAdherence: 0.92,
    applied7d: 1,
    matchChange7d: 0.015,
    matchChange30d: 0.031,
  },
  {
    id: "opp-supabase",
    trackKey: "devtools",
    company: "Supabase",
    role: "Senior Dashboard Engineer",
    location: "Remote (Global)",
    remoteStatus: "Remote",
    stage: "Applied",
    matchScore: 89,
    resumeVariant: "Founding Full-Stack Engineer",
    warmPaths: 2,
    topConnection: "Liam O'Connor (2nd · Eng)",
    targetComp: 210000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-01T09:45",
    followUpsDue: 0,
    followUpAdherence: 0.9,
    applied7d: 1,
    matchChange7d: 0.006,
    matchChange30d: 0.019,
  },

  // Growth SaaS
  {
    id: "opp-figma",
    trackKey: "saas",
    company: "Figma",
    role: "Staff Design Systems Eng",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    stage: "Applied",
    matchScore: 87,
    resumeVariant: "Staff Systems Engineer",
    warmPaths: 2,
    topConnection: "Hannah Brooks (1st · Design)",
    targetComp: 245000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-02T10:30",
    followUpsDue: 0,
    followUpAdherence: 0.89,
    applied7d: 1,
    matchChange7d: -0.004,
    matchChange30d: 0.014,
  },
  {
    id: "opp-notion",
    trackKey: "saas",
    company: "Notion",
    role: "Senior Product Engineer, AI",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    stage: "Outreach",
    matchScore: 86,
    resumeVariant: "AI Product Engineer",
    warmPaths: 2,
    topConnection: "Owen Grant (2nd · EM)",
    targetComp: 225000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-12-01T18:05",
    followUpsDue: 0,
    followUpAdherence: 0.86,
    applied7d: 0,
    matchChange7d: -0.009,
    matchChange30d: 0.011,
  },
  {
    id: "opp-loom",
    trackKey: "saas",
    company: "Atlassian / Loom",
    role: "Senior Frontend Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    stage: "Saved",
    matchScore: 82,
    resumeVariant: "Founding Full-Stack Engineer",
    warmPaths: 1,
    topConnection: "Rachel Wu (2nd · Eng)",
    targetComp: 205000,
    responded: false,
    activeToday: false,
    lastActivityAt: "2026-11-29T12:00",
    followUpsDue: 0,
    followUpAdherence: 0.85,
    applied7d: 0,
    matchChange7d: -0.012,
    matchChange30d: 0.008,
  },
];

const INITIAL_TASKS: DashboardTask[] = [
  {
    id: "task-anthropic-followup",
    title: "Follow up with Anthropic recruiter on Staff Product Engineer onsite schedule",
    company: "Anthropic",
    category: "Follow-up",
    sourceTag: "Gmail thread",
    dueLabel: "Today",
    dueToday: true,
    completed: false,
    targetHref: bagchaseHref.inbox({ opportunity: "opp-anthropic" }),
  },
  {
    id: "task-stripe-offer",
    title: "Reply to Stripe Billing UI recruiter thread to confirm comp review call",
    company: "Stripe",
    category: "Follow-up",
    sourceTag: "Gmail reply",
    dueLabel: "Today",
    dueToday: true,
    completed: false,
    targetHref: bagchaseHref.inbox({ opportunity: "opp-stripe" }),
  },
  {
    id: "task-cursor-intro",
    title: "Message Samir Patel for a warm LinkedIn intro to Cursor Agent UX team",
    company: "Cursor",
    category: "Outreach",
    sourceTag: "LinkedIn 2nd",
    dueLabel: "Today",
    dueToday: true,
    completed: false,
    targetHref: bagchaseHref.network({ company: "Cursor" }),
  },
  {
    id: "task-ramp-resume",
    title: "Approve 3 AI-suggested resume tweaks for Ramp Senior Product Engineer",
    company: "Ramp",
    category: "Application",
    sourceTag: "Resume · 90% match",
    dueLabel: "Today",
    dueToday: true,
    completed: false,
    targetHref: bagchaseHref.resumes({ tab: "tailor", role: "role-ramp-product" }),
  },
  {
    id: "task-vercel-cover",
    title: "Generate style-mirrored cover letter and submit Vercel Staff DX Engineer",
    company: "Vercel",
    category: "Application",
    sourceTag: "Cover letter",
    dueLabel: "Tomorrow",
    dueToday: false,
    completed: false,
    targetHref: bagchaseHref.coverLetters({ job: "vercel-staff-dx" }),
  },
  {
    id: "task-linear-prep",
    title: "Review architecture notes ahead of Linear Senior Product Engineer round",
    company: "Linear",
    category: "Prep",
    sourceTag: "Interviewing",
    dueLabel: "Dec 5",
    dueToday: false,
    completed: false,
    targetHref: bagchaseHref.pipeline("opp-linear"),
  },
  {
    id: "task-modal-thanks",
    title: "Send thank-you note to Devon Park after Modal technical screen",
    company: "Modal",
    category: "Outreach",
    sourceTag: "Gmail sent",
    dueLabel: "Today",
    dueToday: false,
    completed: true,
    targetHref: bagchaseHref.inbox({ opportunity: "opp-modal" }),
  },
];

const INITIAL_DISCOVERED_JOBS: DiscoveredJob[] = [
  {
    id: "job-braintrust",
    company: "Braintrust",
    role: "Staff Product Engineer, Evals UI",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    salaryMin: 230000,
    salaryMax: 270000,
    matchScore: 96,
    matchNote: "Strong Next.js + AI tooling overlap; best fit for AI Product Engineer resume.",
    recommendedResume: "AI Product Engineer",
    warmPaths: 3,
    topConnection: "Elena Park (1st · Founding Eng)",
    foundLabel: "28m ago",
    source: "Agent scan",
  },
  {
    id: "job-raycast",
    company: "Raycast",
    role: "Senior Design & Product Engineer",
    location: "Remote (US/EU)",
    remoteStatus: "Remote",
    salaryMin: 195000,
    salaryMax: 230000,
    matchScore: 94,
    matchNote: "High craft keyboard-first UX alignment; matches AI Product Engineer resume.",
    recommendedResume: "AI Product Engineer",
    warmPaths: 2,
    topConnection: "Marcus Cole (2nd · Product)",
    foundLabel: "2h ago",
    source: "Agent scan",
  },
  {
    id: "job-posthog",
    company: "PostHog",
    role: "Product Engineer, Analytics",
    location: "Remote (Global)",
    remoteStatus: "Remote",
    salaryMin: 205000,
    salaryMax: 245000,
    matchScore: 92,
    matchNote: "Direct data-viz + SQL product background; high autonomy remote role.",
    recommendedResume: "Founding Full-Stack Engineer",
    warmPaths: 2,
    topConnection: "Nina Shah (1st · Growth Eng)",
    foundLabel: "3h ago",
    source: "Agent scan",
  },
  {
    id: "job-watershed",
    company: "Watershed",
    role: "Staff Full-Stack Engineer, Core Platform",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    salaryMin: 225000,
    salaryMax: 260000,
    matchScore: 90,
    matchNote: "Enterprise ledger & workflow architecture match; 1 gap on Python ETL.",
    recommendedResume: "Staff Systems Engineer",
    warmPaths: 4,
    topConnection: "David Kim (1st · Staff Eng)",
    foundLabel: "5h ago",
    source: "Agent scan",
  },
  {
    id: "job-resend",
    company: "Resend",
    role: "Senior Dashboard Engineer",
    location: "Remote (US)",
    remoteStatus: "Remote",
    salaryMin: 190000,
    salaryMax: 225000,
    matchScore: 89,
    matchNote: "Developer experience + React 19 stack alignment; fast-moving team.",
    recommendedResume: "Founding Full-Stack Engineer",
    warmPaths: 1,
    topConnection: "Lucas Meyer (2nd · DX)",
    foundLabel: "7h ago",
    source: "Agent scan",
  },
  {
    id: "job-anduril",
    company: "Anduril",
    role: "Staff Frontend Engineer, Lattice UX",
    location: "Costa Mesa, CA",
    remoteStatus: "On-site",
    salaryMin: 240000,
    salaryMax: 285000,
    matchScore: 86,
    matchNote: "Dense operational UI & real-time telemetry fit; on-site requirement.",
    recommendedResume: "Staff Systems Engineer",
    warmPaths: 0,
    topConnection: null,
    foundLabel: "Today",
    source: "Agent scan",
  },
];

/** Deterministic pseudo-noise so time-series curves look organic and never drift across renders. */
function wave(index: number, seed: number): number {
  return Math.sin((index + 1) * 0.65 + seed) * 0.5 + Math.cos((index + 1) * 0.31 + seed * 1.7) * 0.5;
}

function buildDailySeries(trackKey: string, seed: number, weight: number): ActivitySeriesPoint[] {
  const days = 180;
  const end = new Date("2026-12-03T00:00:00Z");
  const rows: ActivitySeriesPoint[] = [];

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const idx = days - 1 - i;
    const progress = idx / days; // gentle upward search momentum over time
    const w = wave(idx, seed);
    const weekday = d.getUTCDay();
    const weekendFactor = weekday === 0 || weekday === 6 ? 0.45 : 1.0;

    const baseApps = (0.35 + progress * 0.42 + (w + 1) * 0.25) * weight * weekendFactor;
    const applications = Math.max(0, Math.round(baseApps * 2) / 2);
    const responses = Math.max(
      0,
      Math.round(applications * (0.28 + progress * 0.14 + Math.max(0, w) * 0.08) * 10) / 10
    );
    const interviews = Math.max(
      0,
      Math.round(responses * (0.48 + progress * 0.18) * 10) / 10
    );
    const outreach = Math.max(
      0,
      Math.round((0.4 + progress * 0.5 + (w + 1) * 0.3) * weight * weekendFactor * 10) / 10
    );
    const avgMatch = Math.min(
      97,
      Math.max(76, Math.round((83 + progress * 9 + w * 2.5 + (trackKey === "ai-infra" ? 2 : 0)) * 10) / 10)
    );
    const followUpAdherence = Math.min(
      100,
      Math.max(72, Math.round((82 + progress * 12 + w * 3) * 10) / 10)
    );

    rows.push({
      date: iso,
      applications,
      responses,
      interviews,
      outreach,
      avgMatch,
      followUpAdherence,
    });
  }

  return rows;
}

function rollupMonthly(daily: ActivitySeriesPoint[]): ActivitySeriesPoint[] {
  const byMonth = new Map<string, ActivitySeriesPoint[]>();
  for (const pt of daily) {
    const month = pt.date.slice(0, 7);
    const arr = byMonth.get(month) ?? [];
    arr.push(pt);
    byMonth.set(month, arr);
  }
  return [...byMonth.entries()].map(([month, pts]) => {
    const sum = (fn: (p: ActivitySeriesPoint) => number) =>
      Math.round(pts.reduce((acc, p) => acc + fn(p), 0) * 10) / 10;
    const avg = (fn: (p: ActivitySeriesPoint) => number) =>
      Math.round((pts.reduce((acc, p) => acc + fn(p), 0) / pts.length) * 10) / 10;
    return {
      date: month,
      applications: sum((p) => p.applications),
      responses: sum((p) => p.responses),
      interviews: sum((p) => p.interviews),
      outreach: sum((p) => p.outreach),
      avgMatch: avg((p) => p.avgMatch),
      followUpAdherence: avg((p) => p.followUpAdherence),
    };
  });
}

function extendHistoricalMonths(recent: ActivitySeriesPoint[], seed: number, weight: number): ActivitySeriesPoint[] {
  const earlierMonths = [
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
  ];
  const prefix: ActivitySeriesPoint[] = earlierMonths.map((month, i) => {
    const w = wave(i, seed + 3);
    const apps = Math.max(2, Math.round((6 + i * 1.4 + w * 2) * weight));
    const responses = Math.max(1, Math.round(apps * (0.24 + i * 0.025) * 10) / 10);
    const interviews = Math.max(0.5, Math.round(responses * 0.45 * 10) / 10);
    const outreach = Math.max(2, Math.round((8 + i * 1.8 + w * 2.5) * weight));
    return {
      date: month,
      applications: apps,
      responses,
      interviews,
      outreach,
      avgMatch: Math.round((79 + i * 1.2 + w * 1.5) * 10) / 10,
      followUpAdherence: Math.round((78 + i * 2 + w * 2) * 10) / 10,
    };
  });
  return [...prefix, ...recent];
}

export function getDashboardSnapshot(): DashboardSnapshot {
  const trackWeights: Record<string, { seed: number; weight: number }> = {
    "ai-infra": { seed: 1.1, weight: 1.35 },
    fintech: { seed: 2.4, weight: 1.2 },
    devtools: { seed: 3.7, weight: 1.05 },
    saas: { seed: 5.2, weight: 0.85 },
  };

  const dailyByTrack: TrackActivitySeries[] = Object.entries(trackWeights).map(
    ([trackKey, { seed, weight }]) => {
      const daily = buildDailySeries(trackKey, seed, weight);
      const monthly = extendHistoricalMonths(rollupMonthly(daily), seed, weight);
      return { trackKey, daily, monthly };
    }
  );

  // Sum monthly across all tracks for the "All" baseline
  const monthKeys = dailyByTrack[0].monthly.map((m) => m.date);
  const monthlyAll: ActivitySeriesPoint[] = monthKeys.map((month, idx) => {
    const points = dailyByTrack.map((t) => t.monthly[idx]);
    const sum = (fn: (p: ActivitySeriesPoint) => number) =>
      Math.round(points.reduce((a, p) => a + fn(p), 0) * 10) / 10;
    const avg = (fn: (p: ActivitySeriesPoint) => number) =>
      Math.round((points.reduce((a, p) => a + fn(p), 0) / points.length) * 10) / 10;
    return {
      date: month,
      applications: sum((p) => p.applications),
      responses: sum((p) => p.responses),
      interviews: sum((p) => p.interviews),
      outreach: sum((p) => p.outreach),
      avgMatch: avg((p) => p.avgMatch),
      followUpAdherence: avg((p) => p.followUpAdherence),
    };
  });

  // Roll up tracks directly from OPPORTUNITIES so parent rows and child rows always reconcile
  const tracks: TrackSummaryRow[] = Object.entries(TRACK_META).map(([key, meta]) => {
    const children = OPPORTUNITIES.filter((o) => o.trackKey === key);
    const activeRoles = children.length;
    const avgMatch =
      activeRoles === 0
        ? 0
        : Math.round(
            (children.reduce((s, o) => s + o.matchScore, 0) / activeRoles) * 10
          ) / 10;
    const warmPaths = children.reduce((s, o) => s + o.warmPaths, 0);
    const avgTargetComp =
      activeRoles === 0
        ? 0
        : Math.round(children.reduce((s, o) => s + o.targetComp, 0) / activeRoles);
    const appliedOrBeyond = children.filter((o) => o.stage !== "Saved");
    const respondedCount = appliedOrBeyond.filter((o) => o.responded).length;
    const responseRate =
      appliedOrBeyond.length === 0 ? 0 : respondedCount / appliedOrBeyond.length;
    const followUpsDue = children.reduce((s, o) => s + o.followUpsDue, 0);
    const activeToday = children.some((o) => o.activeToday);
    const lastActivityAt = children
      .map((o) => o.lastActivityAt)
      .sort()
      .reverse()[0] ?? "2026-12-01T09:00";

    return {
      key,
      name: meta.name,
      activeRoles,
      activeChange7d: meta.activeChange7d,
      activeChange30d: meta.activeChange30d,
      avgMatch,
      matchChange7d: meta.matchChange7d,
      matchChange30d: meta.matchChange30d,
      warmPaths,
      avgTargetComp,
      responseRate,
      responseChange7d: meta.responseChange7d,
      responseChange30d: meta.responseChange30d,
      followUpsDue,
      activeToday,
      lastActivityAt,
    };
  });

  // Headline KPI figures reconciled directly from OPPORTUNITIES
  const applications7d = OPPORTUNITIES.reduce((s, o) => s + o.applied7d, 0);
  const activeSubmitted = OPPORTUNITIES.filter((o) => o.stage !== "Saved");
  const respondedTotal = activeSubmitted.filter((o) => o.responded).length;
  const responseRate =
    activeSubmitted.length === 0 ? 0 : respondedTotal / activeSubmitted.length;
  const interviewOrOffer = activeSubmitted.filter(
    (o) => o.stage === "Interviewing" || o.stage === "Offer"
  ).length;
  const interviewConversion =
    activeSubmitted.length === 0 ? 0 : interviewOrOffer / activeSubmitted.length;

  const avgAdherence =
    OPPORTUNITIES.reduce((s, o) => s + o.followUpAdherence, 0) /
    OPPORTUNITIES.length;
  const weeklyAppsDone = applications7d;
  const weeklyAppsTarget = 10;
  const warmOutreachDone = 6;
  const warmOutreachTarget = 6;
  const overallGoalPct =
    ((weeklyAppsDone / weeklyAppsTarget +
      warmOutreachDone / warmOutreachTarget +
      avgAdherence) /
      3) *
    100;

  const repliedCompanies = OPPORTUNITIES.filter((o) => o.activeToday && o.responded).map(
    (o) => o.company
  );
  const warmPathsTotal = OPPORTUNITIES.reduce((s, o) => s + o.warmPaths, 0);
  const topMatched = [...OPPORTUNITIES]
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 4);
  const avgMatchTop = Math.round(
    topMatched.reduce((s, o) => s + o.matchScore, 0) / topMatched.length
  );

  return {
    applications7d,
    applicationsChange7d: 0.2,
    applicationsChange30d: 0.3333,
    responseRate,
    responseChange7d: 0.054,
    responseChange30d: 0.092,
    interviewConversion,
    interviewChange7d: 0.038,
    interviewChange30d: 0.064,
    goals: {
      overallPct: Math.round(overallGoalPct * 10) / 10,
      weeklyApps: { done: weeklyAppsDone, target: weeklyAppsTarget },
      warmOutreach: { done: warmOutreachDone, target: warmOutreachTarget },
      followUpAdherencePct: Math.round(avgAdherence * 100),
    },
    tracks,
    opportunities: OPPORTUNITIES,
    tasks: INITIAL_TASKS,
    discoveredJobs: INITIAL_DISCOVERED_JOBS,
    dailyByTrack,
    monthlyAll,
    briefSummary: {
      activeCount: OPPORTUNITIES.length,
      interviewCount: OPPORTUNITIES.filter((o) => o.stage === "Interviewing").length,
      followUpsDue: OPPORTUNITIES.reduce((s, o) => s + o.followUpsDue, 0),
      repliedCompanies,
      warmPathsTotal,
      avgMatchTop,
      discoveredCount: INITIAL_DISCOVERED_JOBS.length,
      weeklyAppsDone,
      weeklyAppsTarget,
    },
  };
}
