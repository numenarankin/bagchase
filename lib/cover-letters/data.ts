import { CANONICAL_RESUME_VARIANTS } from "@/lib/bagchase/canonical";
import type {
  CoverLetterTemplate,
  EmphasisOption,
  SavedDraft,
  StyleProfilePreset,
  TargetJob,
  WritingSample,
} from "./types";

export const TARGET_JOBS: TargetJob[] = [
  {
    id: "stripe-staff-product",
    company: "Stripe",
    role: "Staff Product Engineer",
    team: "Checkout & Elements",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    hiringManager: "Lauren Cho",
    matchScore: 94,
    resumeVariant: CANONICAL_RESUME_VARIANTS[0].name,
    keySignals: [
      "Sub-100ms checkout latency",
      "SDK ergonomics across frameworks",
      "Conversion telemetry & experimentation",
    ],
    productObservation:
      "Stripe Elements' adaptive payment method ordering removes the friction that quietly costs merchants 2–4% at checkout—especially when local rails render without layout shift.",
    proofAngle:
      "At Lattice, I re-architected our embedded billing and self-serve upgrade flow, cutting interactive p95 from 1.9s to 210ms and lifting trial-to-paid conversion by 14.2% across 3,800 accounts.",
    technicalDepth:
      "I built a deterministic state machine for multi-step payment intents, eliminated third-party iframe waterfall loads, and shipped zero-downtime schema migrations for metered usage webhooks.",
    referralContext:
      "Jordan Hayes (Staff Engineer, Billing) suggested I reach out directly after we compared notes on embedded SDK bundling last month.",
  },
  {
    id: "linear-senior-fe",
    company: "Linear",
    role: "Senior Frontend Engineer",
    team: "Sync Engine & Workspace UI",
    location: "Remote (US / EU)",
    remoteStatus: "Remote",
    hiringManager: "Karri Saarinen",
    matchScore: 95,
    resumeVariant: CANONICAL_RESUME_VARIANTS[2].name,
    keySignals: [
      "Local-first sync & IndexedDB",
      "60fps keyboard-first interactions",
      "Zero-jank dense list rendering",
    ],
    productObservation:
      "Linear remains the only issue tracker where hitting Cmd+K and triaging forty items feels indistinguishable from a native desktop instrument—never waiting on a round-trip spinner.",
    proofAngle:
      "Most recently I designed an optimistic client cache and virtualized command palette serving 120k-row operational tables at 60fps, slashing perceived action latency from 420ms to under 16ms.",
    technicalDepth:
      "I wrote an incremental delta-sync layer over IndexedDB with deterministic conflict resolution, reducing cold-boot hydration memory by 58% while keeping offline edits lossless.",
  },
  {
    id: "vercel-staff-dx",
    company: "Vercel",
    role: "Staff DX Engineer",
    team: "Next.js & Build Platform",
    location: "Remote (US)",
    remoteStatus: "Remote",
    hiringManager: "Priya Nair",
    matchScore: 91,
    resumeVariant: CANONICAL_RESUME_VARIANTS[2].name,
    keySignals: [
      "Build pipeline ergonomics",
      "App Router streaming & caching",
      "Developer tooling & diagnostics",
    ],
    productObservation:
      "The sharpest leap in Next.js over the past year isn't raw bundler speed—it's making server/client boundaries legible in the error overlay before an engineer wastes twenty minutes debugging hydration.",
    proofAngle:
      "I led our frontend platform migration for 65 engineers, introducing remote build caching and typed route contracts that cut median CI deploy times from 11m to 2m 15s.",
    technicalDepth:
      "I authored custom AST codemods, an automated bundle-regression gate in PR checks, and clear migration playbooks that achieved 100% adoption across 14 product squads in six weeks.",
    referralContext:
      "Hannah Lin on the DX team mentioned you are scaling the Next.js ergonomics group and thought our work on build diagnostics overlapped closely.",
  },
  {
    id: "anthropic-product-eng",
    company: "Anthropic",
    role: "Product Engineer",
    team: "Claude Code & Developer Surfaces",
    location: "San Francisco, CA",
    remoteStatus: "Hybrid",
    hiringManager: "Derek Sato",
    matchScore: 96,
    resumeVariant: CANONICAL_RESUME_VARIANTS[1].name,
    keySignals: [
      "Agentic tool-use UX",
      "Streaming structured outputs",
      "Evaluation-driven product iteration",
    ],
    productObservation:
      "Claude Code works because it respects how engineers actually verify changes—surfacing tool execution, diffs, and uncertainty cleanly instead of hiding the loop behind a chat bubble.",
    proofAngle:
      "Over the last 18 months I built an agentic workflow workspace handling 40k daily tool-calling sessions, pairing streaming diff previews with an automated eval harness that raised task completion from 68% to 91%.",
    technicalDepth:
      "I engineered resumable SSE stream orchestration, deterministic citation grounding, and low-latency transcript inspection tools so users can audit and steer multi-step agent runs mid-flight.",
  },
  {
    id: "figma-staff-design-sys",
    company: "Figma",
    role: "Staff Design Systems Engineer",
    team: "Canvas & Component Infrastructure",
    location: "New York, NY",
    remoteStatus: "Hybrid",
    hiringManager: "Hannah Brooks",
    matchScore: 87,
    resumeVariant: CANONICAL_RESUME_VARIANTS[2].name,
    keySignals: [
      "Accessible UI primitives",
      "Token compilers & theming",
      "Design-to-code parity",
    ],
    productObservation:
      "Variables and Code Connect close the nastiest gap in frontend teams: design intent drifting from production components the week after handoff.",
    proofAngle:
      "I architected a multi-brand UI primitive library and token compiler adopted across 9 web applications, cutting duplicate CSS by 64% and bringing WCAG AA keyboard coverage to 99.4%.",
    technicalDepth:
      "I built headless accessible primitives with zero runtime style overhead, automated visual-diff regression pipelines, and Figma-to-TypeScript token sync scripts.",
  },
];

