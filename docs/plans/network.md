# `/network` Implementation Plan — Connections-First Graph, 4-Tier Affinity Engine, Exa & Hunter.io Waterfall

> Aligned with [BagChase Backend Requirements & Architecture](../backend-requirements.md) (Agentic GTM Job-Search CRM).

---

## 1. Goal & Current State

### Goal
Transform `/network` from a hardcoded 15-contact SWE mock graph (wired to fake Unipile & GTM API keys) into a zero-ban-risk, **Connections-First & 4-Tier Affinity Engine** powered by:
1. **Real Base Graph Ingestion**: Official LinkedIn **`Connections.csv`** drag-and-drop import + automated **Gmail correspondent mining** + user's **`profiles.affiliations`** (schools, past employers, cities, communities — e.g., SMU alum/staff).
2. **4-Tier Connection & Affinity Ladder**: Every decision-maker and opportunity is classified into `direct_1st`, `inferred_2nd_bridge`, `shared_affinity`, or `cold` — giving a nonzero warm angle even when no direct mutual contact exists.
3. **Clay-Style Enrichment Waterfall**: On-demand and scheduled **Exa** company/exec research + decision-maker discovery (Target Executive, Chief of Staff, Head of People, Recruiter) → Gmail/contacts cache check → **Hunter.io Email Finder & Verifier** (protecting personal Gmail deliverability).
4. **Seamless Handoff to the Split-Pane Outbound Queue**: Verified contacts and drafted warm-intro / shared-affinity / direct messages flow directly into `/inbox?folder=outbound` (with Edit-to-Learn & Touch 2–3 sequences).

### Current Codebase State (Audited)

| File | Current Implementation & Mocked Behavior |
| :--- | :--- |
| [`app/network/page.tsx`](../../app/network/page.tsx) | Renders `<NetworkWorkspace />` inside `<Suspense fallback={null}>` with no server-side Supabase queries. |
| [`lib/network/data.ts`](../../lib/network/data.ts) | Hardcodes `INITIAL_CONTACTS` (15 SWE contacts across `Anthropic`, `Stripe`, `Linear`, `Vercel`), `TARGET_COMPANIES`, `CANDIDATE_NODE` (Alex Rivera), and `INITIAL_INTEGRATION_SETTINGS` containing **hardcoded fake API keys** (`unipileApiKey: "uni_live_..."`, `gtmApiKey: "gtm_prod_..."`). `getContactEmail()` guesses `first.last@company.com`. `buildOutreachDraft()` builds hardcoded SWE templates labeled `"Unipile · LinkedIn DM"`. Only supports binary `ContactDegree = 1 | 2` and `DataSource = "Unipile" | "GTM API" | "Unipile + GTM"`. |
| [`components/network/network-workspace.tsx`](../../components/network/network-workspace.tsx) | Holds `contacts` and `settings` in React `useState`. Hardcodes `syncedContactsCount = 2358`, `lastSyncedLabel = "4m ago"`, and `handleSyncNow()` (`window.setTimeout(..., 900)` adding `+6`). |
| [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx) | Renders Unipile API key + LinkedIn Account ID inputs and GTM API key input, saving raw keys into client state only. No LinkedIn `Connections.csv` upload dropzone, no Gmail correspondent mining control, no Exa or Hunter.io status/quota. |
| [`components/network/network-toolbar.tsx`](../../components/network/network-toolbar.tsx) | Shows `"Unipile · GTM"` status pill and binary `"1st degree" / "2nd degree"` filter. No `"Enrich Decision Makers"` trigger, no 4-tier connection/affinity filter. |
| [`components/network/relationship-graph.tsx`](../../components/network/relationship-graph.tsx) | 3-column SVG graph (`YOU` → `1ST-DEGREE BRIDGES` → `2ND-DEGREE TARGETS`) using hardcoded `CANDIDATE_NODE`. Cannot represent Tier 3 (`shared_affinity`, e.g., SMU) or Tier 4 (`cold`) targets, and does not cap/window nodes for 2,000+ imported CSV contacts. |
| [`components/network/contact-inspector.tsx`](../../components/network/contact-inspector.tsx) | Shows `1st`/`2nd` degree, `contact.source` (`Unipile + GTM`), relative `lastTouchpoint` string, and `findCanonicalOpportunity()`. No 4-tier affinity badge/reasons, no Hunter.io verification badge, no on-demand **"Find & Verify Email"** button, no **"Enrich Company"** or **"Queue in Outbound"** action. |
| [`components/network/directory-table.tsx`](../../components/network/directory-table.tsx) | Lists contacts in-memory with `Degree` (`1st`/`2nd`) and `Warm path` columns. No Hunter email verification column/pill, no `Shared Affinity` badge, no server pagination for large CSV imports. |
| [`components/network/add-contact-dialog.tsx`](../../components/network/add-contact-dialog.tsx) | Uses module-level `manualContactCounter`, hardcodes `location: "San Francisco, CA"` and `source: "Unipile"`, has no email field or 4-tier selector, and mutates local state only. |
| [`components/network/outreach-dialog.tsx`](../../components/network/outreach-dialog.tsx) | Generates local SWE template text (`"Unipile · LinkedIn DM"`), lets user copy text or open `/inbox?composeTo=`, and toggles local `outreachStatus` on `"Mark Outreach Sent"`. Does not call OpenRouter, does not send via Gmail, and does not feed the Edit-to-Learn loop. |

