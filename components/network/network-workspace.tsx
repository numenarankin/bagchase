"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useReducedMotion } from "framer-motion";
import { AlertCircle, CheckCircle, XClose } from "@untitledui/icons";
import { AddContactDialog } from "@/components/network/add-contact-dialog";
import { ContactInspector } from "@/components/network/contact-inspector";
import { DirectoryTable } from "@/components/network/directory-table";
import { IntegrationsDialog } from "@/components/network/integrations-dialog";
import type { CsvImportSummary } from "@/components/network/linkedin-csv-dropzone";
import {
  NetworkToolbar,
  type NetworkFilters,
  type NetworkViewMode,
} from "@/components/network/network-toolbar";
import { OutreachDialog } from "@/components/network/outreach-dialog";
import { RelationshipGraph } from "@/components/network/relationship-graph";
import { Button } from "@/components/ui/button";
import {
  buildGraphEdges,
  resolveWarmPath,
  type ContactRelationshipEdge,
  type NetworkContact,
  type NetworkIntegrationHealth,
  type NetworkWorkspaceInitialData,
  type OutreachMode,
  type OutreachStatus,
} from "@/lib/network/data";

const DEFAULT_FILTERS: NetworkFilters = {
  query: "",
  company: "all",
  tier: "all",
  role: "all",
};

interface StatusBanner {
  tone: "info" | "success" | "warning";
  message: string;
}