export const INITIAL_TEMPLATES: CoverLetterTemplate[] = [
  {
    id: "tpl-direct-builder",
    name: "Direct Builder Pitch",
    kind: "template",
    description:
      "Zero-fluff 3-paragraph arc built for engineering hiring managers: crisp thesis, two quantified proof points, and a clean low-friction close.",
    structure: [
      "1. Sharp Role Thesis",
      "2. Quantified Proof Point",
      "3. Systems Depth Bridge",
      "4. Direct Close",
    ],
    tags: ["direct", "staff-eng", "concise"],
    wordTarget: "200–250 words",
    useCount: 14,
    updatedAt: "Nov 28, 2026",
    body: `Hi {{hiring_manager}},

I'm writing about the {{role}} role on {{company}}'s {{team}} team. {{product_observation}}

{{proof_angle}}

{{technical_depth}}

I'd value 20 minutes to compare notes on what {{team}} is prioritizing this half and where my background can ship leverage immediately.

Best,
Alex Rivera`,
  },
  {
    id: "tpl-product-story",
    name: "Product-Led Story",
    kind: "template",
    description:
      "Opens with a specific observation from actually using the company's product, then connects that craft standard to shipped engineering outcomes.",
    structure: [
      "1. Product Teardown Hook",
      "2. Why It Matters to You",
      "3. Parallel Shipped Work",
      "4. Shared Craft Close",
    ],
    tags: ["product-led", "craft", "design-eng"],
    wordTarget: "230–280 words",
    useCount: 9,
    updatedAt: "Nov 24, 2026",
    body: `Hi {{hiring_manager}},

Spend an hour inside {{company}}'s product and one detail stands out immediately: {{product_observation}}

That standard of craft is why I'm applying for {{role}} on {{team}}. Over the past few years, I've focused on the exact intersection of interaction speed, reliability, and measurable user outcomes.

{{proof_angle}} Underneath the surface, {{technical_depth}}

If {{team}} is looking for an engineer who cares equally about architecture and the last 20 milliseconds of polish, I'd love to talk.

Best,
Alex Rivera`,
  },
  {
    id: "tpl-warm-referral",
    name: "Warm Referral Follow-Up",
    kind: "template",
    description:
      "Leads immediately with mutual connection context, ties prior impact to the team's roadmap, and keeps momentum crisp for fast screening.",
    structure: [
      "1. Referral Anchor",
      "2. Immediate Relevance",
      "3. Concrete Track Record",
      "4. Fast Next Step",
    ],
    tags: ["referral", "warm-intro", "high-reply"],
    wordTarget: "180–230 words",
    useCount: 11,
    updatedAt: "Nov 30, 2026",
    body: `Hi {{hiring_manager}},

{{referral_context}}

I took a close look at the {{role}} opening on {{team}}, and the problem space lines up directly with what I've been building. {{proof_angle}}

Beyond shipping the user-facing experience, {{technical_depth}}

Happy to send over architecture notes or jump on a brief call whenever your schedule opens up this week.

Thanks,
Alex Rivera`,
  },
  {
    id: "ex-datadog-offer",
    name: "Datadog Staff Frontend (Won Offer)",
    kind: "example",
    description:
      "Past winning cover letter that bypassed initial recruiter delay and triggered a hiring manager call in 36 hours. Anchored on query latency.",
    structure: [
      "1. Specific Product Praise",
      "2. Metric-First Story",
      "3. Architectural Tradeoff",
      "4. Short Ask",
    ],
    tags: ["winning-example", "performance", "offer"],
    outcomeBadge: "Won Offer",
    wordTarget: "215 words",
    useCount: 6,
    updatedAt: "Oct 14, 2026",
    body: `Hi Marcus,

Most observability tools fall apart the moment an engineer filters across 10M log lines during an incident. Datadog's log explorer stays responsive under pressure—and that reliability is the reason I'm reaching out about Staff Frontend Engineer on Query Experience.

At my current company, our analytics table froze on datasets above 25k rows. I replaced the render pipeline with a windowed virtual grid and a worker-backed filter index, bringing p95 filter latency from 1.4s down to 42ms. Support tickets tied to dashboard timeouts dropped 78% in one quarter.

The harder part wasn't the virtualization—it was designing a predictable state model so five product teams could add new facets without breaking frame budgets.

I'd enjoy talking through the bottlenecks your team is tackling next and how I can help.

Best,
Alex Rivera`,
  },
  {
    id: "ex-retool-final",
    name: "Retool Founding Product Eng (Final Round)",
    kind: "example",
    description:
      "Example letter balancing systems rigor with crisp developer empathy. Led straight to technical deep-dive with the VP of Engineering.",
    structure: [
      "1. Builder Conviction",
      "2. End-to-End Ownership",
      "3. Systems Proof",
      "4. Crisp Sign-off",
    ],
    tags: ["winning-example", "dev-tools", "final-round"],
    outcomeBadge: "Final Round",
    wordTarget: "225 words",
    useCount: 4,
    updatedAt: "Sep 19, 2026",
    body: `Hi Sarah,

Internal tools usually get treated like second-class software until operations stall. Retool flipped that economics by giving engineers real escape hatches instead of boxed-in no-code widgets.

I'm applying for Product Engineer on the Canvas team because I've spent six years building high-density interfaces where power users live for eight hours a day. Last year I shipped a schema-driven form and table builder used by 1,200 enterprise admins, cutting workflow setup time from three days to forty minutes.

Under the hood, I owned the dependency graph evaluator, incremental undo/redo stack, and keyboard navigation primitives—keeping interaction latency flat even on 400-node workspaces.

Would love to share what I've learned and hear where Retool's editor architecture is headed.

Best,
Alex Rivera`,
  },
];