---

## 2. UI & UX Changes Required

### 2.1 Replace Unipile/GTM Mocks with Real Integrations (`IntegrationsDialog` & `NetworkToolbar`)
1. **Toolbar Status Pill ([`network-toolbar.tsx`](../../components/network/network-toolbar.tsx))**:
   - Replace `"Unipile · GTM"` with a live multi-source indicator: **`Graph Sources`** (or compact dot + `CSV · Gmail · Exa · Hunter`) whose tooltip shows live counts (e.g., `1,420 LinkedIn CSV · 312 Gmail · Hunter 41/50 credits · Last synced 6m ago`).
   - Add an **"Enrich Decision Makers"** button in the toolbar (opens a slim company/opportunity picker popover or immediately enriches the currently filtered company via `POST /api/network/enrich-company`).
   - Replace the binary `DegreeFilter` (`All` / `1st` / `2nd`) with a **4-Tier Connection & Affinity Filter**:
     - `All tiers`
     - `1st-deg` (`direct_1st`)
     - `2nd-deg bridge` (`inferred_2nd_bridge`)
     - `Shared Affinity` (`shared_affinity`)
     - `Cold` (`cold`)
   - Generalize `RoleFilter` (`ROLE_CATEGORIES`) from SWE-only (`Hiring Manager`, `Engineer`, `Recruiter`, `Executive`) to role-agnostic / EA-ready personas: `Target Executive`, `Chief of Staff`, `Hiring Manager`, `Head of People / Recruiter`, `Warm Bridge`, `Peer / Operator`.