export function NetworkWorkspace({
  initialData,
}: {
  initialData: NetworkWorkspaceInitialData;
}) {
  const searchParams = useSearchParams();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const companyParam = searchParams.get("company");
  const contactParam = searchParams.get("contact");

  const [contacts, setContacts] = useState<NetworkContact[]>(
    initialData.contacts
  );
  const [relationships, setRelationships] = useState<ContactRelationshipEdge[]>(
    initialData.relationships
  );
  const [companies, setCompanies] = useState<string[]>(initialData.companies);
  const [opportunities, setOpportunities] = useState(initialData.opportunities);
  const [totalContactsCount, setTotalContactsCount] = useState(
    initialData.totalContactsCount
  );
  const [graphWindowed, setGraphWindowed] = useState(initialData.graphWindowed);
  const [integrations, setIntegrations] = useState<NetworkIntegrationHealth>(
    initialData.integrations
  );

  // Server-backed paginated Directory state
  const [directoryContacts, setDirectoryContacts] = useState<NetworkContact[]>(
    initialData.contacts
  );
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directoryPageSize] = useState(50);
  const [directoryTotalCount, setDirectoryTotalCount] = useState(
    initialData.totalContactsCount
  );
  const [directoryTotalPages, setDirectoryTotalPages] = useState(
    Math.max(1, Math.ceil(initialData.totalContactsCount / 50))
  );
  const [directoryLoading, setDirectoryLoading] = useState(false);

  const [viewMode, setViewMode] = useState<NetworkViewMode>("graph");
  const [filters, setFilters] = useState<NetworkFilters>(() => {
    const matchedCompany = companyParam
      ? initialData.companies.find(
          (c) => c.toLowerCase() === companyParam.trim().toLowerCase()
        )
      : undefined;
    return {
      ...DEFAULT_FILTERS,
      company: matchedCompany ?? "all",
      query: companyParam && !matchedCompany ? companyParam.trim() : "",
    };
  });

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (contactParam) {
      const clean = contactParam.trim().toLowerCase();
      const found =
        initialData.contacts.find((c) => c.id.toLowerCase() === clean) ??
        initialData.contacts.find((c) => c.name.toLowerCase().includes(clean));
      if (found) return found.id;
    }
    return initialData.contacts[0]?.id ?? null;
  });

  const [preferredBridgeByTarget, setPreferredBridgeByTarget] = useState<
    Record<string, string>
  >({});

  const [isSyncing, setIsSyncing] = useState(false);
  const [verifyingContactId, setVerifyingContactId] = useState<string | null>(
    null
  );
  const [banner, setBanner] = useState<StatusBanner | null>(null);

  const isImportCsvAction = searchParams.get("action") === "import-csv";
  const importCsvActionKey = isImportCsvAction ? "import-csv" : "";
  const [integrationsOpenState, setIntegrationsOpenState] = useState<{
    actionKey: string;
    open: boolean;
  }>(() => ({ actionKey: importCsvActionKey, open: isImportCsvAction }));
  const integrationsOpen =
    integrationsOpenState.actionKey === importCsvActionKey
      ? integrationsOpenState.open
      : isImportCsvAction;
  const setIntegrationsOpen = useCallback(
    (next: boolean) => {
      setIntegrationsOpenState({ actionKey: importCsvActionKey, open: next });
    },
    [importCsvActionKey]
  );
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [outreachTargetId, setOutreachTargetId] = useState<string | null>(null);
  const [outreachMode, setOutreachMode] = useState<OutreachMode>("direct");

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // `/` shortcut focuses search bar
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Reload graph subgraph from server
  const refreshGraphFromServer = useCallback(async () => {
    if (initialData.persistenceMode !== "supabase") return;
    try {
      const res = await fetch("/api/network/graph", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        contacts?: NetworkContact[];
        relationships?: ContactRelationshipEdge[];
        companies?: string[];
        opportunities?: NetworkWorkspaceInitialData["opportunities"];
        totalContactsCount?: number;
        graphWindowed?: boolean;
        integrations?: NetworkIntegrationHealth;
      };
      if (json.contacts) setContacts(json.contacts);
      if (json.relationships) setRelationships(json.relationships);
      if (json.companies) setCompanies(json.companies);
      if (json.opportunities) setOpportunities(json.opportunities);
      if (typeof json.totalContactsCount === "number") {
        setTotalContactsCount(json.totalContactsCount);
      }
      if (typeof json.graphWindowed === "boolean") {
        setGraphWindowed(json.graphWindowed);
      }
      if (json.integrations) setIntegrations(json.integrations);
    } catch {
      // Ignore transient network errors
    }
  }, [initialData.persistenceMode]);

  // Fetch paginated Directory page whenever in Directory view or filters/page change
  const fetchDirectoryPage = useCallback(
    async (page: number, activeFilters: NetworkFilters) => {
      if (initialData.persistenceMode !== "supabase") return;
      setDirectoryLoading(true);
      try {
        const sp = new URLSearchParams();
        sp.set("view", "directory");
        sp.set("page", String(page));
        sp.set("pageSize", String(directoryPageSize));
        if (activeFilters.query.trim()) sp.set("q", activeFilters.query.trim());
        if (activeFilters.company !== "all") {
          sp.set("company", activeFilters.company);
        }
        if (activeFilters.tier !== "all") sp.set("tier", activeFilters.tier);
        if (activeFilters.role !== "all") sp.set("role", activeFilters.role);

        const res = await fetch(`/api/network/contacts?${sp.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          setBanner({
            tone: "warning",
            message:
              errJson.error ??
              `Could not load contacts directory (HTTP ${res.status}).`,
          });
          return;
        }
        const json = (await res.json().catch(() => ({}))) as {
          contacts?: NetworkContact[];
          totalCount?: number;
          page?: number;
          totalPages?: number;
        };
        if (json.contacts) setDirectoryContacts(json.contacts);
        if (typeof json.totalCount === "number") {
          setDirectoryTotalCount(json.totalCount);
        }
        if (typeof json.page === "number") setDirectoryPage(json.page);
        if (typeof json.totalPages === "number") {
          setDirectoryTotalPages(json.totalPages);
        }
      } finally {
        setDirectoryLoading(false);
      }
    },
    [directoryPageSize, initialData.persistenceMode]
  );

  useEffect(() => {
    if (viewMode !== "directory") return;
    const handle = window.setTimeout(() => {
      void fetchDirectoryPage(directoryPage, filters);
    }, 150);
    return () => window.clearTimeout(handle);
  }, [viewMode, directoryPage, filters, fetchDirectoryPage]);

  const handleFiltersChange = (next: NetworkFilters) => {
    setFilters(next);
    setDirectoryPage(1);
  };

  // Merge graph + directory contacts into lookup map so inspector/outreach work across both views
  const contactsById = useMemo(() => {
    const map = new Map<string, NetworkContact>();
    for (const c of contacts) map.set(c.id, c);
    for (const c of directoryContacts) map.set(c.id, c);
    return map;
  }, [contacts, directoryContacts]);

  const allEdges = useMemo(
    () => buildGraphEdges(contacts, relationships),
    [contacts, relationships]
  );

  const filteredGraphContacts = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return contacts
      .filter((c) => {
        if (filters.company !== "all") {
          const coLower = filters.company.toLowerCase();
          const matchPrimary =
            c.company.toLowerCase() === coLower ||
            c.targetCompany.toLowerCase() === coLower;
          const matchBridged = c.bridgedCompanies.some(
            (b) => b.toLowerCase() === coLower
          );
          if (!matchPrimary && !matchBridged) return false;
        }
        if (filters.tier !== "all" && c.connectionTier !== filters.tier) {
          return false;
        }
        if (filters.role !== "all" && c.roleCategory !== filters.role) {
          return false;
        }
        if (q.length > 0) {
          const haystack = [
            c.name,
            c.title,
            c.company,
            c.targetCompany,
            c.targetRole,
            c.roleCategory,
            c.sharedContext,
            c.location,
            c.email ?? "",
            ...c.affinityReasons.map((r) => `${r.label} ${r.detail}`),
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) => b.affinityScore - a.affinityScore || b.strength - a.strength
      );
  }, [contacts, filters]);

  const matchingIds = useMemo(
    () => new Set(filteredGraphContacts.map((c) => c.id)),
    [filteredGraphContacts]
  );

  // Split Graph columns: 1st-degree connections in middle column, 2nd-deg / shared_affinity / cold in right column
  const { graphBridges, graphTargets } = useMemo(() => {
    const targets = filteredGraphContacts.filter(
      (c) => c.connectionTier !== "direct_1st"
    );
    const bridgeIdSet = new Set<string>();

    for (const c of filteredGraphContacts) {
      if (c.connectionTier === "direct_1st") bridgeIdSet.add(c.id);
    }
    for (const t of targets) {
      for (const bId of t.bridgeIds) {
        bridgeIdSet.add(bId);
      }
    }

    const bridges = contacts.filter(
      (c) => c.connectionTier === "direct_1st" && bridgeIdSet.has(c.id)
    );

    return { graphBridges: bridges, graphTargets: targets };
  }, [contacts, filteredGraphContacts]);

  const effectiveSelectedContact = useMemo(() => {
    if (selectedId && contactsById.has(selectedId)) {
      return contactsById.get(selectedId) ?? null;
    }
    return graphTargets[0] ?? graphBridges[0] ?? null;
  }, [contactsById, graphBridges, graphTargets, selectedId]);

  const activeWarmPath = useMemo(() => {
    const pref = effectiveSelectedContact
      ? preferredBridgeByTarget[effectiveSelectedContact.id]
      : undefined;
    return resolveWarmPath(effectiveSelectedContact, contactsById, pref);
  }, [contactsById, effectiveSelectedContact, preferredBridgeByTarget]);

  const allDirectBridges = useMemo(
    () => contacts.filter((c) => c.connectionTier === "direct_1st"),
    [contacts]
  );

  // Upsert a single updated contact into both graph and directory state
  const upsertContactInState = (updated: NetworkContact) => {
    setContacts((prev) => {
      const idx = prev.findIndex((c) => c.id === updated.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updated;
        return next;
      }
      return [updated, ...prev];
    });
    setDirectoryContacts((prev) => {
      const idx = prev.findIndex((c) => c.id === updated.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updated;
        return next;
      }
      return prev;
    });
  };

  const handleSyncNow = async (): Promise<{ ok: boolean; message: string }> => {
    if (isSyncing || initialData.persistenceMode !== "supabase") {
      return { ok: false, message: "Sync is currently unavailable." };
    }
    setIsSyncing(true);
    try {
      const res = await fetch("/api/network/sync", { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        gmailMining?: {
          scannedMessages: number;
          createdCount: number;
          updatedCount: number;
          relationshipsCreated: number;
        };
        integrations?: NetworkIntegrationHealth;
        error?: string;
      };
      if (!res.ok) {
        const msg = json.error ?? `Failed to sync network (HTTP ${res.status}).`;
        setBanner({ tone: "warning", message: msg });
        return { ok: false, message: msg };
      }
      if (json.integrations) setIntegrations(json.integrations);
      await refreshGraphFromServer();
      if (viewMode === "directory") {
        await fetchDirectoryPage(directoryPage, filters);
      }
      const gm = json.gmailMining;
      const msg = gm
        ? `Synced Gmail (${gm.scannedMessages} msgs scanned · ${gm.createdCount} added · ${gm.updatedCount} updated · ${gm.relationshipsCreated} CC bridges).`
        : "Network graph synced and opportunity tiers refreshed.";
      setBanner({ tone: "success", message: msg });
      return { ok: true, message: msg };
    } catch {
      const msg = "Network error during sync.";
      setBanner({ tone: "warning", message: msg });
      return { ok: false, message: msg };
    } finally {
      setIsSyncing(false);
    }
  };

  const handleVerifyEmail = async (contact: NetworkContact, force = false) => {
    if (verifyingContactId) return;
    setVerifyingContactId(contact.id);
    try {
      const res = await fetch(`/api/network/contacts/${contact.id}/enrich`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force, recomputeAffinity: true }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        contact?: NetworkContact;
        verification?: {
          note?: string;
          configured?: boolean;
          email?: string | null;
          emailVerificationStatus?: string;
        };
        error?: string;
      };
      if (!res.ok) {
        setBanner({
          tone: "warning",
          message:
            json.error ?? `Email verification failed (HTTP ${res.status}).`,
        });
        return;
      }
      if (json.contact) {
        upsertContactInState(json.contact);
      }
      setBanner({
        tone: json.verification?.configured === false ? "warning" : "success",
        message:
          json.verification?.note ??
          `Updated ${contact.name}: ${json.verification?.email ?? "No email found"} (${json.verification?.emailVerificationStatus ?? "unverified"}).`,
      });
    } catch {
      setBanner({
        tone: "warning",
        message: "Network error verifying contact email.",
      });
    } finally {
      setVerifyingContactId(null);
    }
  };

  const handleSelectBridgeRoute = async (bridgeId: string) => {
    if (!effectiveSelectedContact) return;
    const prevBridgeId = preferredBridgeByTarget[effectiveSelectedContact.id];
    setPreferredBridgeByTarget((prev) => ({
      ...prev,
      [effectiveSelectedContact.id]: bridgeId,
    }));
    try {
      const res = await fetch(
        `/api/network/contacts/${effectiveSelectedContact.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferredBridgeId: bridgeId }),
        }
      );
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setPreferredBridgeByTarget((prev) => {
          const next = { ...prev };
          if (prevBridgeId) next[effectiveSelectedContact.id] = prevBridgeId;
          else delete next[effectiveSelectedContact.id];
          return next;
        });
        setBanner({
          tone: "warning",
          message:
            json.error ?? `Could not save preferred bridge (HTTP ${res.status}).`,
        });
      }
    } catch {
      setBanner({
        tone: "warning",
        message: "Network error saving preferred bridge route.",
      });
    }
  };

  const handleUpdateStatus = async (
    contactId: string,
    status: OutreachStatus
  ) => {
    // Optimistic update
    const existing = contactsById.get(contactId);
    if (existing) {
      upsertContactInState({ ...existing, outreachStatus: status });
    }
    try {
      const res = await fetch(`/api/network/contacts/${contactId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outreachStatus: status }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        contact?: NetworkContact;
        error?: string;
      };
      if (!res.ok) {
        if (existing) upsertContactInState(existing);
        setBanner({
          tone: "warning",
          message:
            json.error ?? `Could not update contact status (HTTP ${res.status}).`,
        });
        return;
      }
      if (json.contact) {
        upsertContactInState(json.contact);
      }
    } catch {
      if (existing) upsertContactInState(existing);
      setBanner({
        tone: "warning",
        message: "Network error updating contact status.",
      });
    }
  };

  const handleAddContact = (newContact: NetworkContact) => {
    upsertContactInState(newContact);
    setTotalContactsCount((prev) => prev + 1);
    setSelectedId(newContact.id);
    if (
      newContact.company &&
      !companies.some(
        (c) => c.toLowerCase() === newContact.company.toLowerCase()
      )
    ) {
      setCompanies((prev) => [...prev, newContact.company].sort());
    }
    setBanner({
      tone: "success",
      message: `Saved ${newContact.name} (${newContact.company}) to your network graph.`,
    });
  };

  const handleCsvImported = (summary: CsvImportSummary) => {
    setBanner({
      tone: "success",
      message: `Imported ${summary.importedCount.toLocaleString()} LinkedIn connections (${summary.updatedCount.toLocaleString()} merged · ${summary.matchedOpportunities} pipeline matches).`,
    });
    void refreshGraphFromServer();
    if (viewMode === "directory") {
      void fetchDirectoryPage(1, filters);
    }
  };

  const handleCompanyEnriched = (result: {
    contacts: NetworkContact[];
    company: string;
    discoveredCount: number;
    verifiedCount: number;
    warnings: string[];
  }) => {
    if (result.contacts.length > 0) {
      for (const c of result.contacts) upsertContactInState(c);
      setSelectedId(result.contacts[0].id);
    }
    setBanner({
      tone: result.warnings.length > 0 && result.discoveredCount === 0 ? "warning" : "success",
      message:
        result.warnings.length > 0 && result.discoveredCount === 0
          ? result.warnings[0]
          : `Enriched ${result.company}: ${result.contacts.length} decision-maker${result.contacts.length === 1 ? "" : "s"} mapped (${result.verifiedCount} verified email${result.verifiedCount === 1 ? "" : "s"}).`,
    });
    void refreshGraphFromServer();
    if (viewMode === "directory") {
      void fetchDirectoryPage(1, filters);
    }
  };

  const handleOpenOutreach = (contact: NetworkContact, mode: OutreachMode) => {
    setSelectedId(contact.id);
    setOutreachMode(mode);
    setOutreachTargetId(contact.id);
  };

  const handleOutreachSaved = (
    contactId: string,
    nextStatus: OutreachStatus
  ) => {
    const existing = contactsById.get(contactId);
    if (existing) {
      upsertContactInState({
        ...existing,
        outreachStatus: nextStatus,
        lastTouchpoint:
          nextStatus === "Draft Ready"
            ? "Queued in Outbound · Just now"
            : "LinkedIn DM logged · Just now",
      });
    }
  };

  const handleInspectFromTable = (contactId: string) => {
    const target = contactsById.get(contactId);
    if (target && !contacts.some((c) => c.id === contactId)) {
      setContacts((prev) => [target, ...prev]);
    }
    setSelectedId(contactId);
    setViewMode("graph");
  };

  const outreachTarget = outreachTargetId
    ? (contactsById.get(outreachTargetId) ?? null)
    : null;
  const outreachPath = resolveWarmPath(
    outreachTarget,
    contactsById,
    outreachTarget ? preferredBridgeByTarget[outreachTarget.id] : undefined
  );

  // Clean setup-required or unauthenticated empty state (zero crashes when env vars unset)
  if (initialData.persistenceMode !== "supabase") {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-background p-8 text-center">
        <AlertCircle className="size-6 text-amber-500" strokeWidth={1.7} />
        <div className="max-w-md space-y-1">
          <h1 className="text-base font-semibold tracking-tight text-foreground">
            {initialData.persistenceMode === "setup_required"
              ? "Supabase Setup Required"
              : "Sign In to View Your Network"}
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {initialData.setupReason}
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          {initialData.persistenceMode === "unauthenticated" ? (
            <Link href="/auth">
              <Button size="sm" className="cursor-pointer text-xs">
                Sign In
              </Button>
            </Link>
          ) : (
            <Link href="/settings">
              <Button
                variant="outline"
                size="sm"
                className="cursor-pointer text-xs"
              >
                Check Environment &amp; Settings
              </Button>
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <NetworkToolbar
        filters={filters}
        onFiltersChange={handleFiltersChange}
        companies={companies}
        opportunities={opportunities}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        integrations={integrations}
        isSyncing={isSyncing}
        onSyncNow={() => void handleSyncNow()}
        onOpenIntegrations={() => setIntegrationsOpen(true)}
        onOpenAddContact={() => setAddContactOpen(true)}
        onCompanyEnriched={handleCompanyEnriched}
        searchInputRef={searchInputRef}
        reducedMotion={prefersReducedMotion}
      />

      {banner && (
        <div
          className={
            banner.tone === "warning"
              ? "flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-700 md:px-6 dark:text-amber-300"
              : "flex shrink-0 items-center justify-between gap-2 border-b border-emerald-500/25 bg-emerald-500/10 px-4 py-1.5 text-xs text-emerald-700 md:px-6 dark:text-emerald-300"
          }
        >
          <div className="flex items-center gap-2">
            {banner.tone === "warning" ? (
              <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.8} />
            ) : (
              <CheckCircle className="size-3.5 shrink-0" strokeWidth={1.8} />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <XClose className="size-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}

      {viewMode === "graph" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          <RelationshipGraph
            candidateNode={initialData.candidateNode}
            bridges={graphBridges}
            targets={graphTargets}
            edges={allEdges}
            matchingIds={matchingIds}
            selectedId={effectiveSelectedContact?.id ?? null}
            warmPath={activeWarmPath}
            totalContactsCount={totalContactsCount}
            graphWindowed={graphWindowed}
            onSelectContact={setSelectedId}
            onResetFilters={() => handleFiltersChange(DEFAULT_FILTERS)}
            onSwitchToDirectory={() => setViewMode("directory")}
            onOpenIntegrations={() => setIntegrationsOpen(true)}
            onOpenAddContact={() => setAddContactOpen(true)}
          />
          {totalContactsCount > 0 && (
            <ContactInspector
              candidateNode={initialData.candidateNode}
              contact={effectiveSelectedContact}
              warmPath={activeWarmPath}
              opportunities={opportunities}
              verifyingContactId={verifyingContactId}
              onSelectBridge={(id) => void handleSelectBridgeRoute(id)}
              onVerifyEmail={handleVerifyEmail}
              onOpenOutreach={handleOpenOutreach}
              onUpdateStatus={handleUpdateStatus}
            />
          )}
        </div>
      ) : (
        <DirectoryTable
          contacts={directoryContacts}
          contactsById={contactsById}
          selectedId={effectiveSelectedContact?.id ?? null}
          loading={directoryLoading}
          page={directoryPage}
          pageSize={directoryPageSize}
          totalCount={directoryTotalCount}
          totalPages={directoryTotalPages}
          totalContactsCount={totalContactsCount}
          verifyingContactId={verifyingContactId}
          onPageChange={setDirectoryPage}
          onInspectInGraph={handleInspectFromTable}
          onVerifyEmail={handleVerifyEmail}
          onOpenOutreach={handleOpenOutreach}
          onResetFilters={() => handleFiltersChange(DEFAULT_FILTERS)}
          onOpenIntegrations={() => setIntegrationsOpen(true)}
          onOpenAddContact={() => setAddContactOpen(true)}
        />
      )}

      <IntegrationsDialog
        open={integrationsOpen}
        onOpenChange={setIntegrationsOpen}
        integrations={integrations}
        onUpdated={setIntegrations}
        onCsvImported={handleCsvImported}
        onMineGmailNow={handleSyncNow}
        isMiningGmail={isSyncing}
      />

      <AddContactDialog
        open={addContactOpen}
        onOpenChange={setAddContactOpen}
        companies={companies}
        bridges={allDirectBridges}
        opportunities={opportunities}
        defaultCompany={filters.company}
        onAddContact={handleAddContact}
      />

      <OutreachDialog
        open={outreachTarget !== null}
        onOpenChange={(open) => {
          if (!open) setOutreachTargetId(null);
        }}
        contact={outreachTarget}
        bridge={outreachPath.bridge}
        mode={outreachMode}
        onOutreachSaved={handleOutreachSaved}
      />
    </div>
  );
}
