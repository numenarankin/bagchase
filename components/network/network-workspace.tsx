"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useSearchParams } from "next/navigation";
import { useReducedMotion } from "framer-motion";
import { AddContactDialog } from "@/components/network/add-contact-dialog";
import { ContactInspector } from "@/components/network/contact-inspector";
import { DirectoryTable } from "@/components/network/directory-table";
import { IntegrationsDialog } from "@/components/network/integrations-dialog";
import {
  NetworkToolbar,
  type NetworkFilters,
  type NetworkViewMode,
} from "@/components/network/network-toolbar";
import { OutreachDialog } from "@/components/network/outreach-dialog";
import { RelationshipGraph } from "@/components/network/relationship-graph";
import {
  buildGraphEdges,
  INITIAL_CONTACTS,
  INITIAL_INTEGRATION_SETTINGS,
  resolveWarmPath,
  TARGET_COMPANIES,
  type IntegrationSettings,
  type NetworkContact,
  type OutreachMode,
  type OutreachStatus,
} from "@/lib/network/data";

const DEFAULT_FILTERS: NetworkFilters = {
  query: "",
  company: "all",
  degree: "all",
  role: "all",
};

function resolveInitialNetworkState(
  contacts: NetworkContact[],
  companyParam: string | null,
  contactParam: string | null
): { initialFilters: NetworkFilters; initialSelectedId: string } {
  const knownCompanies = Array.from(
    new Set([...TARGET_COMPANIES, ...contacts.map((c) => c.targetCompany)])
  );

  let matchedCompany: string | null = null;
  let queryFallback = "";
  if (companyParam) {
    const exact = knownCompanies.find(
      (c) => c.toLowerCase() === companyParam.trim().toLowerCase()
    );
    if (exact) {
      matchedCompany = exact;
    } else {
      queryFallback = companyParam.trim();
    }
  }

  let matchedContact: NetworkContact | undefined;
  if (contactParam) {
    const clean = contactParam.trim().toLowerCase();
    matchedContact =
      contacts.find((c) => c.id.toLowerCase() === clean) ??
      contacts.find((c) => c.name.toLowerCase() === clean) ??
      contacts.find((c) => c.name.toLowerCase().includes(clean));
  }

  if (matchedContact && !matchedCompany && !queryFallback) {
    // Keep company filter open unless explicitly passed
  }

  return {
    initialFilters: {
      ...DEFAULT_FILTERS,
      company: matchedCompany ?? "all",
      query: queryFallback,
    },
    initialSelectedId: matchedContact?.id ?? "target-elena",
  };
}

export function NetworkWorkspace() {
  const searchParams = useSearchParams();
  const [contacts, setContacts] = useState<NetworkContact[]>(INITIAL_CONTACTS);
  const [settings, setSettings] = useState<IntegrationSettings>(
    INITIAL_INTEGRATION_SETTINGS
  );

  const companyParam = searchParams.get("company");
  const contactParam = searchParams.get("contact");
  const searchKey = `${companyParam ?? ""}|${contactParam ?? ""}`;

  return (
    <NetworkWorkspaceView
      key={searchKey}
      contacts={contacts}
      setContacts={setContacts}
      settings={settings}
      setSettings={setSettings}
      companyParam={companyParam}
      contactParam={contactParam}
    />
  );
}

