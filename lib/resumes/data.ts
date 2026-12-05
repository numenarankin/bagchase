import {
  CANDIDATE_PROFILE,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import type {
  CandidateContextItem,
  ContextCategory,
  ResumeArchetype,
  ResumeVariant,
  TargetRole,
} from "./types";

const CANDIDATE_CONTACT_LINE = `${CANDIDATE_PROFILE.location} · ${CANDIDATE_PROFILE.email} · github.com/arivera-eng`;

export const ARCHETYPE_OPTIONS: ResumeArchetype[] = [
  "Systems & Platform",
  "Full-Stack & 0→1",
  "AI & Applied ML",
  "Frontend & DX",
];

export const CONTEXT_CATEGORY_META: Record<
  ContextCategory,
  { label: string; shortLabel: string; description: string }
> = {
  highlights: {
    label: "Experience Highlights",
    shortLabel: "Highlights",
    description: "Quantified wins and deep stories that may not fit every 1-page variant.",
  },
  skills: {
    label: "Core Skills",
    shortLabel: "Skills",
    description: "Verified technical depth, architecture domains, and production stacks.",
  },
  preferences: {
    label: "Target Role & Comp",
    shortLabel: "Role & Comp",
    description: "Leveling, compensation bands, remote policy, and team size preferences.",
  },
  dealbreakers: {
    label: "Dealbreakers",
    shortLabel: "Dealbreakers",
    description: "Hard constraints used to flag mismatches and filter unsuitable roles.",
  },
  goals: {
    label: "Career Goals",
    shortLabel: "Goals",
    description: "18–24 month trajectory, ownership scope, and technical leadership aims.",
  },
  notes: {
    label: "Personal Notes",
    shortLabel: "Notes",
    description: "Positioning angles, narrative hooks, and recruiter context.",
  },
};

export const INITIAL_RESUME_VARIANTS: ResumeVariant[] = [
  {
    id: CANONICAL_RESUME_VARIANTS[0].id,
    name: CANONICAL_RESUME_VARIANTS[0].name,
    version: CANONICAL_RESUME_VARIANTS[0].version,
    archetype: "Systems & Platform",
    updatedAt: "Nov 28, 2026",
    candidateName: CANDIDATE_PROFILE.name,
    headline: "Staff Software Engineer · Distributed Systems, Payments & Core Infrastructure",
    contactLine: CANDIDATE_CONTACT_LINE,
    summary:
      "Staff software engineer with 9+ years designing high-throughput distributed systems, multi-region storage layers, and developer-facing APIs. Track record of leading cross-org architecture migrations, cutting p99 latencies by 60%+, and shipping zero-downtime financial and telemetry platforms.",
    skills: [
      "TypeScript",
      "Go",
      "Rust",
      "PostgreSQL",
      "Kafka",
      "Distributed Systems",
      "API Design",
      "gRPC",
      "Kubernetes",
      "Observability",
    ],
    highlights: [
      "99.995% ledger availability across 14M daily events",
      "Cut p99 API latency 64% (410ms → 148ms)",
      "Led 6-engineer platform migration with zero downtime",
    ],
    experience: [
      {
        id: "exp-relaydb",
        company: "RelayDB",
        role: "Staff Software Engineer, Core Platform",
        period: "2023 – Present",
        location: "San Francisco, CA",
        bullets: [
          "Architected an idempotent event ingestion and billing pipeline processing 14M+ daily webhook and metering events at 99.995% uptime.",
          "Redesigned the public REST/gRPC API gateway and SDK codegen workflow, reducing partner integration time from 3 weeks to 4 days.",
          "Led a 6-engineer shard rebalancing initiative across PostgreSQL and ClickHouse, cutting p99 query latency from 410ms to 148ms while lowering infra spend by $380k/yr.",
        ],
      },
      {
        id: "exp-lattice",
        company: "Lattice Cloud",
        role: "Senior Software Engineer, Runtime & Payments",
        period: "2020 – 2023",
        location: "San Francisco, CA",
        bullets: [
          "Built double-entry usage metering and reconciliation services handling $42M ARR in automated enterprise invoicing with zero billing incidents.",
          "Engineered deterministic retry queues and circuit-breaking middleware across 18 microservices, reducing on-call pages by 52%.",
          "Authored internal RFC standards and observability dashboards adopted across 45 engineers.",
        ],
      },
      {
        id: "exp-canopy",
        company: "Canopy Labs",
        role: "Software Engineer",
        period: "2017 – 2020",
        location: "Seattle, WA",
        bullets: [
          "Developed real-time synchronization primitives and background job schedulers in Go and TypeScript for 120k+ weekly active workspaces.",
        ],
      },
    ],
    education: [
      {
        school: "University of Washington",
        degree: "B.S. Computer Science",
        year: "2017",
      },
    ],
    isDefault: true,
  },
  {
    id: CANONICAL_RESUME_VARIANTS[2].id,
    name: CANONICAL_RESUME_VARIANTS[2].name,
    version: CANONICAL_RESUME_VARIANTS[2].version,
    archetype: "Full-Stack & 0→1",
    updatedAt: "Nov 24, 2026",
    candidateName: CANDIDATE_PROFILE.name,
    headline: "Founding / Staff Full-Stack Engineer · Product Velocity & End-to-End Architecture",
    contactLine: CANDIDATE_CONTACT_LINE,
    summary:
      "Product-minded staff full-stack engineer who owns ambiguous 0→1 surfaces from schema design and backend reliability to high-craft React interfaces. Comfortable talking directly with customers, shipping daily, and scaling early prototypes into dependable revenue-critical systems.",
    skills: [
      "TypeScript",
      "React 19",
      "Next.js",
      "Node.js",
      "PostgreSQL",
      "GraphQL",
      "Design Systems",
      "Stripe API",
      "Product Analytics",
      "Go",
    ],
    highlights: [
      "Shipped self-serve onboarding lifting activation +31%",
      "Owned full billing & customer portal end-to-end",
      "Built modular React component system across 4 apps",
    ],
    experience: [
      {
        id: "exp-relaydb",
        company: "RelayDB",
        role: "Staff Full-Stack Engineer, Developer Console",
        period: "2023 – Present",
        location: "San Francisco, CA",
        bullets: [
          "Owned the end-to-end developer console, live query workbench, and self-serve Stripe billing flows driving $18M in self-serve pipeline.",
          "Redesigned workspace onboarding and interactive API playground in Next.js and TypeScript, lifting day-7 team activation by 31%.",
          "Partnered directly with design and 20+ enterprise design partners to ship role-based access control and audit logs in 5 weeks.",
        ],
      },
      {
        id: "exp-lattice",
        company: "Lattice Cloud",
        role: "Senior Product Engineer",
        period: "2020 – 2023",
        location: "San Francisco, CA",
        bullets: [
          "Built real-time collaborative dashboards and optimistic mutations over WebSockets serving 65k+ daily users with sub-50ms interactions.",
          "Launched automated usage-based checkout and proration workflows supporting 1,400+ B2B accounts.",
        ],
      },
    ],
    education: [
      {
        school: "University of Washington",
        degree: "B.S. Computer Science",
        year: "2017",
      },
    ],
  },
  {
    id: CANONICAL_RESUME_VARIANTS[1].id,
    name: CANONICAL_RESUME_VARIANTS[1].name,
    version: CANONICAL_RESUME_VARIANTS[1].version,
    archetype: "AI & Applied ML",
    updatedAt: "Nov 30, 2026",
    candidateName: CANDIDATE_PROFILE.name,
    headline: "Staff AI Product Engineer · Agentic Workflows, Evals & Streaming Interfaces",
    contactLine: CANDIDATE_CONTACT_LINE,
    summary:
      "Product engineer specializing in production LLM applications, tool-calling agent architectures, evaluation harnesses, and low-latency streaming UIs. Bridges frontier model capabilities with crisp, human-in-the-loop workflows that earn user trust.",
    skills: [
      "TypeScript",
      "Python",
      "LLM Evals",
      "Tool-Use Agents",
      "Streaming UI",
      "RAG & Retrieval",
      "React",
      "Next.js",
      "Prompt Engineering",
      "PostgreSQL / pgvector",
    ],
    highlights: [
      "Built production SQL copilot with 84% accept rate",
      "Authored 600-case golden eval harness cutting regressions 72%",
      "Designed streaming tool-call UI with human approval gates",
    ],
    experience: [
      {
        id: "exp-relaydb",
        company: "RelayDB",
        role: "Staff Product Engineer, AI & Query Intelligence",
        period: "2023 – Present",
        location: "San Francisco, CA",
        bullets: [
          "Designed and shipped Relay Copilot, a tool-calling assistant for schema exploration and query optimization achieving an 84% suggestion acceptance rate.",
          "Built an automated offline + online evaluation suite (600+ golden traces) measuring faithfulness, latency, and tool accuracy before every prompt or model rollout.",
          "Engineered a streaming multi-step UI with inline diff previews, citation grounding, and human-in-the-loop confirmation controls.",
        ],
      },
      {
        id: "exp-lattice",
        company: "Lattice Cloud",
        role: "Senior Software Engineer, Intelligence & Search",
        period: "2020 – 2023",
        location: "San Francisco, CA",
        bullets: [
          "Shipped hybrid semantic + lexical search over 12M operational documents using pgvector and reranking, improving top-3 recall from 61% to 88%.",
          "Built incident triage summaries and structured JSON extraction pipelines reducing mean time to diagnosis by 29%.",
        ],
      },
    ],
    education: [
      {
        school: "University of Washington",
        degree: "B.S. Computer Science",
        year: "2017",
      },
    ],
  },
  {
    id: "var-frontend-dx",
    name: "Staff Frontend & DX Engineer",
    version: "v2.1",
    archetype: "Frontend & DX",
    updatedAt: "Nov 26, 2026",
    candidateName: CANDIDATE_PROFILE.name,
    headline: "Staff Frontend & Developer Experience Engineer · Local-First UI, CLI & Tooling",
    contactLine: CANDIDATE_CONTACT_LINE,
    summary:
      "Frontend and DX specialist obsessed with sub-50ms interaction feel, keyboard-first workflows, accessible design systems, and zero-friction developer tooling. Deep expertise in React architecture, state sync engines, TypeScript SDKs, and build-time performance.",
    skills: [
      "TypeScript",
      "React 19",
      "Next.js",
      "CSS Architecture",
      "Local-First Sync",
      "Design Systems",
      "CLI Tooling",
      "Web Performance",
      "Accessibility",
      "SDK Authoring",
    ],
    highlights: [
      "Sub-16ms keyboard-first table & command palette",
      "Cut Next.js bundle & INP latency by 48%",
      "Authored TypeScript CLI & SDK with 24k weekly npm downloads",
    ],
    experience: [
      {
        id: "exp-relaydb",
        company: "RelayDB",
        role: "Staff Engineer, Frontend Architecture & DX",
        period: "2023 – Present",
        location: "San Francisco, CA",
        bullets: [
          "Architected a local-first sync store and keyboard-driven workbench maintaining 60fps across 25,000+ rows with optimistic rollback.",
          "Authored the open-source Relay TypeScript SDK and CLI (`@relay/cli`, 24k weekly downloads) with zero-config previews and typed migrations.",
          "Reduced Core Web Vitals INP from 220ms to 42ms and cut client bundle size by 48% through code splitting and virtualization.",
        ],
      },
      {
        id: "exp-lattice",
        company: "Lattice Cloud",
        role: "Senior Frontend Engineer, Design Systems",
        period: "2020 – 2023",
        location: "San Francisco, CA",
        bullets: [
          "Created Lattice UI, an accessible Radix/Base-inspired component library adopted by 14 product squads with automated visual regression testing.",
          "Built interactive documentation, live sandbox embeds, and migration codemods cutting breaking-upgrade time by 70%.",
        ],
      },
    ],
    education: [
      {
        school: "University of Washington",
        degree: "B.S. Computer Science",
        year: "2017",
      },
    ],
  },
];

export const INITIAL_CONTEXT_ITEMS: CandidateContextItem[] = [
  {
    id: "ctx-ledger",
    category: "highlights",
    title: "Double-entry billing & idempotency deep-dive",
    detail:
      "Personally designed the idempotency key store and reconciliation worker at Lattice Cloud that caught $1.2M in silent vendor double-charges before launch. Strong proof point for fintech & Stripe-style reliability interviews.",
    tags: ["Payments", "Idempotency", "Reliability"],
    active: true,
    matchKeywords: ["stripe", "payments", "billing", "api", "ledger", "distributed", "product"],
    impactWeight: 4,
    updatedAt: "Nov 29, 2026",
  },
  {
    id: "ctx-sync-engine",
    category: "highlights",
    title: "Custom delta-sync engine & keyboard command system",
    detail:
      "Built an IndexedDB-backed sync engine with optimistic mutations, conflict resolution, and vim-style keyboard shortcuts at RelayDB—directly mirrors Linear's sync architecture and craft bar.",
    tags: ["Local-First", "Sync Engine", "60fps"],
    active: true,
    matchKeywords: ["linear", "frontend", "sync", "local-first", "keyboard", "react", "performance"],
    impactWeight: 4,
    updatedAt: "Nov 27, 2026",
  },
  {
    id: "ctx-evals",
    category: "highlights",
    title: "Production LLM evaluation & safety guardrails",
    detail:
      "Built deterministic tool-use evaluation harnesses with latency/cost budgets and human-in-the-loop approval UX for Relay Copilot. Reduced hallucinated schema queries from 14% to 2.1%.",
    tags: ["Evals", "Agents", "Safety"],
    active: true,
    matchKeywords: ["anthropic", "ai", "llm", "evals", "agent", "streaming", "prompt", "python"],
    impactWeight: 4,
    updatedAt: "Nov 30, 2026",
  },
  {
    id: "ctx-oss-cli",
    category: "skills",
    title: "Open-source TypeScript DX, CLI & Next.js internals",
    detail:
      "Maintainer of @relay/cli (24k weekly npm downloads) and contributor to Vite/Turborepo ecosystem plugins. Deep familiarity with RSC streaming, edge runtimes, and developer onboarding funnels.",
    tags: ["DX", "CLI", "Next.js", "OSS"],
    active: true,
    matchKeywords: ["vercel", "dx", "cli", "sdk", "next.js", "typescript", "developer"],
    impactWeight: 4,
    updatedAt: "Nov 25, 2026",
  },
  {
    id: "ctx-polyglot",
    category: "skills",
    title: "Full-stack polyglot: TypeScript, Go, Python & Rust",
    detail:
      "Production depth in TypeScript/React (8 yrs), Go (5 yrs), Python (4 yrs for ML/eval tooling), and Rust (1.5 yrs for CLI/parser hot paths).",
    tags: ["TypeScript", "Go", "Python", "Rust"],
    active: true,
    matchKeywords: ["typescript", "go", "python", "rust", "react", "api", "systems"],
    impactWeight: 3,
    updatedAt: "Nov 22, 2026",
  },
  {
    id: "ctx-comp-pref",
    category: "preferences",
    title: "Compensation floor & work-mode preference",
    detail:
      "Targeting Staff / Senior+ IC roles at $240k+ base ($280k–$380k+ TC). Strongly prefer Remote (US) or SF Hybrid (≤3 days/week) with meaningful product ownership.",
    tags: ["$280k+ TC", "Remote / SF Hybrid", "Staff IC"],
    active: true,
    matchKeywords: ["remote", "hybrid", "san francisco", "staff", "senior"],
    impactWeight: 3,
    updatedAt: "Nov 20, 2026",
  },
  {
    id: "ctx-dealbreaker-onsite",
    category: "dealbreakers",
    title: "No 5-day mandatory onsite or pure maintenance teams",
    detail:
      "Declining roles requiring 5 days/week in office, heavy legacy maintenance without roadmap authority, or pre-PMF crypto/ad-tech verticals.",
    tags: ["No 5-day Onsite", "Roadmap Ownership"],
    active: true,
    matchKeywords: ["remote", "hybrid"],
    impactWeight: 2,
    updatedAt: "Nov 18, 2026",
  },
  {
    id: "ctx-goal-craft",
    category: "goals",
    title: "High-craft developer or AI-native product company",
    detail:
      "2-year goal: serve as technical lead / Staff Product Engineer on a flagship user-facing developer tool or AI product where engineering craft directly drives adoption.",
    tags: ["Staff IC", "DevTools", "AI Product"],
    active: true,
    matchKeywords: ["stripe", "linear", "vercel", "anthropic", "product", "dx", "ai"],
    impactWeight: 3,
    updatedAt: "Nov 26, 2026",
  },
  {
    id: "ctx-note-warm",
    category: "notes",
    title: "Warm intro notes & availability window",
    detail:
      "Available to start mid-January 2027. Former RelayDB VP Eng (Maya Lin) knows engineering leads at Stripe and Anthropic; open to doing a live architecture walkthrough instead of generic take-homes.",
    tags: ["Warm Intros", "Jan 2027 Start"],
    active: false,
    matchKeywords: ["stripe", "anthropic"],
    impactWeight: 1,
    updatedAt: "Nov 29, 2026",
  },
];

export const TARGET_ROLES: TargetRole[] = [
  {
    id: "role-stripe",
    company: "Stripe",
    title: "Staff Product Engineer, Billing & Developer APIs",
    location: "San Francisco, CA",
    remoteMode: "Hybrid",
    compRange: "$275k – $345k",
    compMidK: 310,
    stage: "Interviewing",
    recommendedArchetype: "Systems & Platform",
    preferredVariantId: "var-staff-systems",
    requiredSkills: [
      "TypeScript",
      "API Design",
      "Distributed Systems",
      "PostgreSQL",
      "Idempotency",
      "Billing",
    ],
    preferredSignals: [
      "payments",
      "billing",
      "api",
      "sdk",
      "idempotency",
      "stripe",
      "distributed",
      "hybrid",
      "san francisco",
    ],
    roleSummary:
      "Own end-to-end APIs, SDK ergonomics, and usage-based billing workflows that power millions of internet businesses. High bar for backward-compatible API design, operational rigor, and customer empathy.",
    tweaks: [
      {
        id: "tw-stripe-1",
        roleId: "role-stripe",
        sectionLabel: "Summary",
        title: "Lead with API ergonomics & revenue-critical billing ownership",
        rationale:
          "Stripe's Billing & Developer APIs rubric weights customer-facing API design and financial reliability equally with distributed systems scale.",
        groundedIn: "Job Requirement · API & Billing Ownership",
        scoreLift: 4,
        before:
          "Staff software engineer with 9+ years designing high-throughput distributed systems, multi-region storage layers, and developer-facing APIs. Track record of leading cross-org architecture migrations, cutting p99 latencies by 60%+, and shipping zero-downtime financial and telemetry platforms.",
        after:
          "Staff product & systems engineer with 9+ years owning revenue-critical billing platforms, backward-compatible developer APIs, and multi-region infrastructure. Track record of shipping idempotent financial ledgers ($42M+ ARR), cutting p99 latencies by 64%, and compressing partner API integration timelines by 4x.",
        target: { kind: "summary" },
      },
      {
        id: "tw-stripe-2",
        roleId: "role-stripe",
        sectionLabel: "Experience · Lattice Cloud",
        title: "Surface $1.2M idempotency & reconciliation proof point",
        rationale:
          "Pulls a high-signal proof point from your active Candidate Context (Double-entry billing & idempotency deep-dive) directly onto the page.",
        groundedIn: "Candidate Context · Double-entry billing & idempotency",
        scoreLift: 5,
        before:
          "Built double-entry usage metering and reconciliation services handling $42M ARR in automated enterprise invoicing with zero billing incidents.",
        after:
          "Architected double-entry usage metering, idempotency key storage, and automated reconciliation handling $42M ARR in enterprise invoicing—catching $1.2M in silent vendor double-charges pre-launch with zero production billing incidents.",
        target: {
          kind: "experience",
          experienceId: "exp-lattice",
          bulletIndex: 0,
          label: "Lattice Cloud · Bullet 1",
        },
      },
      {
        id: "tw-stripe-3",
        roleId: "role-stripe",
        sectionLabel: "Experience · RelayDB",
        title: "Highlight versioned API stability & developer adoption metrics",
        rationale:
          "Connects the gateway redesign directly to Stripe's emphasis on typed SDK ergonomics and zero-breaking-change API versioning.",
        groundedIn: "Job Requirement · Typed SDKs & Backward Compatibility",
        scoreLift: 3,
        before:
          "Redesigned the public REST/gRPC API gateway and SDK codegen workflow, reducing partner integration time from 3 weeks to 4 days.",
        after:
          "Led the versioned REST/gRPC API gateway and typed SDK codegen redesign across TypeScript and Go, maintaining 100% backward compatibility while cutting partner integration time from 3 weeks to 4 days.",
        target: {
          kind: "experience",
          experienceId: "exp-relaydb",
          bulletIndex: 1,
          label: "RelayDB · Bullet 2",
        },
      },
      {
        id: "tw-stripe-4",
        roleId: "role-stripe",
        sectionLabel: "Skills",
        title: "Add explicit Idempotency, Billing Ledgers & SDK Ergonomics keywords",
        rationale:
          "Aligns top-of-page technical taxonomy with Stripe recruiter screening criteria without inflating claims.",
        groundedIn: "Job Requirement · Technical Screening",
        scoreLift: 2,
        before:
          "TypeScript, Go, Rust, PostgreSQL, Kafka, Distributed Systems, API Design, gRPC, Kubernetes, Observability",
        after:
          "TypeScript, Go, Rust, PostgreSQL, Kafka, Distributed Systems, API Design, Idempotency & Billing Ledgers, Typed SDKs, Observability",
        target: {
          kind: "skills",
          addSkills: ["Idempotency & Billing Ledgers", "Typed SDKs"],
        },
      },
    ],
  },
  {
    id: "role-linear",
    company: "Linear",
    title: "Senior Frontend Engineer, Sync & Workspace Craft",
    location: "Remote (US / EU)",
    remoteMode: "Remote",
    compRange: "$225k – $275k",
    compMidK: 250,
    stage: "Outreach",
    recommendedArchetype: "Frontend & DX",
    preferredVariantId: "var-frontend-dx",
    requiredSkills: [
      "TypeScript",
      "React 19",
      "Local-First Sync",
      "Web Performance",
      "Design Systems",
      "CSS Architecture",
    ],
    preferredSignals: [
      "linear",
      "local-first",
      "sync",
      "keyboard",
      "react",
      "performance",
      "60fps",
      "remote",
    ],
    roleSummary:
      "Craft instantaneous, keyboard-first product experiences built atop a local-first sync engine. Deep appreciation for visual precision, animation timing, and 60fps interaction budgets.",
    tweaks: [
      {
        id: "tw-linear-1",
        roleId: "role-linear",
        sectionLabel: "Summary",
        title: "Center local-first sync architecture & interaction craft",
        rationale:
          "Linear hires engineers who bridge deep client-side systems (IndexedDB, delta sync) with uncompromising visual and interaction polish.",
        groundedIn: "Job Requirement · Sync & Craft Bar",
        scoreLift: 4,
        before:
          "Frontend and DX specialist obsessed with sub-50ms interaction feel, keyboard-first workflows, accessible design systems, and zero-friction developer tooling. Deep expertise in React architecture, state sync engines, TypeScript SDKs, and build-time performance.",
        after:
          "Staff frontend engineer specializing in local-first sync engines, sub-16ms keyboard-first interfaces, and precision design systems. Proven track record shipping IndexedDB-backed optimistic state stores and 60fps data-dense workspaces in TypeScript and React.",
        target: { kind: "summary" },
      },
      {
        id: "tw-linear-2",
        roleId: "role-linear",
        sectionLabel: "Experience · RelayDB",
        title: "Detail IndexedDB delta-sync & vim-style keyboard architecture",
        rationale:
          "Integrates your active Candidate Context note on IndexedDB conflict resolution and keyboard navigation directly into the lead bullet.",
        groundedIn: "Candidate Context · Custom delta-sync engine",
        scoreLift: 5,
        before:
          "Architected a local-first sync store and keyboard-driven workbench maintaining 60fps across 25,000+ rows with optimistic rollback.",
        after:
          "Architected an IndexedDB-backed delta-sync engine with deterministic conflict resolution, optimistic rollback, and vim-style keyboard command navigation—maintaining 60fps across 25,000+ live workspace rows.",
        target: {
          kind: "experience",
          experienceId: "exp-relaydb",
          bulletIndex: 0,
          label: "RelayDB · Bullet 1",
        },
      },
      {
        id: "tw-linear-3",
        roleId: "role-linear",
        sectionLabel: "Skills",
        title: "Elevate IndexedDB, Optimistic UI & Keyboard Navigation signals",
        rationale:
          "Highlights the exact browser storage and interaction primitives central to Linear's client stack.",
        groundedIn: "Job Requirement · Client Architecture",
        scoreLift: 3,
        before:
          "TypeScript, React 19, Next.js, CSS Architecture, Local-First Sync, Design Systems, CLI Tooling, Web Performance, Accessibility, SDK Authoring",
        after:
          "TypeScript, React 19, Local-First Sync, IndexedDB & Delta Sync, Optimistic UI, CSS Architecture, Design Systems, Web Performance, Accessibility, Keyboard UX",
        target: {
          kind: "skills",
          addSkills: ["IndexedDB & Delta Sync", "Optimistic UI", "Keyboard UX"],
        },
      },
    ],
  },
  {
    id: "role-vercel",
    company: "Vercel",
    title: "Staff DX Engineer, Frameworks & CLI",
    location: "Remote (US)",
    remoteMode: "Remote",
    compRange: "$255k – $315k",
    compMidK: 285,
    stage: "Applied",
    recommendedArchetype: "Frontend & DX",
    preferredVariantId: "var-frontend-dx",
    requiredSkills: [
      "TypeScript",
      "Next.js",
      "CLI Tooling",
      "SDK Authoring",
      "Web Performance",
      "React 19",
    ],
    preferredSignals: [
      "vercel",
      "dx",
      "cli",
      "sdk",
      "next.js",
      "oss",
      "developer",
      "remote",
    ],
    roleSummary:
      "Shape the end-to-end developer workflow across Next.js, CLI tooling, preview deployments, and open-source SDKs. Obsess over cold-start speed, clear error diagnostics, and zero-config ergonomics.",
    tweaks: [
      {
        id: "tw-vercel-1",
        roleId: "role-vercel",
        sectionLabel: "Summary",
        title: "Emphasize open-source CLI stewardship & Next.js/RSC performance",
        rationale:
          "Vercel's DX team evaluates public developer empathy, npm package adoption, and deep Next.js/build-pipeline fluency.",
        groundedIn: "Candidate Context · Open-source TypeScript DX & CLI",
        scoreLift: 4,
        before:
          "Frontend and DX specialist obsessed with sub-50ms interaction feel, keyboard-first workflows, accessible design systems, and zero-friction developer tooling. Deep expertise in React architecture, state sync engines, TypeScript SDKs, and build-time performance.",
        after:
          "Staff Developer Experience engineer focused on Next.js/RSC performance, zero-config CLI workflows, and widely adopted TypeScript SDKs (24k+ weekly npm downloads). Known for turning complex build and deployment ergonomics into effortless developer journeys.",
        target: { kind: "summary" },
      },
      {
        id: "tw-vercel-2",
        roleId: "role-vercel",
        sectionLabel: "Experience · RelayDB",
        title: "Connect CLI preview flows & Turborepo/Vite ecosystem contributions",
        rationale:
          "Highlights real open-source tooling credibility and actionable error diagnostics—two core pillars of Vercel DX.",
        groundedIn: "Candidate Context · Open-source TypeScript DX",
        scoreLift: 4,
        before:
          "Authored the open-source Relay TypeScript SDK and CLI (`@relay/cli`, 24k weekly downloads) with zero-config previews and typed migrations.",
        after:
          "Authored and maintained the open-source `@relay/cli` and TypeScript SDK (24k weekly npm downloads) with instant preview branches, actionable diagnostics, and Vite/Turborepo plugin integrations—cutting time-to-first-deploy by 62%.",
        target: {
          kind: "experience",
          experienceId: "exp-relaydb",
          bulletIndex: 1,
          label: "RelayDB · Bullet 2",
        },
      },
      {
        id: "tw-vercel-3",
        roleId: "role-vercel",
        sectionLabel: "Skills",
        title: "Add React Server Components, Edge Runtimes & Build Tooling",
        rationale:
          "Explicitly surfaces framework-level competencies from your Context Library.",
        groundedIn: "Job Requirement · Framework Internals",
        scoreLift: 3,
        before:
          "TypeScript, React 19, Next.js, CSS Architecture, Local-First Sync, Design Systems, CLI Tooling, Web Performance, Accessibility, SDK Authoring",
        after:
          "TypeScript, React 19, Next.js, React Server Components, Edge Runtimes, CLI Tooling, SDK Authoring, Build Pipelines, Web Performance, Design Systems",
        target: {
          kind: "skills",
          addSkills: ["React Server Components", "Edge Runtimes", "Build Pipelines"],
        },
      },
    ],
  },
  {
    id: "role-anthropic",
    company: "Anthropic",
    title: "Product Engineer, Claude Agent Experiences",
    location: "San Francisco, CA",
    remoteMode: "Hybrid",
    compRange: "$310k – $420k",
    compMidK: 365,
    stage: "Saved",
    recommendedArchetype: "AI & Applied ML",
    preferredVariantId: "var-ai-product",
    requiredSkills: [
      "TypeScript",
      "Python",
      "LLM Evals",
      "Tool-Use Agents",
      "Streaming UI",
      "React",
    ],
    preferredSignals: [
      "anthropic",
      "ai",
      "llm",
      "evals",
      "agent",
      "streaming",
      "safety",
      "python",
      "hybrid",
      "san francisco",
    ],
    roleSummary:
      "Design and engineer frontier agentic interfaces, reliable tool-use loops, and evaluation-driven product iterations that make Claude safe, transparent, and extraordinarily capable in real workflows.",
    tweaks: [
      {
        id: "tw-anth-1",
        roleId: "role-anthropic",
        sectionLabel: "Summary",
        title: "Frame around eval-driven agent reliability & human-in-the-loop UX",
        rationale:
          "Anthropic Product Engineering prioritizes engineers who pair high-craft streaming UX with disciplined evals and safe human control surfaces.",
        groundedIn: "Job Requirement · Safe Agentic Product Craft",
        scoreLift: 4,
        before:
          "Product engineer specializing in production LLM applications, tool-calling agent architectures, evaluation harnesses, and low-latency streaming UIs. Bridges frontier model capabilities with crisp, human-in-the-loop workflows that earn user trust.",
        after:
          "Staff AI product engineer building eval-driven tool-use agents, transparent streaming interfaces, and human-in-the-loop approval systems. Proven record taking LLM capabilities from prototype to 84% production acceptance while cutting hallucination rates by 6x.",
        target: { kind: "summary" },
      },
      {
        id: "tw-anth-2",
        roleId: "role-anthropic",
        sectionLabel: "Experience · RelayDB",
        title: "Quantify hallucination reduction (14% → 2.1%) from eval guardrails",
        rationale:
          "Pulls the exact hallucination-reduction metric stored in your Candidate Context into the evaluation bullet for unmistakable empirical rigor.",
        groundedIn: "Candidate Context · Production LLM evaluation & safety",
        scoreLift: 5,
        before:
          "Built an automated offline + online evaluation suite (600+ golden traces) measuring faithfulness, latency, and tool accuracy before every prompt or model rollout.",
        after:
          "Built a deterministic offline + online evaluation harness (600+ golden traces with cost/latency budgets) gating every model and prompt release—cutting hallucinated schema queries from 14% to 2.1%.",
        target: {
          kind: "experience",
          experienceId: "exp-relaydb",
          bulletIndex: 1,
          label: "RelayDB · Bullet 2",
        },
      },
      {
        id: "tw-anth-3",
        roleId: "role-anthropic",
        sectionLabel: "Skills",
        title: "Highlight Human-in-the-Loop UX & Guardrail Evals",
        rationale:
          "Reinforces alignment with Anthropic's steerability and safety-first product philosophy.",
        groundedIn: "Job Requirement · Agent Safety & UX",
        scoreLift: 2,
        before:
          "TypeScript, Python, LLM Evals, Tool-Use Agents, Streaming UI, RAG & Retrieval, React, Next.js, Prompt Engineering, PostgreSQL / pgvector",
        after:
          "TypeScript, Python, LLM Evals, Tool-Use Agents, Human-in-the-Loop UX, Streaming UI, Guardrail Testing, RAG & Retrieval, React, Next.js",
        target: {
          kind: "skills",
          addSkills: ["Human-in-the-Loop UX", "Guardrail Testing"],
        },
      },
    ],
  },
];
