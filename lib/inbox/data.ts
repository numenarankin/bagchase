import type { KanbanStage, PipelineTrackKey } from "@/lib/pipeline/data";
import { CANDIDATE_PROFILE } from "@/lib/bagchase/canonical";

export type InboxVoiceStyle = "Crisp" | "Warm" | "Technical";

export interface EmailAttachment {
  id: string;
  name: string;
  size: string;
  kind: "pdf" | "doc" | "md" | "file";
}

export interface EmailMessage {
  id: string;
  senderName: string;
  senderEmail: string;
  senderRole?: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  direction: "inbound" | "outbound";
  timestamp: string;
  body: string;
  attachments?: EmailAttachment[];
}

export interface DetectedEmailSignal {
  summary: string;
  suggestedStage?: KanbanStage;
  applied?: boolean;
}

export interface EmailThread {
  id: string;
  opportunityId: string;
  opportunityCode: string;
  company: string;
  role: string;
  stage: KanbanStage;
  trackKey: PipelineTrackKey;
  matchScore: number;
  compRange: string;
  subject: string;
  snippet: string;
  fromName: string;
  fromEmail: string;
  fromRole: string;
  cc?: string[];
  bcc?: string[];
  timestamp: string;
  unread: boolean;
  starred: boolean;
  archived: boolean;
  trashed?: boolean;
  snoozedUntil?: string | null;
  scheduledFor?: string | null;
  isDraft?: boolean;
  draftBody?: string;
  labels?: string[];
  needsReply: boolean;
  detectedSignal?: DetectedEmailSignal | null;
  suggestedDraft: string;
  messages: EmailMessage[];
}

export const DEFAULT_LABELS: string[] = [
  "Offer",
  "Interview",
  "Recruiter",
  "Referral",
  "Follow-up",
];

export const QUICK_ATTACHMENTS: EmailAttachment[] = [
  {
    id: "att-resume-systems",
    name: "Alex_Rivera_Staff_Systems_Engineer.pdf",
    size: "148 KB",
    kind: "pdf",
  },
  {
    id: "att-resume-ai-product",
    name: "Alex_Rivera_AI_Product_Engineer.pdf",
    size: "144 KB",
    kind: "pdf",
  },
  {
    id: "att-resume-founding",
    name: "Alex_Rivera_Founding_Full_Stack_Engineer.pdf",
    size: "139 KB",
    kind: "pdf",
  },
  {
    id: "att-cover-letter",
    name: "Tailored_Cover_Letter.pdf",
    size: "64 KB",
    kind: "pdf",
  },
];

export function buildVoiceDraft(
  thread: EmailThread,
  style: InboxVoiceStyle
): string {
  const firstName = thread.fromName.split(" ")[0] ?? thread.fromName;
  const base = thread.suggestedDraft;
  if (style === "Crisp") {
    return base;
  }
  if (style === "Warm") {
    const core = base.replace(/^Hi [^—,-]+[—,-]\s*/i, "").replace(/^Thanks [^—,-]+[—,-]\s*/i, "");
    return `Hi ${firstName}! Really appreciate the note — ${core}\n\nThanks again, and hope your week is going smoothly.\n\nWarmly,\nAlex`;
  }
  const core = base.replace(/^Hi [^—,-]+[—,-]\s*/i, "").replace(/^Thanks [^—,-]+[—,-]\s*/i, "");
  return `Hi ${firstName},\n\nFollowing up on ${thread.company} (${thread.role}): ${core}\n\nHappy to share concrete architecture notes or walk through system trade-offs ahead of our next step.\n\nBest,\nAlex`;
}

