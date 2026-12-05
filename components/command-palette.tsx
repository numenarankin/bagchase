"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CornerDownLeftIcon,
  FileTextIcon,
  KanbanIcon,
  LayoutGridIcon,
  MailIcon,
  PenLineIcon,
  PlusCircleIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TargetIcon,
  UsersIcon,
  WandSparklesIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import {
  bagchaseHref,
  CANONICAL_OPPORTUNITIES,
  CANONICAL_RESUME_VARIANTS,
} from "@/lib/bagchase/canonical";
import { cn } from "@/lib/utils";

type PaletteSection =
  | "Quick actions"
  | "Pages"
  | "Opportunities"
  | "Recruiter threads"
  | "Resume variants";

interface PaletteItem {
  id: string;
  section: PaletteSection;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  keywords: string;
  icon: ReactNode;
}

interface CommandPaletteContextValue {
  open: boolean;
  setOpen: (next: boolean) => void;
  openPalette: () => void;
  closePalette: () => void;
  togglePalette: () => void;
}

const CommandPaletteContext = createContext<CommandPaletteContextValue | null>(
  null
);

export function useCommandPalette() {
  const ctx = useContext(CommandPaletteContext);
  if (!ctx) {
    throw new Error(
      "useCommandPalette must be used within CommandPaletteProvider"
    );
  }
  return ctx;
}

const QUICK_ACTION_ITEMS: PaletteItem[] = [
  {
    id: "action-compose-email",
    section: "Quick actions",
    title: "Compose email",
    subtitle: "Open Inbox to write a recruiter message",
    meta: "Action",
    href: bagchaseHref.inbox(),
    keywords: "compose email write send message mail recruiter inbox",
    icon: <MailIcon className="size-3.5" />,
  },
  {
    id: "action-add-goal",
    section: "Quick actions",
    title: "Add new goal",
    subtitle: "Set a weekly or monthly search quota",
    meta: "Action",
    href: bagchaseHref.goals(),
    keywords: "add new goal quota target weekly monthly accountability",
    icon: <PlusCircleIcon className="size-3.5" />,
  },
  {
    id: "action-tailor-resume",
    section: "Quick actions",
    title: "Tailor resume",
    subtitle: "Open Resume Tailor studio for a target role",
    meta: "Action",
    href: bagchaseHref.resumes({ tab: "tailor" }),
    keywords: "tailor resume cv customize role match score",
    icon: <WandSparklesIcon className="size-3.5" />,
  },
];

