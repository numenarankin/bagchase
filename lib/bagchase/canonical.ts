/**
 * Canonical cross-page entity registry and deep-link URL builders for BagChase.
 * Keeps candidate identity, resume variant names, opportunities, contacts, and
 * cross-route query-param contracts consistent across all 10 routes.
 */

export const CANDIDATE_PROFILE = {
  name: "Alex Rivera",
  initials: "AR",
  email: "alex.rivera@gmail.com",
  headline: "Staff Product & Systems Engineer",
  location: "San Francisco, CA",
  preferredWorkMode: "Remote / Hybrid",
  compFloor: 215_000,
  defaultResumeVariant: "Staff Systems Engineer",
} as const;

export const CANONICAL_RESUME_VARIANTS = [
  {
    id: "var-staff-systems",
    name: "Staff Systems Engineer",
    shortName: "Staff Systems",
    version: "v3.2",
    isDefault: true,
  },
  {
    id: "var-ai-product",
    name: "AI Product Engineer",
    shortName: "AI Product",
    version: "v2.4",
    isDefault: false,
  },
  {
    id: "var-founding-fullstack",
    name: "Founding Full-Stack Engineer",
    shortName: "Founding Full-Stack",
    version: "v1.9",
    isDefault: false,
  },
] as const;

export interface CanonicalOpportunityRef {
  id: string;
  code: string;
  company: string;
  role: string;
  stage: "Saved" | "Applied" | "Outreach" | "Interviewing" | "Offer";
  compRange: string;
  matchScore: number;
  primaryContact: string;
  primaryEmail: string;
  threadId?: string;
  jobId?: string;
  coverLetterJobId?: string;
  resumeRoleId?: string;
}

export const CANONICAL_OPPORTUNITIES: CanonicalOpportunityRef[] = [
  {
    id: "opp-stripe",
    code: "BC-101",
    company: "Stripe",
    role: "Staff Engineer, Billing UI",
    stage: "Offer",
    compRange: "$240k–$275k",
    matchScore: 94,
    primaryContact: "Lauren Cho",
    primaryEmail: "lcho@stripe.com",
    threadId: "thr-stripe",
    coverLetterJobId: "stripe-staff-product",
    resumeRoleId: "role-stripe-staff",
  },
  {
    id: "opp-anthropic",
    code: "BC-102",
    company: "Anthropic",
    role: "Staff Product Engineer",
    stage: "Interviewing",
    compRange: "$250k–$285k",
    matchScore: 96,
    primaryContact: "Derek Sato",
    primaryEmail: "dsato@anthropic.com",
    threadId: "thr-anthropic",
    coverLetterJobId: "anthropic-product-eng",
    resumeRoleId: "role-anthropic-product",
  },
  {
    id: "opp-linear",
    code: "BC-103",
    company: "Linear",
    role: "Senior Product Engineer",
    stage: "Interviewing",
    compRange: "$220k–$250k",
    matchScore: 95,
    primaryContact: "Karri Saarinen",
    primaryEmail: "karri@linear.app",
    threadId: "thr-linear",
    coverLetterJobId: "linear-senior-fe",
    resumeRoleId: "role-linear-sync",
  },
  {
    id: "opp-modal",
    code: "BC-104",
    company: "Modal",
    role: "Senior Full-Stack Engineer",
    stage: "Interviewing",
    compRange: "$220k–$250k",
    matchScore: 93,
    primaryContact: "Devon Park",
    primaryEmail: "devon@modal.com",
    threadId: "thr-modal",
  },
  {
    id: "opp-ramp",
    code: "BC-105",
    company: "Ramp",
    role: "Senior Product Engineer",
    stage: "Interviewing",
    compRange: "$215k–$240k",
    matchScore: 90,
    primaryContact: "Claire Bennett",
    primaryEmail: "claire.bennett@ramp.com",
    threadId: "thr-snoozed-ramp",
    resumeRoleId: "role-ramp-product",
  },
  {
    id: "opp-cursor",
    code: "BC-106",
    company: "Cursor",
    role: "Product Engineer, Agent UX",
    stage: "Outreach",
    compRange: "$235k–$270k",
    matchScore: 92,
    primaryContact: "Samir Patel",
    primaryEmail: "samir@cursor.com",
    threadId: "thr-cursor",
  },
  {
    id: "opp-vercel",
    code: "BC-109",
    company: "Vercel",
    role: "Staff DX Engineer",
    stage: "Outreach",
    compRange: "$220k–$250k",
    matchScore: 91,
    primaryContact: "Priya Nair",
    primaryEmail: "priya@vercel.com",
    threadId: "thr-draft-vercel",
    coverLetterJobId: "vercel-staff-dx",
  },
  {
    id: "opp-figma",
    code: "BC-111",
    company: "Figma",
    role: "Staff Design Systems Eng",
    stage: "Applied",
    compRange: "$230k–$260k",
    matchScore: 87,
    primaryContact: "Hannah Brooks",
    primaryEmail: "hbrooks@figma.com",
    coverLetterJobId: "figma-staff-design-sys",
  },
];

/** Canonical cross-page deep-link builders. */
export const bagchaseHref = {
  pipeline: (cardId?: string) =>
    cardId ? `/pipeline?card=${encodeURIComponent(cardId)}` : "/pipeline",
  jobs: (jobId?: string) =>
    jobId ? `/jobs?job=${encodeURIComponent(jobId)}` : "/jobs",
  resumes: (opts?: { tab?: "variants" | "tailor" | "context"; role?: string; variant?: string }) => {
    const sp = new URLSearchParams();
    if (opts?.tab) sp.set("tab", opts.tab);
    if (opts?.role) sp.set("role", opts.role);
    if (opts?.variant) sp.set("variant", opts.variant);
    const qs = sp.toString();
    return qs ? `/resumes?${qs}` : "/resumes";
  },
  coverLetters: (opts?: { job?: string; draft?: string }) => {
    const sp = new URLSearchParams();
    if (opts?.job) sp.set("job", opts.job);
    if (opts?.draft) sp.set("draft", opts.draft);
    const qs = sp.toString();
    return qs ? `/cover-letters?${qs}` : "/cover-letters";
  },
  network: (opts?: { company?: string; contact?: string }) => {
    const sp = new URLSearchParams();
    if (opts?.company) sp.set("company", opts.company);
    if (opts?.contact) sp.set("contact", opts.contact);
    const qs = sp.toString();
    return qs ? `/network?${qs}` : "/network";
  },
  inbox: (opts?: {
    thread?: string;
    opportunity?: string;
    composeTo?: string;
    role?: string;
  }) => {
    const sp = new URLSearchParams();
    if (opts?.thread) sp.set("thread", opts.thread);
    if (opts?.opportunity) sp.set("opportunity", opts.opportunity);
    if (opts?.composeTo) sp.set("composeTo", opts.composeTo);
    if (opts?.role) sp.set("role", opts.role);
    const qs = sp.toString();
    return qs ? `/inbox?${qs}` : "/inbox";
  },
  settings: (tab?: "profile" | "gmail" | "linkedin" | "autopilot" | "autonomy") =>
    tab ? `/settings?tab=${encodeURIComponent(tab)}` : "/settings",
  config: (section?: "roles" | "context" | "voice" | "autopilot") =>
    section ? `/config?section=${encodeURIComponent(section)}` : "/config",
  goals: () => "/goals",
};
