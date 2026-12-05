# BagChase — Product Requirements Document

## Overview

**BagChase** is an **agentic CRM for a personal job search**, built to help a friend discover roles, tailor applications, leverage their network, and manage their end-to-end job search pipeline.

---

## Core Functional Requirements

### 1. Job Discovery, Enrichment & Filtering
- **Remote Status & Location Extraction**: Automatically pull and normalize remote work status (e.g., Remote, Hybrid, On-site) and location data for job listings.
- **Location & Remote Filtering**: Filter jobs by remote status and geographic location.
- **Salary Filtering**: Extract/capture compensation details and filter jobs by salary range.

### 2. Match Scoring & Candidate Context
- **User Context Library**: Allow the user to store resumes along with additional personal context (experience highlights, preferences, skills, dealbreakers, career goals, notes).
- **Job Match Score**: Compute an AI-assisted match score for each role based on the user's resume(s) and added context, highlighting strengths and gaps.

### 3. Resume Strategy & Tailoring
- **Resume Selection**: Recommend which existing resume variant is the best fit for a given job.
- **Targeted Tweak Suggestions**: Recommend specific edits/adjustments to better align a resume with a role's requirements.
- **Tailored Resume Generation**: Generate and save new resume versions incorporating selected tweaks.

### 4. Cover Letter Generation & Style Mirroring
- **Template & Example-Based Generation**: Generate cover letters grounded in user-uploaded templates and past cover letter examples.
- **Prose Style Mirroring**: Analyze the user's writing samples so generated cover letters (and other written outreach) mirror their authentic tone, cadence, and phrasing.

### 5. LinkedIn & Relationship Intelligence
- **Connected & Related People**: Surface relevant LinkedIn connections and related contacts at target companies or in relevant teams/roles.
- **Relationship Graph & Warm Paths**: Map and visualize LinkedIn relationship graphs/paths to identify warm introduction routes.
- **Unipile / GTM API Integration**: Integrate with Unipile and/or GTM APIs to retrieve LinkedIn network, profile, and relationship data (and support outreach workflows as needed).

### 6. Agentic CRM & Pipeline Management
- **Progress Tracker (Kanban)**: Visual Kanban board to track opportunities across job search stages (e.g., Saved, Applied, Outreach, Interviewing, Offer, Closed).
- **Follow-Up Reminders**: Automated and manual reminders to follow up on applications, recruiter threads, referrals, and networking messages.
- **Goal Builder**: Tool to define structured job search goals (e.g., weekly applications, networking outreach targets, target roles/companies) and track progress against them.
- **KPI Dashboard**: Dashboard summarizing key job search metrics (application volume, response rates, interview conversion funnel, follow-up adherence, goal attainment).

### 7. Gmail Integration
- **Email Sync & Tracking**: Connect to Gmail to associate recruiter/company email threads with job cards in the CRM, detect status updates, and assist with follow-up reminders and outreach.

---

## Open Questions to Clarify Before Implementation

- **Job Sources**: Where will jobs be pulled from (manual URL paste/scraping, specific job boards/APIs, email alerts, or browser extension)?
- **Resume Output Format**: Should generated resumes export as PDF, DOCX, Markdown, or LaTeX (or a structured in-app editor with PDF export)?
- **Gmail Permissions Scope**: Read-only sync for tracking/reminders, draft creation, or full send capability?
- **Unipile vs. GTM API**: Which specific endpoints/capabilities from Unipile and GTM API are planned for v1?
- **Agentic Autonomy Level**: Which actions should the agent take automatically vs. propose for human-in-the-loop approval (e.g., moving Kanban cards, drafting follow-ups, generating tailored resumes)?
- **Single-User vs. Multi-User**: Built strictly for one user initially, or designed with multi-user auth from the start?

---

## Autopilot Jobs Inbox & Agent Memory (Backend Architecture Requirements)

The core vision for `/jobs` is **job search on autopilot**: the user provides full context once (resumes, preferences, dealbreakers, career goals), and the agent continuously discovers, evaluates, and surfaces high-signal opportunities into a clean inbox.

### Scheduled Discovery & Scoring Cron
- **Cron Worker**: A scheduled background job (configurable cadence, e.g., every 6 hours / daily) searches configured job sources (ATS boards like Greenhouse/Ashby/Lever, job APIs, company career pages) using the user's stored Candidate Context and Agent Memory.
- **Deduplication & Enrichment**: Normalize and deduplicate listings by canonical URL/company+title, extract structured fields (remote status, location, salary range, role requirements), and cross-reference available warm LinkedIn paths and best-fit resume variants.
- **Threshold Gating**: Score every discovered role (`0–100`) with a structured rationale (key strengths, gaps, compensation/remote fit). Only jobs scoring at or above the user's configured **Match Score Threshold** (e.g., `>= 80%`) are inserted into the user's **Jobs Inbox**.

### Jobs Inbox & Pipeline Promotion
- **Inbox State Model**: Each discovered job record stores status (`inbox`, `pipeline`, `dismissed`), match score, agent rationale, score breakdown, recommended resume variant, and discovery metadata.
- **One-Click Pipeline Promotion**: Clicking the `+` action on a job row (or inside the swipe-up drawer) promotes the role into the Pipeline Kanban board (creating a linked pipeline card in the initial stage) while keeping full job details and agent rationale attached.

### Agent Feedback & Persistent Memory Loop
- **Feedback Capture**: From the job swipe-up drawer, the user can rate a surfaced job (`Good Match` / `Not a Fit`), tag structured reasons (e.g., comp too low, wrong domain, ideal stack, location mismatch), and write free-text notes.
- **Memory Extraction & Storage**: Submitted feedback is distilled into structured **Agent Memory** entries (positive signals, negative constraints, soft preferences, company/industry exclusions) stored alongside timestamps and source job references.
- **Continuous Improvement**: Subsequent cron discovery queries and LLM scoring prompts retrieve active Agent Memory entries so future match scores, filtering, and rationales adapt automatically to the user's evolving taste.