const PAGE_ITEMS: PaletteItem[] = [
  {
    id: "page-dashboard",
    section: "Pages",
    title: "Dashboard",
    subtitle: "Morning brief, active tasks, and search velocity",
    meta: "/",
    href: "/",
    keywords: "dashboard home overview brief summary stats",
    icon: <LayoutGridIcon className="size-3.5" />,
  },
  {
    id: "page-jobs",
    section: "Pages",
    title: "Jobs",
    subtitle: "Autopilot role discovery and triage feed",
    meta: "/jobs",
    href: bagchaseHref.jobs(),
    keywords: "jobs discovery autopilot feed listings",
    icon: <BriefcaseIcon className="size-3.5" />,
  },
  {
    id: "page-pipeline",
    section: "Pages",
    title: "Pipeline",
    subtitle: "Kanban opportunity tracker and follow-ups",
    meta: "/pipeline",
    href: bagchaseHref.pipeline(),
    keywords: "pipeline kanban board stages opportunities interviews offers",
    icon: <KanbanIcon className="size-3.5" />,
  },
  {
    id: "page-inbox",
    section: "Pages",
    title: "Inbox",
    subtitle: "Synced recruiter threads and AI-assisted drafts",
    meta: "/inbox",
    href: bagchaseHref.inbox(),
    keywords: "inbox gmail email threads messages recruiters",
    icon: <MailIcon className="size-3.5" />,
  },
  {
    id: "page-network",
    section: "Pages",
    title: "Network",
    subtitle: "Warm paths, bridges, and referral outreach",
    meta: "/network",
    href: bagchaseHref.network(),
    keywords: "network contacts referrals warm intros linkedin bridges",
    icon: <UsersIcon className="size-3.5" />,
  },
  {
    id: "page-resumes",
    section: "Pages",
    title: "Resumes",
    subtitle: "Base resume variants, tailoring, and context library",
    meta: "/resumes",
    href: bagchaseHref.resumes(),
    keywords: "resumes cv variants tailor context",
    icon: <FileTextIcon className="size-3.5" />,
  },
  {
    id: "page-cover-letters",
    section: "Pages",
    title: "Cover Letters",
    subtitle: "Draft studio, templates, and voice mirroring",
    meta: "/cover-letters",
    href: bagchaseHref.coverLetters(),
    keywords: "cover letters drafts templates voice writing",
    icon: <PenLineIcon className="size-3.5" />,
  },
  {
    id: "page-goals",
    section: "Pages",
    title: "Goals",
    subtitle: "Weekly and monthly output quotas",
    meta: "/goals",
    href: bagchaseHref.goals(),
    keywords: "goals quotas accountability targets cadence",
    icon: <TargetIcon className="size-3.5" />,
  },
  {
    id: "page-orion",
    section: "Pages",
    title: "Orion",
    subtitle: "Agentic job-search copilot and action approvals",
    meta: "/orion",
    href: "/orion",
    keywords: "orion ai assistant chat copilot agent",
    icon: <SparklesIcon className="size-3.5" />,
  },
  {
    id: "page-config",
    section: "Pages",
    title: "Search Config",
    subtitle: "Target roles, candidate context, voice, and autopilot rules",
    meta: "/config",
    href: bagchaseHref.config(),
    keywords:
      "config search setup preferences roles comp context skills dealbreakers voice autopilot memory",
    icon: <SlidersHorizontalIcon className="size-3.5" />,
  },
  {
    id: "page-settings",
    section: "Pages",
    title: "Settings",
    subtitle: "Profile, Gmail, LinkedIn, Autopilot, and Autonomy",
    meta: "/settings",
    href: bagchaseHref.settings(),
    keywords: "settings profile gmail linkedin unipile gtm autopilot autonomy preferences",
    icon: <SettingsIcon className="size-3.5" />,
  },
];

const OPPORTUNITY_ITEMS: PaletteItem[] = CANONICAL_OPPORTUNITIES.map((opp) => ({
  id: `opp-${opp.id}`,
  section: "Opportunities",
  title: `${opp.company} — ${opp.role}`,
  subtitle: `${opp.stage} · ${opp.compRange} · ${opp.primaryContact}`,
  meta: `${opp.code} · ${opp.matchScore}%`,
  href: bagchaseHref.pipeline(opp.id),
  secondaryHref: opp.threadId
    ? bagchaseHref.inbox({ opportunity: opp.id })
    : undefined,
  secondaryLabel: opp.threadId ? "Inbox" : undefined,
  keywords: `${opp.company} ${opp.role} ${opp.code} ${opp.stage} ${opp.primaryContact} ${opp.primaryEmail} pipeline opportunity`,
  icon: <KanbanIcon className="size-3.5" />,
}));

const THREAD_ITEMS: PaletteItem[] = CANONICAL_OPPORTUNITIES.filter(
  (opp) => Boolean(opp.threadId)
).map((opp) => ({
  id: `thread-${opp.id}`,
  section: "Recruiter threads",
  title: `${opp.primaryContact} · ${opp.company}`,
  subtitle: `${opp.role} (${opp.primaryEmail})`,
  meta: "Inbox",
  href: bagchaseHref.inbox({ opportunity: opp.id }),
  keywords: `${opp.primaryContact} ${opp.primaryEmail} ${opp.company} ${opp.role} inbox thread email recruiter`,
  icon: <MailIcon className="size-3.5" />,
}));