export const INITIAL_INBOX_THREADS: EmailThread[] = [
  {
    id: "thr-stripe",
    opportunityId: "opp-stripe",
    opportunityCode: "BC-101",
    company: "Stripe",
    role: "Staff Engineer, Billing UI",
    stage: "Offer",
    trackKey: "fintech",
    matchScore: 94,
    compRange: "$240k–$275k",
    subject: "Stripe Staff Offer Breakdown & Equity Schedule",
    snippet:
      "Attached the written offer summary — happy to walk through refreshers and start date flexibility tomorrow.",
    fromName: "Lauren Cho",
    fromEmail: "lcho@stripe.com",
    fromRole: "Staff Technical Recruiter",
    timestamp: "9:05 AM",
    unread: true,
    starred: true,
    archived: false,
    labels: ["Offer", "Recruiter"],
    cc: ["jordan.hayes@stripe.com"],
    needsReply: true,
    detectedSignal: {
      summary: "Written offer detected · $255k base + RSU package",
      suggestedStage: "Offer",
      applied: true,
    },
    suggestedDraft:
      "Hi Lauren — thank you for sending over the breakdown so quickly. The team and Billing UI scope are both a great fit. I'm reviewing the equity schedule and wrapping up one final loop this week — could we find 20 minutes Thursday afternoon to walk through refresher bands and sign-on flexibility?",
    messages: [
      {
        id: "m-st-1",
        senderName: "You",
        senderEmail: CANDIDATE_PROFILE.email,
        direction: "outbound",
        timestamp: "Yesterday, 5:12 PM",
        body: "Hi Lauren,\n\nReally enjoyed the debrief conversations with Jordan and the Billing Platform team. Looking forward to reviewing the written numbers whenever they're ready.\n\nBest,\nAlex",
      },
      {
        id: "m-st-2",
        senderName: "Lauren Cho",
        senderEmail: "lcho@stripe.com",
        senderRole: "Staff Technical Recruiter",
        direction: "inbound",
        timestamp: "Today, 9:05 AM",
        to: [CANDIDATE_PROFILE.email],
        cc: ["jordan.hayes@stripe.com"],
        attachments: [
          {
            id: "att-stripe-offer",
            name: "Stripe_Staff_Offer_Summary.pdf",
            size: "312 KB",
            kind: "pdf",
          },
        ],
        body: "Hi Alex,\n\nExcited to share the formal offer breakdown for Staff Engineer, Billing UI (Remote US).\n\n• Base salary: $255,000\n• Equity: $420,000 (4-year grant, 1-year vesting cadence)\n• Sign-on: $25,000\n\nAttached the full offer summary — happy to walk through annual refreshers, benefits, and start date flexibility tomorrow. Let me know what time works best and if you'd like a follow-up call with Jordan on Q1 roadmap.",
      },
    ],
  },
  {
    id: "thr-anthropic",
    opportunityId: "opp-anthropic",
    opportunityCode: "BC-102",
    company: "Anthropic",
    role: "Staff Product Engineer",
    stage: "Interviewing",
    trackKey: "ai-infra",
    matchScore: 96,
    compRange: "$250k–$285k",
    subject: "Anthropic Final Loop Schedule — Dec 6",
    snippet:
      "Confirming your architecture deep-dive + live product pairing sessions for Friday morning PT.",
    fromName: "Derek Sato",
    fromEmail: "dsato@anthropic.com",
    fromRole: "Recruiting Lead, Product Eng",
    timestamp: "8:42 AM",
    unread: true,
    starred: true,
    archived: false,
    labels: ["Interview", "Recruiter"],
    needsReply: true,
    detectedSignal: {
      summary: "Final onsite scheduled for Dec 6 · consider sharing Stripe offer timeline",
      suggestedStage: "Interviewing",
      applied: true,
    },
    suggestedDraft:
      "Hi Derek — Friday's schedule looks great, thanks for coordinating everything. Quick heads-up for transparency: I received a written offer this morning with a decision window late next week. Anthropic is my top choice, so I wanted to flag that early in case it helps align debrief timing after Friday's loop.",
    messages: [
      {
        id: "m-an-1",
        senderName: "Derek Sato",
        senderEmail: "dsato@anthropic.com",
        senderRole: "Recruiting Lead, Product Eng",
        direction: "inbound",
        timestamp: "Today, 8:42 AM",
        body: "Hi Alex,\n\nConfirming your final loop for Staff Product Engineer this Friday, Dec 6 (all times PT):\n\n• 9:30 AM — Product Architecture Deep Dive (with Maya Lin)\n• 10:45 AM — Live UI & Streaming Systems Pairing\n• 12:15 PM — Break\n• 1:00 PM — Cross-Functional Product Craft\n• 2:00 PM — Hiring Manager Wrap-up\n\nPlease reply to confirm these blocks work on your end, and let me know if any other timelines have shifted.",
      },
    ],
  },
  {
    id: "thr-linear",
    opportunityId: "opp-linear",
    opportunityCode: "BC-103",
    company: "Linear",
    role: "Senior Product Engineer",
    stage: "Interviewing",
    trackKey: "devtools",
    matchScore: 95,
    compRange: "$215k–$245k",
    subject: "Linear Work Trial — Kickoff Notes",
    snippet:
      "Excited for the 2-day paid work trial next week. Repo access and scope doc are attached.",
    fromName: "Tuomas (Linear Recruiting)",
    fromEmail: "talent@linear.app",
    fromRole: "Engineering Recruiting",
    timestamp: "8:12 AM",
    unread: true,
    starred: false,
    archived: false,
    needsReply: true,
    detectedSignal: {
      summary: "Work trial invited · confirm Dec 9–10 dates",
      suggestedStage: "Interviewing",
      applied: true,
    },
    suggestedDraft:
      "Thanks Tuomas — I'm really looking forward to the work trial. Dec 9–10 works cleanly on my side. I'll pull down the repo ahead of Monday morning and ping Karri in Slack once I'm set up.",
    messages: [
      {
        id: "m-ln-1",
        senderName: "Tuomas (Linear Recruiting)",
        senderEmail: "talent@linear.app",
        senderRole: "Engineering Recruiting",
        direction: "inbound",
        timestamp: "Today, 8:12 AM",
        body: "Hi Alex,\n\nGreat feedback from your product craft conversation with Karri Saarinen. We'd love to invite you to our standard 2-day paid work trial next week (targeting Monday Dec 9 – Tuesday Dec 10).\n\nYou'll pair lightly with the client sync team on a real interaction polish project — repo access and the brief are attached. Let us know if those two days work for you.",
      },
    ],
  },
  {
    id: "thr-modal",
    opportunityId: "opp-modal",
    opportunityCode: "BC-104",
    company: "Modal",
    role: "Senior Full-Stack Engineer",
    stage: "Interviewing",
    trackKey: "ai-infra",
    matchScore: 93,
    compRange: "$220k–$250k",
    subject: "Modal Technical Deep Dive — Confirmed",
    snippet:
      "You're all set for Thursday at 11am CT with Devon and Erik on console observability UX.",
    fromName: "Devon Park",
    fromEmail: "devon@modal.com",
    fromRole: "Engineering Lead, Console",
    timestamp: "7:15 AM",
    unread: false,
    starred: false,
    archived: false,
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Thanks Devon — calendar invite accepted. Looking forward to digging into real-time log streaming and console latency with you and Erik on Thursday.",
    messages: [
      {
        id: "m-md-1",
        senderName: "Devon Park",
        senderEmail: "devon@modal.com",
        senderRole: "Engineering Lead, Console",
        direction: "inbound",
        timestamp: "Today, 7:15 AM",
        body: "Hey Alex,\n\nYou're all set for Thursday at 11:00 AM CT with Erik and me. We'll walk through a couple of real observability bottlenecks in the Modal dashboard and talk through how you'd structure streaming log views.\n\nNo prep slides needed — just bring questions on the stack.",
      },
    ],
  },
  {
    id: "thr-ramp",
    opportunityId: "opp-ramp",
    opportunityCode: "BC-105",
    company: "Ramp",
    role: "Senior Product Engineer",
    stage: "Interviewing",
    trackKey: "fintech",
    matchScore: 90,
    compRange: "$210k–$240k",
    subject: "Next Steps: Ramp Product Design & Eng Pair",
    snippet:
      "Great chatting earlier — send over 3 windows that work next week for the pairing round.",
    fromName: "Sienna Brooks",
    fromEmail: "sbrooks@ramp.com",
    fromRole: "Technical Recruiter",
    timestamp: "Yesterday",
    unread: false,
    starred: false,
    archived: false,
    needsReply: true,
    detectedSignal: {
      summary: "Follow-up overdue · awaiting 3 pairing windows",
    },
    suggestedDraft:
      "Hi Sienna — apologies for the slight delay! Here are three windows that work well next week (CT):\n• Wed Dec 11: 10:00 AM – 12:30 PM\n• Thu Dec 12: 1:30 PM – 4:00 PM\n• Fri Dec 13: 10:00 AM – 12:00 PM\n\nLooking forward to pairing with the Treasury team.",
    messages: [
      {
        id: "m-rm-1",
        senderName: "Sienna Brooks",
        senderEmail: "sbrooks@ramp.com",
        senderRole: "Technical Recruiter",
        direction: "inbound",
        timestamp: "Yesterday, 5:40 PM",
        body: "Hi Alex,\n\nGreat feedback from the initial screen! The Treasury team would love to bring you in for a 60-minute live React/TypeScript pairing session next week.\n\nCould you send over 3 time windows that work best for you?",
      },
    ],
  },
  {
    id: "thr-cursor",
    opportunityId: "opp-cursor",
    opportunityCode: "BC-106",
    company: "Cursor",
    role: "Product Engineer, Agent UX",
    stage: "Outreach",
    trackKey: "ai-infra",
    matchScore: 92,
    compRange: "$235k–$270k",
    subject: "Intro: Alex <> Samir (Cursor Agent UX)",
    snippet:
      "Connecting you two as promised — Alex has been shipping agentic workspace UIs and wanted to compare notes.",
    fromName: "Maya Lin",
    fromEmail: "maya.lin@gmail.com",
    fromRole: "1st-degree Connection",
    timestamp: "Yesterday",
    unread: false,
    starred: false,
    archived: false,
    needsReply: true,
    detectedSignal: {
      summary: "Warm intro thread active · move to Interviewing once Samir replies",
      suggestedStage: "Interviewing",
      applied: false,
    },
    suggestedDraft:
      "Thanks so much for the intro, Maya — moving you to BCC!\n\nHey Samir, big fan of the composer and diff polish the Cursor team has shipped lately. I'd love to grab 15 minutes this week to hear what you're tackling on the Agent UX side and share a quick demo of a multi-pane AI drawer I built.",
    messages: [
      {
        id: "m-cu-1",
        senderName: "Maya Lin",
        senderEmail: "maya.lin@gmail.com",
        senderRole: "1st-degree Connection",
        direction: "inbound",
        timestamp: "Yesterday, 4:20 PM",
        body: "Hey Samir & Alex,\n\nConnecting you two as promised! Samir — Alex is a sharp product engineer who has been building agentic workspace UIs and design systems; thought you'd enjoy meeting given the open Agent UX role.\n\nI'll let you two take it from here!",
      },
    ],
  },
  {
    id: "thr-mercury",
    opportunityId: "opp-mercury",
    opportunityCode: "BC-109",
    company: "Mercury",
    role: "Staff Full-Stack Engineer",
    stage: "Applied",
    trackKey: "fintech",
    matchScore: 89,
    compRange: "$205k–$235k",
    subject: "Thanks for applying to Mercury!",
    snippet:
      "We received your application for Staff Full-Stack Engineer. Our team reviews every submission carefully.",
    fromName: "Mercury Recruiting",
    fromEmail: "careers@mercury.com",
    fromRole: "Automated Confirmation",
    timestamp: "Dec 1",
    unread: false,
    starred: false,
    archived: false,
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Hi Mercury team — following up on my Staff Full-Stack Engineer application from earlier this week. I've spent the last few years crafting calm, high-trust financial interfaces and would love to connect if the role is still open.",
    messages: [
      {
        id: "m-me-1",
        senderName: "Mercury Recruiting",
        senderEmail: "careers@mercury.com",
        senderRole: "Automated Confirmation",
        direction: "inbound",
        timestamp: "Dec 1, 11:30 AM",
        body: "Hi Alex,\n\nThank you for applying for Staff Full-Stack Engineer at Mercury. We've received your application and tailored resume, and our engineering recruiting team will reach out if there's a strong alignment.",
      },
    ],
  },
  {
    id: "thr-perplexity",
    opportunityId: "opp-perplexity",
    opportunityCode: "BC-111",
    company: "Perplexity",
    role: "Senior Frontend Systems Eng",
    stage: "Applied",
    trackKey: "ai-infra",
    matchScore: 88,
    compRange: "$215k–$245k",
    subject: "Application received: Senior Frontend Systems Eng",
    snippet:
      "Thanks for your interest in Perplexity. Your application is in review with the Search UI team.",
    fromName: "Perplexity Talent",
    fromEmail: "jobs@perplexity.ai",
    fromRole: "Automated Confirmation",
    timestamp: "Dec 1",
    unread: false,
    starred: false,
    archived: false,
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Hi Perplexity team — wanted to follow up on my Senior Frontend Systems application and share a short writeup on low-latency streaming citation rendering.",
    messages: [
      {
        id: "m-px-1",
        senderName: "Perplexity Talent",
        senderEmail: "jobs@perplexity.ai",
        senderRole: "Automated Confirmation",
        direction: "inbound",
        timestamp: "Dec 1, 2:10 PM",
        body: "Hi Alex,\n\nWe received your application for Senior Frontend Systems Engineer (Remote US). Our team will review your background and follow up within a week if we'd like to schedule an intro call.",
      },
    ],
  },
  {
    id: "thr-databricks",
    opportunityId: "opp-databricks",
    opportunityCode: "BC-098",
    company: "Databricks",
    role: "Staff UI Engineer, Mosaic AI",
    stage: "Closed",
    trackKey: "ai-infra",
    matchScore: 85,
    compRange: "$235k–$265k",
    subject: "Re: Databricks Mosaic AI — Following Up",
    snippet:
      "Appreciate the transparency — let's stay in touch for future remote roles.",
    fromName: "Priya Kapoor",
    fromEmail: "pk@databricks.com",
    fromRole: "Staff Recruiting Partner",
    timestamp: "Nov 25",
    unread: false,
    starred: false,
    archived: true,
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Thanks Priya — really appreciate it. I'll definitely reach back out if my location flexibility changes.",
    messages: [
      {
        id: "m-db-1",
        senderName: "You",
        senderEmail: CANDIDATE_PROFILE.email,
        direction: "outbound",
        timestamp: "Nov 25, 1:40 PM",
        body: "Hi Priya,\n\nThank you for the thoughtful intro call. After thinking through the Mountain View hybrid cadence, I've decided to focus on remote or SF-central roles for now so I'll step back from this process. Really enjoyed learning about Mosaic AI.",
      },
      {
        id: "m-db-2",
        senderName: "Priya Kapoor",
        senderEmail: "pk@databricks.com",
        senderRole: "Staff Recruiting Partner",
        direction: "inbound",
        timestamp: "Nov 25, 2:15 PM",
        body: "Hi Alex,\n\nAppreciate the transparency and quick note! Totally understand on the commute. Let's stay in touch for future remote roles on the platform side.",
      },
    ],
  },
  {
    id: "thr-scale",
    opportunityId: "opp-scale",
    opportunityCode: "BC-096",
    company: "Scale AI",
    role: "Staff Frontend Engineer, GenAI",
    stage: "Lost",
    trackKey: "ai-infra",
    matchScore: 86,
    compRange: "$240k–$270k",
    subject: "Update on your Scale AI application",
    snippet:
      "Thank you for spending time with the team — we moved forward with an internal candidate for this req.",
    fromName: "Scale AI Recruiting",
    fromEmail: "recruiting@scale.com",
    fromRole: "Technical Recruiting",
    timestamp: "Nov 20",
    unread: false,
    starred: false,
    archived: true,
    needsReply: false,
    detectedSignal: {
      summary: "Rejection detected · card moved to Lost",
      suggestedStage: "Lost",
      applied: true,
    },
    suggestedDraft:
      "Thanks for letting me know and for a smooth process — I enjoyed meeting the GenAI team and would be glad to reconnect in Q1.",
    messages: [
      {
        id: "m-sc-1",
        senderName: "Scale AI Recruiting",
        senderEmail: "recruiting@scale.com",
        senderRole: "Technical Recruiting",
        direction: "inbound",
        timestamp: "Nov 20, 3:10 PM",
        body: "Hi Alex,\n\nThank you for spending time with the GenAI frontend team. The interviewers had very positive feedback on your architecture round, though we ultimately filled this specific headcount with an internal transfer.\n\nWe'd love to keep you in mind when Q1 reqs open up.",
      },
    ],
  },
  {
    id: "thr-draft-vercel",
    opportunityId: "opp-vercel",
    opportunityCode: "BC-109",
    company: "Vercel",
    role: "Staff DX Engineer",
    stage: "Outreach",
    trackKey: "devtools",
    matchScore: 91,
    compRange: "$220k–$250k",
    subject: "Staff DX Engineer — Turbopack & preview diagnostics notes",
    snippet:
      "Hi Priya — loved our quick exchange last week. Putting together a short note on build trace ergonomics…",
    fromName: "Priya Nair",
    fromEmail: "priya@vercel.com",
    fromRole: "DX Engineering Lead",
    timestamp: "10:14 AM",
    unread: false,
    starred: false,
    archived: false,
    isDraft: true,
    labels: ["Referral", "Follow-up"],
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Hi Priya — loved our quick exchange last week. Wanted to share a few notes on cold-start diagnostics and preview build traces ahead of next week.",
    draftBody:
      "Hi Priya,\n\nLoved our quick exchange last week on preview deployment traces. I put together two quick notes on how we cut local cold startup from 11.4s to 1.8s and reduced CI feedback loops by 44%.\n\nHappy to share them ahead of an intro call whenever your week opens up.\n\nBest,\nAlex",
    messages: [],
  },
  {
    id: "thr-snoozed-ramp",
    opportunityId: "opp-ramp",
    opportunityCode: "BC-105",
    company: "Ramp",
    role: "Senior Product Engineer",
    stage: "Interviewing",
    trackKey: "fintech",
    matchScore: 90,
    compRange: "$215k–$240k",
    subject: "Ramp Technical Debrief — Next Steps",
    snippet:
      "Great session with the Core Spend team! We'll circle back Friday morning with panel availability.",
    fromName: "Claire Bennett",
    fromEmail: "claire.bennett@ramp.com",
    fromRole: "Senior Technical Recruiter",
    timestamp: "Yesterday",
    unread: false,
    starred: false,
    archived: false,
    snoozedUntil: "Tomorrow, 9:00 AM",
    labels: ["Interview", "Follow-up"],
    needsReply: false,
    detectedSignal: null,
    suggestedDraft:
      "Hi Claire — checking in ahead of the weekend to see if the panel schedule came together for next week.",
    messages: [
      {
        id: "m-rp-1",
        senderName: "Claire Bennett",
        senderEmail: "claire.bennett@ramp.com",
        senderRole: "Senior Technical Recruiter",
        to: [CANDIDATE_PROFILE.email],
        direction: "inbound",
        timestamp: "Yesterday, 4:18 PM",
        body: "Hi Alex,\n\nGreat session with the Core Spend team! Everyone had strong notes on the billing reconciliation exercise. We'll circle back Friday morning with final panel availability.\n\nBest,\nClaire",
      },
    ],
  },
];