2. **Redesigned `IntegrationsDialog` ([`integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx))**:
   Remove fake Unipile/GTM plaintext key inputs and replace with 4 structured cards:
   - **Card 1 — LinkedIn `Connections.csv` Import (Zero Ban Risk)**:
     - Drag-and-drop & file-picker dropzone accepting `.csv` (up to 5 MB).
     - Expandable 3-step export instructions (*LinkedIn → Settings & Privacy → Data Privacy → Get a copy of your data → Connections*).
     - Upload progress + import summary (`1,420 contacts parsed · 1,398 imported · 22 merged · 14 active pipeline matches found`) and last import timestamp.
   - **Card 2 — Gmail Correspondent Mining**:
     - Reflects live `connected_integrations (provider='gmail')` status (with deep-link to reconnect if `reauth_required` or `disconnected`).
     - Toggle: *"Automatically mine Gmail correspondents & CC intros into 1st-degree graph"*.
     - Button: **"Mine Gmail Now"** (`POST /api/network/mine-gmail`).
   - **Card 3 — Exa Research & Affinity Discovery**:
     - Displays active server-key status (or optional encrypted BYOK input showing only `••••1234` `key_last4`, never returning raw keys).
     - Toggles: *"Auto-discover decision-makers for promoted opportunities"* and *"Cross-reference against My Background & Affiliations (e.g., SMU)"* (with link to `/config` to edit `profiles.affiliations`).
   - **Card 4 — Hunter.io Email Finder & Verifier**:
     - Displays connected status + live remaining monthly search/verification credits (or optional encrypted BYOK key).
     - Toggle: *"Auto-verify decision-maker emails before adding to Outbound Queue"*.
     - Read-only safety badge: *"Blocked: `invalid` & `bounced` addresses cannot be auto-sent."*

### 2.2 4-Tier Connection & Affinity Badges Across Graph, Directory & Inspector
Create a shared badge component (`components/network/connection-tier-badge.tsx`) used consistently in `ContactInspector`, `DirectoryTable`, and `RelationshipGraph`:
- **`direct_1st`** → **`1st-deg`** (emerald pill; shows CSV/Gmail source + recency strength)
- **`inferred_2nd_bridge`** → **`2nd-deg bridge`** (blue/primary pill; shows `via <Bridge Name>` + shared past employer/org evidence)
- **`shared_affinity`** → **`Shared Affinity: <Label>`** (e.g., **`Shared Affinity: SMU`** in amber/violet; displays `affinity_reasons` items such as *"SMU alum"* or *"Worked at SMU"* + `affinity_score`)
- **`cold`** → **`Cold`** (neutral muted pill; surfaces Exa company/exec research hooks instead of empty bridge copy)

### 2.3 Hunter.io Verification Badges & On-Demand Actions
Create `components/network/email-verification-badge.tsx` showing:
- `valid` → green check **`Verified (96%)`**
- `accept_all` → amber dot **`Accept-All`** (caution tooltip)
- `unverified` → muted **`Unverified`**
- `invalid` → red **`Invalid`** (send blocked)
- `bounced` → red **`Bounced`** (sequence stopped)

Wire two explicit on-demand actions:
1. **`ContactInspector` ([`contact-inspector.tsx`](../../components/network/contact-inspector.tsx))**:
   - Display `contact.email` + `EmailVerificationBadge` + copy button.
   - Add **"Find & Verify Email"** button (when email is missing or `unverified` / stale >30d) calling `POST /api/network/contacts/[id]/verify-email` with loading spinner and instant state update.
   - Display **Shared Affinities** block (`contact.affinityReasons[]`) and **Exa Signals** block (`contact.signals[]`).
   - Add **"Queue in Outbound"** primary action (creates/opens `draft_ready` item in `/inbox?folder=outbound&outbound=<id>`) alongside **"Draft Quick Message"** (`OutreachDialog`).
   - Replace hardcoded `CANDIDATE_NODE` with live `profiles` (`full_name`, initials) and link `Target` directly to `contact.opportunityId` (`bagchaseHref.pipeline(contact.opportunityId)`).
2. **`DirectoryTable` ([`directory-table.tsx`](../../components/network/directory-table.tsx))**:
   - Replace `Degree` column with **`Tier / Affinity`** (`ConnectionTierBadge`), add **`Email`** column (`EmailVerificationBadge` + hover quick-verify trigger), and add server-side pagination + sort controls so 2,000+ imported LinkedIn connections scroll effortlessly.

### 2.4 Graph Scaling & Shared-Affinity Edges (`RelationshipGraph`)
Update [`relationship-graph.tsx`](../../components/network/relationship-graph.tsx):
- Support all 4 tiers visually:
  - Tier 1 (`direct_1st`): `You` → `Contact` (solid primary edge).
  - Tier 2 (`inferred_2nd_bridge`): `You` → `1st-deg Bridge` → `Target` (solid two-hop path).
  - Tier 3 (`shared_affinity`): `You` → `Affinity Pill (e.g., SMU)` → `Target` (dashed warm-amber curve so shared-affinity decision-makers appear natively in the graph even without a 1st-degree human bridge).
  - Tier 4 (`cold`): Shown in the target column with muted stroke and Exa hook indicator when filtered to a company.
- **Large-Graph Windowing**: When `contacts.length > 40` (normal after `Connections.csv` import), default the Graph canvas to contacts linked to **active pipeline opportunities** (or the currently selected company filter, capped at top 25 bridges + 25 targets by strength/affinity) with a quiet notice banner: *"Showing 28 pipeline-relevant contacts in Graph · View all 1,420 in Directory"*.

### 2.5 Upgrade `OutreachDialog` & `AddContactDialog`
- **[`outreach-dialog.tsx`](../../components/network/outreach-dialog.tsx)**:
  - Replace hardcoded `buildOutreachDraft()` with `POST /api/network/outreach/draft` (OpenRouter `balanced` conditioned on `agent_memory_rules (category='outbound_voice')`, top-3 `pgvector` sent emails, Exa hooks, and 4-tier affinity opener).
  - Show both the **Email Draft** (with verified recipient badge) and a collapsible **Companion LinkedIn DM** copy box.
  - Actions: **"Open in Split-Pane Outbound Queue"** (enqueues `draft_ready` and navigates to `/inbox?folder=outbound&outbound=<id>`), **"Send Now via Gmail"** (if `gmail.send` connected & email not invalid; triggers Edit-to-Learn), or **"Copy LinkedIn DM & Mark Sent"**.
- **[`add-contact-dialog.tsx`](../../components/network/add-contact-dialog.tsx)**:
  - Add optional **Email**, **LinkedIn URL**, **Connection Tier** (`direct_1st`, `inferred_2nd_bridge`, `shared_affinity`, `cold`), **Shared Affinity Note** (e.g., `"SMU alum"`), and **Linked Opportunity** selector (from live `opportunities`). Persist via `POST /api/network/contacts` and offer an optional checkbox *"Verify email with Hunter.io on save"*.

---

## 3. Database Tables, Columns & RLS

All user-owned tables enforce `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE` and RLS `USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)`. Shared cache table `company_profiles` is readable by authenticated users and written by server routes (`service_role`).

### 3.1 `contacts` & `contact_relationships`

```sql
CREATE TABLE contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  initials text NOT NULL,
  title text NOT NULL DEFAULT '',
  company text NOT NULL DEFAULT '',
  company_domain text,                   -- Normalized domain e.g. 'acme.com' for fast SQL joins
  target_company text,
  bridged_companies text[] NOT NULL DEFAULT '{}',
  location text NOT NULL DEFAULT '',
  -- 4-Tier Connection & Affinity Engine
  connection_tier text NOT NULL DEFAULT 'cold' CHECK (
    connection_tier IN ('direct_1st', 'inferred_2nd_bridge', 'shared_affinity', 'cold')
  ),
  affinity_score smallint NOT NULL DEFAULT 0 CHECK (affinity_score BETWEEN 0 AND 100),
  affinity_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- e.g. [{ "kind": "school", "label": "SMU alum", "detail": "Both attended Southern Methodist University" }]
  role_category text NOT NULL DEFAULT 'Peer / Operator',
  persona text CHECK (
    persona IN ('target_exec', 'chief_of_staff', 'hiring_manager', 'recruiter', 'warm_bridge', 'peer')
  ),
  strength smallint NOT NULL DEFAULT 50 CHECK (strength BETWEEN 0 AND 100),
  response_likelihood_label text,
  shared_context text NOT NULL DEFAULT '',
  mutual_count int NOT NULL DEFAULT 0,
  target_role text NOT NULL DEFAULT '',
  opportunity_id uuid REFERENCES opportunities(id) ON DELETE SET NULL,
  outreach_status text NOT NULL DEFAULT 'Not Contacted' CHECK (
    outreach_status IN ('Not Contacted', 'Draft Ready', 'Sequenced', 'Intro Requested', 'Replied', 'Bounced')
  ),
  last_touchpoint_label text,
  last_touchpoint_at timestamptz,
  -- Identity & Hunter.io Verification
  linkedin_handle text,
  linkedin_url text,
  email text,
  email_verification_status text NOT NULL DEFAULT 'unverified' CHECK (
    email_verification_status IN ('unverified', 'valid', 'accept_all', 'invalid', 'bounced')
  ),
  hunter_confidence smallint CHECK (hunter_confidence BETWEEN 0 AND 100),
  hunter_verified_at timestamptz,
  -- Provenance & Enrichment
  source text NOT NULL DEFAULT 'manual' CHECK (
    source IN ('gmail', 'exa', 'hunter', 'linkedin_csv', 'manual')
  ),
  sources text[] NOT NULL DEFAULT '{}',  -- Tracks multi-source merges e.g. ['linkedin_csv', 'gmail', 'hunter']
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  exa_enrichment jsonb,                  -- Raw career history, education, public bio snippets
  preferred_bridge_id uuid REFERENCES contacts(id) ON DELETE SET NULL,
  connected_on date,                     -- Parsed from LinkedIn Connections.csv 'Connected On'
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Deduplication & Search Indexes
CREATE UNIQUE INDEX idx_contacts_user_linkedin
  ON contacts (user_id, lower(linkedin_url)) WHERE linkedin_url IS NOT NULL AND linkedin_url <> '';
CREATE UNIQUE INDEX idx_contacts_user_email
  ON contacts (user_id, lower(email)) WHERE email IS NOT NULL AND email <> '';
CREATE INDEX idx_contacts_user_company_domain ON contacts (user_id, company_domain);
CREATE INDEX idx_contacts_user_tier ON contacts (user_id, connection_tier, strength DESC);
CREATE INDEX idx_contacts_user_opportunity ON contacts (user_id, opportunity_id) WHERE opportunity_id IS NOT NULL;
CREATE INDEX idx_contacts_trgm_name ON contacts USING gin (name gin_trgm_ops);
CREATE INDEX idx_contacts_trgm_company ON contacts USING gin (company gin_trgm_ops);

CREATE TABLE contact_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bridge_contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  target_contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  weight smallint NOT NULL DEFAULT 70 CHECK (weight BETWEEN 0 AND 100),
  relation_label text NOT NULL,          -- e.g. "Both worked at Stripe (2021–2023)" or "CC'd on Gmail thread"
  source text NOT NULL CHECK (source IN ('gmail_cc', 'exa_overlap', 'linkedin_csv', 'manual')),
  confidence smallint NOT NULL DEFAULT 75 CHECK (confidence BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, bridge_contact_id, target_contact_id),
  CHECK (bridge_contact_id <> target_contact_id)
);
CREATE INDEX idx_contact_rel_target ON contact_relationships (user_id, target_contact_id);
CREATE INDEX idx_contact_rel_bridge ON contact_relationships (user_id, bridge_contact_id);
```

### 3.2 Shared Company Research Cache & Opportunity Links

```sql
-- Shared Exa research cache (7–14 day TTL). Readable by authenticated users, written via service_role.
CREATE TABLE company_profiles (
  company_domain text PRIMARY KEY,
  company_name text NOT NULL,
  company_stage text,
  summary text,
  recent_signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  outreach_hooks jsonb NOT NULL DEFAULT '[]'::jsonb,
  exa_raw jsonb,
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE company_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users read company profiles" ON company_profiles
  FOR SELECT TO authenticated USING (true);

CREATE TABLE opportunity_contacts (
  opportunity_id uuid NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  persona text CHECK (persona IN ('target_exec', 'chief_of_staff', 'hiring_manager', 'recruiter', 'warm_bridge', 'peer')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (opportunity_id, contact_id)
);
```

### 3.3 Shared Tables Referenced by `/network`
- **`profiles.affiliations jsonb`**:
  ```json
  {
    "schools": [{ "name": "Southern Methodist University", "aliases": ["SMU", "SMU Cox", "Mustangs"], "years": "2014-2018" }],
    "pastEmployers": [{ "name": "Southern Methodist University", "aliases": ["SMU"], "role": "Executive Coordinator", "years": "2018-2021" }],
    "cities": ["Dallas, TX", "Austin, TX"],
    "communities": ["Chief of Staff Network"]
  }
  ```
- **`connected_integrations` & `integration_secrets`** (defined in [`inbox.md`](./inbox.md)): tracks `linkedin_csv`, `gmail`, `exa_network`, `hunter`, and optional v2 `unipile` (keeping schema extensible without exposing Unipile in primary v1 UI).
- **`outreach_sequences`, `sequence_enrollments`, `outreach_messages`** (defined in [`inbox.md`](./inbox.md)): synced bidirectionally with `contacts.outreach_status` and `last_touchpoint_at`.

---

## 4. API Routes, Server Actions & Cron Jobs

### 4.1 LinkedIn `Connections.csv` Import & Gmail Mining

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/network/import-linkedin-csv` | `POST` | Accepts `multipart/form-data` CSV upload (max 5 MB). 1. Stores raw file in private `document-uploads/${userId}/linkedin/connections-${timestamp}.csv`. 2. Strips LinkedIn's standard 3-line `"Notes: When exporting your connection data..."` preamble before locating the header row (`First Name,Last Name,URL,Email Address,Company,Position,Connected On`). 3. Parses rows safely (RFC 4180 CSV parser), normalizes `linkedin_url` and `company_domain` (via clean domain heuristic / `company_ats_sources` match), computes initials and base strength (recency-weighted from `Connected On`). 4. Bulk-upserts into `contacts` with `connection_tier = 'direct_1st'`, `source = 'linkedin_csv'`, merging without clobbering existing verified emails or outreach status. 5. Cross-references imported `company` / `company_domain` against active `opportunities` and `discovered_jobs`, updating `best_connection_tier`, `connection_summary`, and `conversion_score`. 6. Updates `connected_integrations (provider='linkedin_csv', status='connected', last_synced_at=now(), config={ totalRows, importedCount, matchedOpportunities })`. |
| `/api/network/mine-gmail` | `POST` | Scans user's synced `email_messages` (excluding automated `noreply@` / `mailer-daemon@` / ATS notification addresses). Computes recency + bidirectional reply frequency `strength (0–100)` per external email address, upserts into `contacts (connection_tier = 'direct_1st', source = 'gmail', email_verification_status = 'valid')`, detects multi-party CC/intro threads to insert `contact_relationships (source = 'gmail_cc')`, and refreshes opportunity connection tiers. |

### 4.2 Clay-Style Exa Decision-Maker Discovery + 4-Tier Affinity + Hunter.io Waterfall

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/network/enrich-company` | `POST` | Payload: `{ company, companyDomain?, opportunityId?, targetRole?, maxContacts?: 3 }`. Runs the complete **Clay-Style Waterfall**: 1. **Company Research Cache**: Look up `company_profiles` by `company_domain`; if missing or `refreshed_at < now() - interval '10 days'`, query Exa `/search` + `/contents` for recent company news, funding, exec moves, and extract 2–3 grounded `outreach_hooks` via OpenRouter `fast`. 2. **Existing 1st-Degree Check (Free)**: Query `contacts WHERE user_id = $1 AND connection_tier = 'direct_1st' AND (company_domain = $2 OR lower(company) = lower($3))`. 3. **Exa Decision-Maker Discovery**: Query Exa `/search` (`includeDomains: ["linkedin.com/in"]` + company site) targeting persona hierarchy for the role (for EA roles: **Target Executive / CEO / COO / Founder**, **Chief of Staff / VP Operations**, **Head of People / Recruiter**). Fetch public profile highlights via `/contents`. 4. **4-Tier Connection & Affinity Matching**: Pass candidate decision-maker profiles + user's `profiles.affiliations` + user's 1st-degree contacts' companies/titles to a deterministic matcher + OpenRouter `fast` structured extractor: - If matched to existing 1st-degree contact → `direct_1st`. - Else if past employer/org overlaps with a 1st-degree contact → `inferred_2nd_bridge` + upsert `contact_relationships (source = 'exa_overlap')`. - Else if school, past employer, city, or community matches `profiles.affiliations` (e.g., **SMU** alum or former staff) → `shared_affinity` with structured `affinity_reasons` and `affinity_score` (45–85). - Else → `cold` with Exa research signals. 5. **Email Resolution & Hunter.io Waterfall**: For each selected decision-maker (up to `maxContacts`): check existing `contacts`/Gmail first → if missing, call **Hunter.io Email Finder** (`GET https://api.hunter.io/v2/email-finder?domain=...&first_name=...&last_name=...`) → call **Hunter.io Email Verifier** (`GET https://api.hunter.io/v2/email-verifier?email=...`) → store `email`, `email_verification_status` (`valid` / `accept_all` / `invalid`), `hunter_confidence`, `hunter_verified_at`. 6. Upsert `contacts` + `opportunity_contacts`, recompute `opportunities.best_connection_tier`, `connection_summary`, `conversion_score`, `priority_score`, and `enrichment_status = 'done'`. |
| `/api/network/contacts/[id]/verify-email` | `POST` | On-demand single-contact **Find & Verify Email** trigger. Skips Hunter API if `hunter_verified_at` is <30 days old unless `{ force: true }` is passed. Resolves domain from `contact.company_domain` or `opportunities.company_domain`, runs Hunter Email Finder (if `email` empty) + Email Verifier, updates `contacts`, and returns `{ email, emailVerificationStatus, hunterConfidence, cached }`. |

### 4.3 Contacts CRUD, Integrations & Outreach Bridge

| Route | Method | Behavior |
| :--- | :--- | :--- |
| `/api/network/contacts` | `GET` / `POST` | `GET`: Supports `q` (`pg_trgm`), `company`, `tier` (`direct_1st | inferred_2nd_bridge | shared_affinity | cold`), `role`, `verificationStatus`, `opportunityId`, `view` (`graph` returns focused subgraph + edges; `directory` returns paginated rows with total count). `POST`: Creates manual contact (validates with Zod), links optional bridge in `contact_relationships`, optionally runs Hunter verification. |
| `/api/network/contacts/[id]` | `PATCH` / `DELETE` | Updates `outreach_status`, `preferred_bridge_id`, `opportunity_id`, `shared_context`, `affinity_reasons`, or deletes contact. |
| `/api/network/integrations` | `GET` / `PATCH` | `GET`: Returns sanitized integration statuses (`linkedin_csv` stats, `gmail` status, `exa_network` status + `key_last4`, `hunter` status + cached monthly quota from Hunter `/v2/account` + `key_last4`). Never returns plaintext secrets. `PATCH`: Saves toggles (`autoDiscoverWarmPaths`, `enrichOrgCharts`, `syncCadence`) and optionally encrypts user-supplied BYOK keys into `integration_secrets`. |
| `/api/network/outreach/draft` | `POST` | Generates tailored email + companion LinkedIn DM for `(contactId, bridgeId?, mode, opportunityId?)` via OpenRouter **`balanced`**, injecting `agent_memory_rules (category='outbound_voice')`, top-3 `pgvector` sent emails, Exa hooks, and the contact's exact 4-tier angle (1st-deg referral, 2nd-deg double opt-in intro, SMU shared-affinity opener, or crisp cold hook). |
| `/api/network/outreach/queue` | `POST` | Persists the generated/edited draft into `outreach_messages (status = 'draft_ready')` + `sequence_enrollments (status = 'draft_ready')` so it appears immediately in `/inbox?folder=outbound`, or marks a copied LinkedIn DM as sent and logs `opportunity_activities`. |

### 4.4 Cron Jobs Touching `/network`

| Route | Schedule | Responsibility for `/network` |
| :--- | :--- | :--- |
| `/api/cron/prepare-outbound` | `20 */6 * * *` | Automatically invokes the exact `enrichCompanyDecisionMakers()` waterfall (Exa company hooks → Exa decision-makers → 4-tier affinity matching → Hunter.io Finder & Verifier) for newly promoted or top-priority opportunities, then pre-drafts Touch 1–3 + companion LinkedIn DM into `/inbox?folder=outbound`. |
| `/api/cron/gmail-sync` | `*/5 * * * *` | Incrementally mines newly synced Gmail correspondents into `contacts (source='gmail', connection_tier='direct_1st')` and updates `contacts.outreach_status` to `'Replied'` or `'Bounced'` (+ `email_verification_status = 'bounced'`) on inbound replies/bounces. |
| `/api/cron/discover-jobs` | `0 */6 * * *` | Cross-references every newly discovered job's `company_domain` against `contacts` (`direct_1st`, `inferred_2nd_bridge`) and `profiles.affiliations` so `discovered_jobs.best_connection_tier` and `conversion_score` reflect her real network before she even promotes a job. |

---

## 5. Next.js 16 Compatibility & Security

1. **Next.js 16 `cacheComponents: true` + `partialPrefetching: true`** ([`next.config.ts`](../../next.config.ts)):
   - Keep `app/network/page.tsx` wrapping an async Server Component (`NetworkServerLoader`) inside `<Suspense fallback={<NetworkSkeleton />}>` so `cookies()` / `@supabase/ssr` reads are cleanly isolated from static shell prerendering.
   - Never cache user contacts or `integration_secrets` in shared `"use cache"`. Shared `company_profiles` cache reads can use standard Postgres TTL (`refreshed_at`) or `"use cache"` keyed purely by `company_domain` (zero user PII).
2. **Zero Client Exposure of API Keys**:
   - Delete `unipileApiKey` and `gtmApiKey` from [`lib/network/data.ts`](../../lib/network/data.ts) and client state immediately.
   - Default to server-only env vars (`EXA_API_KEY`, `HUNTER_API_KEY`). If optional user BYOK keys are supported in `IntegrationsDialog`, submit them write-only over HTTPS to `PATCH /api/network/integrations`, encrypt with AES-256-GCM into server-only `integration_secrets` (zero client RLS), and return only `key_last4`.
3. **LinkedIn `Connections.csv` Upload Security & Reliability**:
   - Enforce max upload size (`5 MB`), `.csv` MIME/extension validation, and server-side streaming parse (`papaparse` or strict RFC 4180 parser) with explicit handling of LinkedIn's 3-line preamble and UTF-8 BOM (`\uFEFF`).
   - Store raw uploads in private user-scoped `document-uploads` bucket with RLS (`(storage.foldername(name))[1] = auth.uid()::text`).
   - Sanitize fields against CSV formula injection if contacts are ever re-exported.
   - Batch upserts in chunks of 250 rows so importing 3,000+ connections finishes well inside Vercel's function timeout.
4. **OpenRouter ZDR & Credit Protection**:
   - Pass `provider: { data_collection: "deny" }` on any OpenRouter call that includes Gmail-mined correspondent context.
   - Protect Exa & Hunter.io quotas with:
     - 7–14 day `company_profiles` cache TTL.
     - 30-day `hunter_verified_at` cache TTL + Gmail/existing `contacts` free lookup first.
     - Per-user daily cap on automated enrichment inside `/api/cron/prepare-outbound` and rate limit on manual `/api/network/enrich-company`.
5. **Graph Performance at Scale**:
   - After importing 1,000–5,000 LinkedIn connections, rendering every node in an SVG causes layout bloat. `GET /api/network/contacts?view=graph` defaults to pipeline-matched companies (max 50 visible nodes), while `DirectoryTable` uses server-side pagination (`50/page`) backed by `pg_trgm` GIN indexes on `contacts.name` and `contacts.company`.

---

## 6. Exact Files to Create / Modify

### Files to Create
- **Migrations & SQL**:
  - `supabase/migrations/20260101000011_network_and_affinities.sql` — `contacts`, `contact_relationships`, `company_profiles`, `opportunity_contacts`, `pg_trgm` & dedupe unique indexes, and RLS policies.
- **Server Libraries**:
  - `lib/network/linkedin-csv.ts` — LinkedIn `Connections.csv` preamble stripper, RFC 4180 parser, domain normalizer, and chunked upsert + opportunity cross-referencer.
  - `lib/network/gmail-miner.ts` — Mines synced `email_messages` for 1st-degree contacts, recency/frequency strength scores, and `gmail_cc` bridge edges.
  - `lib/network/affinity-engine.ts` — 4-tier Connection & Affinity classifier (`direct_1st`, `inferred_2nd_bridge`, `shared_affinity`, `cold`) combining SQL matching against 1st-degree contacts with OpenRouter `fast` matching against `profiles.affiliations`.
  - `lib/network/exa-enrichment.ts` — Exa `/search` + `/contents` company research cache (`company_profiles`) and role-aware decision-maker discovery.
  - `lib/network/hunter.ts` — Hunter.io v2 client (`email-finder`, `email-verifier`, `account` quota check) with 30-day cache and Gmail-first waterfall.
  - `lib/network/enrich-pipeline.ts` — Shared Clay-style orchestrator called by both `/api/network/enrich-company` and `/api/cron/prepare-outbound`.
  - `lib/network/queries.ts` — Server-side Supabase loaders for initial `/network` render (subgraph, paginated directory, company list, integration health, user profile node).
  - `lib/network/types.ts` — Real types replacing mock-only Unipile/GTM unions (`ConnectionTier`, `AffinityReason`, `EmailVerificationStatus`, `NetworkIntegrationHealth`).
- **API Routes**:
  - `app/api/network/contacts/route.ts` (`GET`, `POST`)
  - `app/api/network/contacts/[id]/route.ts` (`PATCH`, `DELETE`)
  - `app/api/network/contacts/[id]/verify-email/route.ts` (`POST`)
  - `app/api/network/import-linkedin-csv/route.ts` (`POST`)
  - `app/api/network/mine-gmail/route.ts` (`POST`)
  - `app/api/network/enrich-company/route.ts` (`POST`)
  - `app/api/network/integrations/route.ts` (`GET`, `PATCH`)
  - `app/api/network/outreach/draft/route.ts` (`POST`)
  - `app/api/network/outreach/queue/route.ts` (`POST`)
- **UI Components**:
  - `components/network/connection-tier-badge.tsx` — 4-tier badge (`1st-deg`, `2nd-deg bridge`, `Shared Affinity: <label>`, `Cold`).
  - `components/network/email-verification-badge.tsx` — Hunter.io status pill (`Verified`, `Accept-All`, `Unverified`, `Invalid`, `Bounced`).
  - `components/network/linkedin-csv-dropzone.tsx` — Drag-and-drop CSV importer with LinkedIn export instructions & import summary.
  - `components/network/enrich-company-popover.tsx` — Toolbar trigger to run Exa + Affinity + Hunter enrichment for any target company or active opportunity.
  - `components/network/network-skeleton.tsx` — `<Suspense>` loading shell for `/network`.

### Files to Modify
- [`app/network/page.tsx`](../../app/network/page.tsx) — Load initial contacts, graph edges, companies, user profile node, and sanitized integration status inside `<Suspense fallback={<NetworkSkeleton />}>`.
- [`components/network/network-workspace.tsx`](../../components/network/network-workspace.tsx) — Remove `INITIAL_CONTACTS`, `INITIAL_INTEGRATION_SETTINGS`, hardcoded `2358` count, and fake `setTimeout` sync; wire server-backed filtering, pagination, real sync/mine trigger, on-demand Hunter verification, and company enrichment.
- [`components/network/integrations-dialog.tsx`](../../components/network/integrations-dialog.tsx) — Replace Unipile/GTM raw API key inputs with LinkedIn `Connections.csv` dropzone, Gmail correspondent mining, Exa status/toggles, and Hunter.io status/quota.
- [`components/network/network-toolbar.tsx`](../../components/network/network-toolbar.tsx) — Replace `"Unipile · GTM"` pill with real sources status, upgrade `DegreeFilter` to 4-tier `TierFilter`, generalize `RoleFilter`, and add **"Enrich Decision Makers"** button.
- [`components/network/relationship-graph.tsx`](../../components/network/relationship-graph.tsx) — Render real `profiles` user node, add Tier 3 `Shared Affinity` dashed edges with affinity pill (e.g., `SMU`), support 4-tier node badges, and enforce pipeline-focused node windowing for large CSV imports.
- [`components/network/contact-inspector.tsx`](../../components/network/contact-inspector.tsx) — Add `ConnectionTierBadge`, `EmailVerificationBadge`, **"Find & Verify Email"** button, `affinity_reasons` display, Exa signals, UTC `last_touchpoint_at` formatting, and **"Queue in Outbound"** CTA.
- [`components/network/directory-table.tsx`](../../components/network/directory-table.tsx) — Add `ConnectionTierBadge`, `EmailVerificationBadge` + quick-verify action, and pagination bar for large imported directories.
- [`components/network/add-contact-dialog.tsx`](../../components/network/add-contact-dialog.tsx) — Persist via `POST /api/network/contacts`, add email, 4-tier selector, shared-affinity note, opportunity link, and optional Hunter verification.
- [`components/network/outreach-dialog.tsx`](../../components/network/outreach-dialog.tsx) — Replace local `buildOutreachDraft()` with OpenRouter `/api/network/outreach/draft`, add Companion LinkedIn DM box, and add **"Open in Outbound Queue"** + **"Send via Gmail"** actions.
- [`lib/network/data.ts`](../../lib/network/data.ts) — Remove fake Unipile/GTM keys, Alex Rivera mocks, and `getContactEmail()` guesser; retain only pure graph layout / warm-path helper functions migrated to the 4-tier types.

---

## 7. Verification Checklist

- [ ] **LinkedIn `Connections.csv` Import**: Upload a real LinkedIn export (including the 3-line header preamble and UTF-8 BOM) via `IntegrationsDialog` → verify rows upsert idempotently into `contacts` (`connection_tier = 'direct_1st'`, `source = 'linkedin_csv'`), raw file is stored in private `document-uploads`, re-uploading the same CSV produces 0 duplicates, and matching active opportunities immediately update `best_connection_tier = 'direct_1st'`.
- [ ] **Gmail Correspondent Mining**: Run `POST /api/network/mine-gmail` on a synced mailbox → verify real human correspondents upsert as `direct_1st` (`source = 'gmail'`) with computed `strength` (0–100), automated `noreply@` senders are excluded, and CC threads create `contact_relationships` edges.
- [ ] **4-Tier Affinity Engine (SMU Test Case)**: Add `SMU` (`Southern Methodist University`) to `profiles.affiliations`, run **"Enrich Decision Makers"** on a company with an SMU alum executive → verify the contact is classified as `shared_affinity`, `affinity_reasons` contains the SMU match, **`Shared Affinity: SMU`** badge renders in `ContactInspector` & `DirectoryTable`, and a dashed affinity edge renders in `RelationshipGraph`.
- [ ] **Hunter.io Waterfall & Credit Caching**: Click **"Find & Verify Email"** on an unverified contact → verify Gmail/existing contacts check runs first, then Hunter Email Finder + Verifier populates `email`, `email_verification_status`, and `hunter_confidence`; clicking again within 30 days returns cached result without calling Hunter; `invalid` addresses show red badge and block outbound sends.
- [ ] **Zero Secret Leakage**: Inspect network responses from `/api/network/integrations` and client bundles for `/network` → confirm zero `EXA_API_KEY`, `HUNTER_API_KEY`, or fake `uni_live_` / `gtm_prod_` strings exist client-side.
- [ ] **Handoff to Split-Pane Outbound Queue**: From `ContactInspector` or `OutreachDialog`, click **"Queue in Outbound"** → verify `outreach_messages (status='draft_ready')` is created and `/inbox?folder=outbound` opens directly to that contact's Dossier + Editable Draft.
- [ ] **Large-Graph & Next.js 16 Build**: Seed 2,000+ contacts → verify `DirectoryTable` paginates smoothly and `RelationshipGraph` windows cleanly to pipeline-relevant contacts. Run `npm run build` with `cacheComponents: true` + `partialPrefetching: true` and verify zero `<Suspense>` / dynamic-data errors on `/network`.