const RESUME_ITEMS: PaletteItem[] = CANONICAL_RESUME_VARIANTS.map(
  (variant) => ({
    id: `resume-${variant.id}`,
    section: "Resume variants",
    title: variant.name,
    subtitle: variant.isDefault ? "Default base resume" : "Base resume variant",
    meta: variant.version,
    href: bagchaseHref.resumes({ variant: variant.id }),
    keywords: `${variant.name} ${variant.shortName} ${variant.version} resume variant cv`,
    icon: <FileTextIcon className="size-3.5" />,
  })
);

const ALL_PALETTE_ITEMS: PaletteItem[] = [
  ...QUICK_ACTION_ITEMS,
  ...PAGE_ITEMS,
  ...OPPORTUNITY_ITEMS,
  ...THREAD_ITEMS,
  ...RESUME_ITEMS,
];

const SECTION_ORDER: PaletteSection[] = [
  "Quick actions",
  "Pages",
  "Opportunities",
  "Recruiter threads",
  "Resume variants",
];

function matchesQuery(item: PaletteItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const haystack = `${item.title} ${item.subtitle ?? ""} ${item.meta ?? ""} ${item.keywords}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  const openPalette = useCallback(() => setOpen(true), []);
  const closePalette = useCallback(() => setOpen(false), []);
  const togglePalette = useCallback(() => setOpen((prev) => !prev), []);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    }

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  const value = useMemo(
    () => ({
      open,
      setOpen,
      openPalette,
      closePalette,
      togglePalette,
    }),
    [open, openPalette, closePalette, togglePalette]
  );

  return (
    <CommandPaletteContext.Provider value={value}>
      {children}
    </CommandPaletteContext.Provider>
  );
}

export function CommandPaletteTrigger() {
  const { openPalette } = useCommandPalette();

  return (
    <button
      type="button"
      onClick={openPalette}
      aria-label="Open command palette"
      className="inline-flex h-7 cursor-pointer items-center gap-2 rounded-md border border-border/70 bg-transparent px-2 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none sm:px-2.5"
    >
      <SearchIcon className="size-3.5 shrink-0" />
      <span className="hidden text-[12px] sm:inline">Search…</span>
      <Kbd className="hidden h-4 min-w-0 rounded-[0.15rem] bg-muted/80 px-1 font-mono text-[10px] text-muted-foreground sm:inline-flex">
        ⌘K
      </Kbd>
    </button>
  );
}

export function CommandPalette() {
  const router = useRouter();
  const { open, setOpen, closePalette } = useCommandPalette();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const normalizedQuery = query.trim().toLowerCase();

  const groupedSections = useMemo(() => {
    const filtered = ALL_PALETTE_ITEMS.filter((item) =>
      matchesQuery(item, normalizedQuery)
    );

    // When idle (no query), keep the list crisp: show Quick actions, Pages, Opportunities, Resume variants.
    // Include Recruiter threads as soon as the user starts searching.
    const visibleSections = normalizedQuery
      ? SECTION_ORDER
      : SECTION_ORDER.filter((section) => section !== "Recruiter threads");

    return visibleSections
      .map((section) => ({
        section,
        items: filtered.filter((item) => item.section === section),
      }))
      .filter((group) => group.items.length > 0);
  }, [normalizedQuery]);

  const flatItems = useMemo(
    () => groupedSections.flatMap((group) => group.items),
    [groupedSections]
  );

  const safeActiveIndex =
    flatItems.length === 0 ? 0 : Math.min(activeIndex, flatItems.length - 1);
  const activeItem = flatItems[safeActiveIndex] ?? null;

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open || !activeItem) return;
    const el = itemRefs.current[activeItem.id];
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeItem]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
      setActiveIndex(0);
    }
  }

  function navigateTo(href: string) {
    closePalette();
    setQuery("");
    setActiveIndex(0);
    router.push(href);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % flatItems.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flatItems.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + flatItems.length) % flatItems.length
        );
      }
    } else if (event.key === "Enter") {
      if (activeItem) {
        event.preventDefault();
        navigateTo(activeItem.href);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      handleOpenChange(false);
    }
  }

  let runningIndex = -1;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[16%] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden rounded-lg border border-border/80 bg-popover p-0 shadow-2xl ring-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search across pages, opportunities, recruiter threads, resume
          variants, and quick actions.
        </DialogDescription>

        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-2.5">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Search pages, companies, contacts, resumes, or actions…"
            aria-label="Search BagChase"
            aria-autocomplete="list"
            className="h-7 flex-1 bg-transparent text-[13px] text-foreground placeholder:text-muted-foreground/80 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              className="cursor-pointer font-mono text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          ) : (
            <Kbd className="h-5 rounded-[0.15rem] bg-muted/80 px-1.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </Kbd>
          )}
        </div>

        {/* Results List */}
        <div
          role="listbox"
          aria-label="Command palette results"
          className="max-h-[min(60vh,420px)] overflow-y-auto py-1.5"
        >
          {groupedSections.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-[13px] text-foreground">No matching results</p>
              <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                Try searching for Stripe, Anthropic, Inbox, or Settings.
              </p>
            </div>
          ) : (
            groupedSections.map((group) => (
              <div key={group.section} className="py-1">
                <div className="px-3.5 py-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground/80">
                  {group.section}
                </div>
                <div className="space-y-0.5 px-1.5">
                  {group.items.map((item) => {
                    runningIndex += 1;
                    const itemIdx = runningIndex;
                    const isActive = itemIdx === safeActiveIndex;

                    return (
                      <div
                        key={item.id}
                        ref={(node) => {
                          itemRefs.current[item.id] = node;
                        }}
                        role="option"
                        aria-selected={isActive}
                        onMouseEnter={() => setActiveIndex(itemIdx)}
                        className={cn(
                          "group flex items-center justify-between gap-3 rounded-[0.25rem] border-l-2 px-2.5 py-2 text-[13px] transition-colors",
                          isActive
                            ? "border-l-primary bg-primary/10 text-foreground"
                            : "border-l-transparent text-foreground/85 hover:bg-muted/40"
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => navigateTo(item.href)}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none"
                        >
                          <span
                            className={cn(
                              "shrink-0 transition-colors",
                              isActive
                                ? "text-primary"
                                : "text-muted-foreground"
                            )}
                          >
                            {item.icon}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">
                              {item.title}
                            </span>
                            {item.subtitle ? (
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {item.subtitle}
                              </span>
                            ) : null}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          {item.secondaryHref && item.secondaryLabel ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigateTo(item.secondaryHref!);
                              }}
                              className="cursor-pointer rounded-[0.15rem] border border-border/70 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground transition-colors hover:border-primary/60 hover:text-primary"
                            >
                              {item.secondaryLabel}
                            </button>
                          ) : null}
                          {item.meta ? (
                            <span
                              className={cn(
                                "font-mono text-[10px] tabular-nums",
                                isActive
                                  ? "text-primary"
                                  : "text-muted-foreground/80"
                              )}
                            >
                              {item.meta}
                            </span>
                          ) : null}
                          {isActive ? (
                            <ArrowRightIcon className="size-3 text-primary" />
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-border/60 bg-muted/25 px-3.5 py-2 font-mono text-[10px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Kbd className="h-4 min-w-4 rounded-[0.15rem] bg-background px-1 font-mono text-[10px]">
                ↑
              </Kbd>
              <Kbd className="h-4 min-w-4 rounded-[0.15rem] bg-background px-1 font-mono text-[10px]">
                ↓
              </Kbd>
              <span>Navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd className="h-4 min-w-4 rounded-[0.15rem] bg-background px-1 font-mono text-[10px]">
                <CornerDownLeftIcon className="size-2.5" />
              </Kbd>
              <span>Open</span>
            </span>
          </div>
          <span className="tabular-nums">
            {flatItems.length} {flatItems.length === 1 ? "result" : "results"}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