export const STYLE_PROFILES: StyleProfilePreset[] = [
  {
    id: "crisp-operator",
    name: "Crisp Operator",
    shortLabel: "Crisp Operator",
    tagline: "Tight declarative sentences, metric-anchored proof, zero filler.",
    toneLabel: "Direct & Analytical",
    directnessBase: 91,
    targetSentenceLength: 14.2,
    cadenceLabel: "Punchy · Short-Medium Rhythm",
    signaturePatterns: [
      "Leads with concrete product observation over self-intro",
      "Uses em-dashes sparingly for sharp contrast",
      "Anchors every claim to a p95 latency or conversion delta",
      "Zero throat-clearing openings or superlatives",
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
    name: "Warm Craftsman",
    shortLabel: "Warm Craftsman",
    tagline: "Human, observant product taste paired with calm engineering rigor.",
    toneLabel: "Warm & Deliberate",
    directnessBase: 79,
    targetSentenceLength: 17.8,
    cadenceLabel: "Measured · Conversational Arc",
    signaturePatterns: [
      "Opens with genuine curiosity about craft details",
      "Connects engineering tradeoffs to user relief",
      "Balances short punchlines with reflective mid-length lines",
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
    id: "technical-memo",
    name: "Technical Memo",
    shortLabel: "Technical Memo",
    tagline: "RFC-grade clarity with structured proof bullets for Staff+ loops.",
    toneLabel: "Executive & Technical",
    directnessBase: 96,
    targetSentenceLength: 12.6,
    cadenceLabel: "Structured · Scannable Bullets",
    signaturePatterns: [
      "Explicit context → proof → architecture breakdown",
      "Scannable bullet points with bold metric anchors",
      "Precise systems terminology without jargon bloat",
      "High signal-to-word ratio (<230 words)",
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

export const INITIAL_WRITING_SAMPLES: WritingSample[] = [
  {
    id: "sample-datadog-letter",
    title: "Datadog Application Note — Query Perf",
    sourceType: "Cover Letter",
    active: true,
    addedAt: "Nov 18, 2026",
    excerpt:
      "Most observability tools fall apart the moment an engineer filters across 10M log lines during an incident. Datadog's log explorer stays responsive under pressure...",
    fullText:
      "Most observability tools fall apart the moment an engineer filters across 10M log lines during an incident. Datadog's log explorer stays responsive under pressure. I replaced our render pipeline with a windowed virtual grid and a worker-backed filter index, bringing p95 filter latency from 1.4s down to 42ms. Support tickets dropped 78% in one quarter. The harder part wasn't virtualization—it was designing a predictable state model so five product teams could ship facets without breaking frame budgets.",
    avgSentenceWords: 15.2,
    directnessScore: 93,
    wordCount: 84,
    detectedPatterns: ["Metric-anchored proof", "Em-dash contrast", "Zero filler"],
  },
  {
    id: "sample-latency-essay",
    title: "Why Latency Is a Product Feature",
    sourceType: "Essay",
    active: true,
    addedAt: "Nov 12, 2026",
    excerpt:
      "Users rarely file tickets saying an app feels 180ms sluggish. They just stop using keyboard shortcuts, distrust filters, and open a spreadsheet instead.",
    fullText:
      "Users rarely file tickets saying an app feels 180ms sluggish. They just stop using keyboard shortcuts, distrust filters, and open a spreadsheet instead. Speed changes behavior before it shows up in NPS. When we cut state-sync lag under 30ms, power users doubled their weekly triage actions without a single UI redesign. Fast software earns trust quietly.",
    avgSentenceWords: 12.4,
    directnessScore: 90,
    wordCount: 62,
    detectedPatterns: ["Short declarative cadence", "Concrete user behavior"],
  },
  {
    id: "sample-vp-email",
    title: "Follow-up to VP Eng after Architecture Chat",
    sourceType: "Email",
    active: true,
    addedAt: "Nov 04, 2026",
    excerpt:
      "Good talking through the checkout migration today. One thing stuck with me: your team is losing hours to flaky preview environments rather than actual merge conflicts.",
    fullText:
      "Good talking through the checkout migration today. One thing stuck with me: your team is losing hours to flaky preview environments rather than actual merge conflicts. I pulled together a 1-page note on how we isolated ephemeral test fixtures at Lattice and cut CI retries by 62%. Happy to walk through it Thursday if useful.",
    avgSentenceWords: 14.5,
    directnessScore: 89,
    wordCount: 58,
    detectedPatterns: ["Direct opener", "Low-friction ask", "Specific diagnosis"],
  },
  {
    id: "sample-rfc-hydration",
    title: "RFC: Incremental Hydration for Filter Grids",
    sourceType: "Technical Note",
    active: false,
    addedAt: "Oct 27, 2026",
    excerpt:
      "Problem: cold-start hydration blocks main-thread input for 340ms on workspace routes with >80 visible cells. Proposal: defer off-screen cell bindings behind an idle scheduler.",
    fullText:
      "Problem: cold-start hydration blocks main-thread input for 340ms on workspace routes with more than 80 visible cells. Proposal: defer off-screen cell bindings behind an idle scheduler and stream filter counts independently. Expected impact: cut Total Blocking Time by 65% with zero API contract changes. Rollout behind a per-workspace flag over two releases.",
    avgSentenceWords: 13.8,
    directnessScore: 97,
    wordCount: 55,
    detectedPatterns: ["Problem/Proposal framing", "Systems precision"],
  },
];

export const EMPHASIS_OPTIONS: EmphasisOption[] = [
  {
    id: "metrics",
    label: "Quantified impact",
    hint: "Highlight p95 latency, conversion lift, and adoption numbers",
  },
  {
    id: "product-hook",
    label: "Product teardown hook",
    hint: "Lead with a concrete observation from using their product",
  },
  {
    id: "referral",
    label: "Warm referral context",
    hint: "Weave mutual connection into the opening paragraph",
  },
  {
    id: "systems-depth",
    label: "Architecture & systems",
    hint: "Include concrete technical tradeoffs & infra depth",
  },
  {
    id: "ultra-concise",
    label: "Tight brevity (<210w)",
    hint: "Compress transitions for busy Staff+ hiring managers",
  },
];

export const INITIAL_SAVED_DRAFTS: SavedDraft[] = [
  {
    id: "draft-stripe-v2",
    title: "Stripe — Staff Product Engineer (Checkout)",
    jobId: "stripe-staff-product",
    company: "Stripe",
    role: "Staff Product Engineer",
    templateId: "tpl-direct-builder",
    templateName: "Direct Builder Pitch",
    styleProfileId: "crisp-operator",
    intensity: "balanced",
    wordCount: 196,
    voiceMatchPct: 94,
    savedAt: "Dec 02, 2026",
    status: "Ready",
    content: `Hi Lauren,

Jordan Hayes (Staff Engineer, Billing) suggested I reach out directly after we compared notes on embedded SDK bundling last month. I'm writing about the Staff Product Engineer role on Stripe's Checkout & Elements team.

Stripe Elements' adaptive payment method ordering removes the friction that quietly costs merchants 2–4% at checkout—especially when local rails render without layout shift.

At Lattice, I re-architected our embedded billing and self-serve upgrade flow, cutting interactive p95 from 1.9s to 210ms and lifting trial-to-paid conversion by 14.2% across 3,800 accounts. Under the hood, I built a deterministic state machine for multi-step payment intents, eliminated third-party iframe waterfall loads, and shipped zero-downtime schema migrations for metered usage webhooks.

I'd value 20 minutes to compare notes on what Checkout & Elements is prioritizing this half and where my background can ship leverage immediately.

Best,
Alex Rivera`,
  },
  {
    id: "draft-anthropic-v1",
    title: "Anthropic — Product Engineer (Claude Code)",
    jobId: "anthropic-product-eng",
    company: "Anthropic",
    role: "Product Engineer",
    templateId: "tpl-product-story",
    templateName: "Product-Led Story",
    styleProfileId: "warm-craftsman",
    intensity: "balanced",
    wordCount: 224,
    voiceMatchPct: 91,
    savedAt: "Nov 30, 2026",
    status: "Polishing",
    content: `Hi Derek,

Spend an hour working inside Claude Code and one design choice stands out right away: it respects how engineers actually verify changes—surfacing tool execution, diffs, and uncertainty cleanly instead of hiding the loop behind a chat bubble.

That standard of craft is why I'm writing about the Product Engineer role on Claude Code & Developer Surfaces. Over the last 18 months I built an agentic workflow workspace handling 40k daily tool-calling sessions, pairing streaming diff previews with an automated eval harness that raised task completion from 68% to 91%.

Just as important as the interface was the plumbing beneath it. I engineered resumable SSE stream orchestration, deterministic citation grounding, and low-latency transcript inspection tools so users can audit and steer multi-step agent runs mid-flight.

If your team is looking for a builder who cares deeply about both agent reliability and the human loop around it, I'd love to connect for a brief conversation.

Warmly,
Alex Rivera`,
  },
  {
    id: "draft-linear-sent",
    title: "Linear — Senior Frontend Engineer (Sync Engine)",
    jobId: "linear-senior-fe",
    company: "Linear",
    role: "Senior Frontend Engineer",
    templateId: "ex-datadog-offer",
    templateName: "Datadog Staff Frontend (Won Offer)",
    styleProfileId: "technical-memo",
    intensity: "strict",
    wordCount: 184,
    voiceMatchPct: 96,
    savedAt: "Nov 26, 2026",
    status: "Sent",
    content: `Hi Karri,

Reaching out for Senior Frontend Engineer on Linear's Sync Engine & Workspace UI team. Linear remains the only issue tracker where hitting Cmd+K and triaging forty items feels indistinguishable from a native desktop instrument.

Relevant shipped work:
• Interaction speed: Designed an optimistic client cache and virtualized command palette serving 120k-row operational tables at 60fps, cutting perceived latency from 420ms to <16ms.
• Sync reliability: Wrote an incremental delta-sync layer over IndexedDB with deterministic conflict resolution, reducing cold-boot hydration memory by 58% with lossless offline edits.

I care deeply about local-first craft and predictable frame budgets. Happy to share technical notes or jump on a short call next week.

Best,
Alex Rivera`,
  },
  {
    id: "draft-vercel-ready",
    title: "Vercel — Staff DX Engineer (Build & Preview)",
    jobId: "vercel-staff-dx",
    company: "Vercel",
    role: "Staff DX Engineer",
    templateId: "tpl-direct-builder",
    templateName: "Direct Builder Pitch",
    styleProfileId: "crisp-operator",
    intensity: "balanced",
    wordCount: 188,
    voiceMatchPct: 93,
    savedAt: "Nov 28, 2026",
    status: "Ready",
    content: `Hi Priya,

Every time a preview deployment updates in under ten seconds with exact build trace pointers, it changes how fast a frontend team ships. I'm writing about the Staff DX Engineer role on Vercel's Build & Preview experience.

Over the past two years I owned our internal CLI, Turbopack migration, and preview deployment diagnostics—cutting cold local dev startup from 11.4s to 1.8s and trimming CI feedback loops by 44% across 90 engineers.

I enjoy sitting directly at the seam between compiler internals and developer-facing UI, where small latency wins compound across thousands of daily builds. Happy to share a few notes or grab 15 minutes this week.

Best,
Alex Rivera`,
  },
  {
    id: "draft-figma-polishing",
    title: "Figma — Staff Design Systems Engineer",
    jobId: "figma-staff-design-sys",
    company: "Figma",
    role: "Staff Design Systems Engineer",
    templateId: "tpl-product-story",
    templateName: "Product-Led Story",
    styleProfileId: "warm-craftsman",
    intensity: "subtle",
    wordCount: 204,
    voiceMatchPct: 89,
    savedAt: "Nov 24, 2026",
    status: "Polishing",
    content: `Hi Hannah,

The best design systems disappear until the moment you need an edge case—keyboard focus rings, dense data tables, or high-contrast dark surfaces that still feel calm after six hours on screen.

I'm reaching out for the Staff Design Systems Engineer role. At Lattice, I led our primitives architecture across 14 product squads, migrating 240 components to accessible Base UI primitives while cutting CSS bundle weight by 38% and reducing UI regressions in half.

I'd love to trade notes on how Figma balances expressive creative tools with strict component ergonomics across web surfaces.

Warmly,
Alex Rivera`,
  },
];