function NetworkWorkspaceView({
  contacts,
  setContacts,
  settings,
  setSettings,
  companyParam,
  contactParam,
}: {
  contacts: NetworkContact[];
  setContacts: Dispatch<SetStateAction<NetworkContact[]>>;
  settings: IntegrationSettings;
  setSettings: Dispatch<SetStateAction<IntegrationSettings>>;
  companyParam: string | null;
  contactParam: string | null;
}) {
  const prefersReducedMotion = Boolean(useReducedMotion());

  const initialState = resolveInitialNetworkState(
    contacts,
    companyParam,
    contactParam
  );

  const [syncedContactsCount, setSyncedContactsCount] = useState(2358);
  const [lastSyncedLabel, setLastSyncedLabel] = useState("4m ago");
  const [isSyncing, setIsSyncing] = useState(false);

  const [viewMode, setViewMode] = useState<NetworkViewMode>("graph");
  const [filters, setFilters] = useState<NetworkFilters>(
    initialState.initialFilters
  );

  const [selectedId, setSelectedId] = useState<string>(
    initialState.initialSelectedId
  );
  const [preferredBridgeByTarget, setPreferredBridgeByTarget] = useState<
    Record<string, string>
  >({});

  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [outreachTargetId, setOutreachTargetId] = useState<string | null>(null);
  const [outreachMode, setOutreachMode] = useState<OutreachMode>("warm-intro");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, []);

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

  const contactsById = useMemo(
    () => new Map(contacts.map((c) => [c.id, c])),
    [contacts]
  );

  const allEdges = useMemo(() => buildGraphEdges(contacts), [contacts]);

  const filteredContacts = useMemo(() => {
    const q = filters.query.trim().toLowerCase();

    return contacts
      .filter((c) => {
        if (filters.company !== "all") {
          const matchesPrimary = c.targetCompany === filters.company;
          const matchesBridged =
            c.bridgedCompanies?.includes(filters.company) ?? false;
          if (!matchesPrimary && !matchesBridged) return false;
        }
        if (filters.degree !== "all" && String(c.degree) !== filters.degree) {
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
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.strength - a.strength);
  }, [contacts, filters]);

  const matchingIds = useMemo(
    () => new Set(filteredContacts.map((c) => c.id)),
    [filteredContacts]
  );

  // Graph tiers: include structural 1st-degree bridges required by visible 2nd-degree targets
  const { graphBridges, graphTargets } = useMemo(() => {
    const targets = filteredContacts.filter((c) => c.degree === 2);
    const bridgeIdSet = new Set<string>();

    for (const c of filteredContacts) {
      if (c.degree === 1) bridgeIdSet.add(c.id);
    }
    for (const t of targets) {
      for (const bId of t.bridgeIds) {
        bridgeIdSet.add(bId);
      }
    }

    const bridges = contacts.filter(
      (c) => c.degree === 1 && bridgeIdSet.has(c.id)
    );

    return { graphBridges: bridges, graphTargets: targets };
  }, [contacts, filteredContacts]);

  const effectiveSelectedContact = useMemo(() => {
    const visibleIds = new Set([
      ...graphBridges.map((b) => b.id),
      ...graphTargets.map((t) => t.id),
    ]);

    if (selectedId && visibleIds.has(selectedId)) {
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

  const allCompanies = useMemo(
    () =>
      Array.from(
        new Set([...TARGET_COMPANIES, ...contacts.map((c) => c.targetCompany)])
      ),
    [contacts]
  );

  const allBridges = useMemo(
    () => contacts.filter((c) => c.degree === 1),
    [contacts]
  );

  const handleAddContact = (newContact: NetworkContact) => {
    setContacts((prev) => [newContact, ...prev]);
    setSyncedContactsCount((prev) => prev + 1);
    setSelectedId(newContact.id);
    if (
      filters.company !== "all" &&
      filters.company.toLowerCase() !== newContact.targetCompany.toLowerCase()
    ) {
      setFilters((prev) => ({ ...prev, company: "all" }));
    }
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  const handleSyncNow = () => {
    if (isSyncing) return;
    setIsSyncing(true);
    syncTimerRef.current = window.setTimeout(() => {
      setIsSyncing(false);
      setSyncedContactsCount((prev) => prev + 6);
      setLastSyncedLabel("Just now");
      syncTimerRef.current = null;
    }, 900);
  };

  const handleSelectBridgeRoute = (bridgeId: string) => {
    if (!effectiveSelectedContact) return;
    setPreferredBridgeByTarget((prev) => ({
      ...prev,
      [effectiveSelectedContact.id]: bridgeId,
    }));
  };

  const handleOpenOutreach = (contact: NetworkContact, mode: OutreachMode) => {
    setSelectedId(contact.id);
    setOutreachMode(mode);
    setOutreachTargetId(contact.id);
  };

  const handleMarkOutreachSent = (contactId: string) => {
    setContacts((prev) =>
      prev.map((c) =>
        c.id === contactId
          ? {
              ...c,
              outreachStatus: "Intro Requested",
              lastTouchpoint: "Outreach sent · Just now",
            }
          : c
      )
    );
  };

  const handleUpdateStatus = (contactId: string, status: OutreachStatus) => {
    setContacts((prev) =>
      prev.map((c) =>
        c.id === contactId
          ? {
              ...c,
              outreachStatus: status,
              lastTouchpoint:
                status === "Replied"
                  ? "Marked replied · Just now"
                  : status === "Intro Requested"
                    ? "Intro requested · Just now"
                    : "Status reset",
            }
          : c
      )
    );
  };

  const handleInspectFromTable = (contactId: string) => {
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

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <NetworkToolbar
        filters={filters}
        onFiltersChange={setFilters}
        companies={allCompanies}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        settings={settings}
        syncedContactsCount={syncedContactsCount}
        lastSyncedLabel={lastSyncedLabel}
        isSyncing={isSyncing}
        onSyncNow={handleSyncNow}
        onOpenIntegrations={() => setIntegrationsOpen(true)}
        onOpenAddContact={() => setAddContactOpen(true)}
        searchInputRef={searchInputRef}
        reducedMotion={prefersReducedMotion}
      />

      {viewMode === "graph" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          <RelationshipGraph
            bridges={graphBridges}
            targets={graphTargets}
            edges={allEdges}
            matchingIds={matchingIds}
            selectedId={effectiveSelectedContact?.id ?? null}
            warmPath={activeWarmPath}
            onSelectContact={setSelectedId}
            onResetFilters={handleResetFilters}
          />
          <ContactInspector
            contact={effectiveSelectedContact}
            warmPath={activeWarmPath}
            onSelectBridge={handleSelectBridgeRoute}
            onOpenOutreach={handleOpenOutreach}
            onUpdateStatus={handleUpdateStatus}
          />
        </div>
      ) : (
        <DirectoryTable
          contacts={filteredContacts}
          contactsById={contactsById}
          selectedId={effectiveSelectedContact?.id ?? null}
          onInspectInGraph={handleInspectFromTable}
          onOpenOutreach={handleOpenOutreach}
          onResetFilters={handleResetFilters}
        />
      )}

      <IntegrationsDialog
        open={integrationsOpen}
        onOpenChange={setIntegrationsOpen}
        settings={settings}
        onSave={setSettings}
      />

      <AddContactDialog
        open={addContactOpen}
        onOpenChange={setAddContactOpen}
        companies={allCompanies}
        bridges={allBridges}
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
        onMarkSent={handleMarkOutreachSent}
      />
    </div>
  );
}
