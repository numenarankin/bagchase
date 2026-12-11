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
  Loader2Icon,
  MailIcon,
  PenLineIcon,
  PlusCircleIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TargetIcon,
  UploadIcon,
  UsersIcon,
  WandSparklesIcon,
} from "lucide-react";
import type { LiveSearchResponse, SearchResultItem } from "@/app/api/search/route";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useUserSession } from "@/components/user-session-provider";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import { cn } from "@/lib/utils";

type PaletteSection =
  | "Quick actions"
  | "Pages"
  | "Opportunities"
  | "Discovered jobs"
  | "Contacts"
  | "Inbox threads"
  | "Resume variants"
  | "Cover letters";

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
    id: "action-outbound-queue",
    section: "Quick actions",
    title: "Review outbound queue",
    subtitle: "Open pre-drafted emails ready for 1-click Send",
    meta: "Action",
    href: "/inbox?view=outbound-queue",
    keywords: "outbound queue drafts send email review sequence",
    icon: <SendIcon className="size-3.5" />,
  },
  {
    id: "action-browser-prompt",
    section: "Quick actions",
    title: "Generate AI browser prompt",
    subtitle: "Build a copy-ready application prompt for Workday, Greenhouse, or Lever",
    meta: "Action",
    href: "/cover-letters?tab=browser-prompts",
    keywords: "ai browser prompt application portal workday greenhouse lever fill",
    icon: <SparklesIcon className="size-3.5" />,
  },
  {
    id: "action-import-job",
    section: "Quick actions",
    title: "Import job URL or JD",
    subtitle: "Paste any job posting link or description to score Fit × Conversion",
    meta: "Action",
    href: "/jobs?action=paste-job",
    keywords: "import job url paste jd add listing score discovery",
    icon: <BriefcaseIcon className="size-3.5" />,
  },
  {
    id: "action-import-csv",
    section: "Quick actions",
    title: "Upload LinkedIn Connections.csv",
    subtitle: "Seed 1st-degree network & bridge detection",
    meta: "Action",
    href: "/network?action=import-csv",
    keywords: "upload linkedin connections csv network import contacts",
    icon: <UploadIcon className="size-3.5" />,
  },
  {
    id: "action-dream-job",
    section: "Quick actions",
    title: "Edit Dream Job prompt",
    subtitle: "Refine your ICP rubric, comp floor, and EA filters",
    meta: "Action",
    href: bagchaseHref.config("roles"),
    keywords: "dream job prompt icp rubric criteria config filters",
    icon: <SlidersHorizontalIcon className="size-3.5" />,
  },
  {
    id: "action-add-goal",
    section: "Quick actions",
    title: "Add new goal",
    subtitle: "Set a weekly or monthly GTM output quota",
    meta: "Action",
    href: "/goals?action=add",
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
    subtitle: "3-channel role discovery and Fit × Conversion triage",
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
    subtitle: "Synced Gmail threads and Split-Pane Outbound Queue",
    meta: "/inbox",
    href: bagchaseHref.inbox(),
    keywords: "inbox gmail email threads messages recruiters outbound",
    icon: <MailIcon className="size-3.5" />,
  },
  {
    id: "page-network",
    section: "Pages",
    title: "Network",
    subtitle: "1st-degree connections, 2nd-degree bridges, and shared affinities",
    meta: "/network",
    href: bagchaseHref.network(),
    keywords: "network contacts referrals warm intros linkedin bridges affinity",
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
    subtitle: "Weekly and monthly output quotas and accountability streaks",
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
    subtitle: "Dream Job prompt, affiliations, voice, and autopilot rules",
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
    subtitle: "Profile, Gmail, Exa, Hunter, JSearch, and Autonomy",
    meta: "/settings",
    href: bagchaseHref.settings(),
    keywords: "settings profile gmail linkedin exa hunter jsearch autopilot autonomy preferences",
    icon: <SettingsIcon className="size-3.5" />,
  },
];

const STATIC_ITEMS: PaletteItem[] = [...QUICK_ACTION_ITEMS, ...PAGE_ITEMS];

const SECTION_ORDER: PaletteSection[] = [
  "Opportunities",
  "Discovered jobs",
  "Contacts",
  "Inbox threads",
  "Resume variants",
  "Cover letters",
  "Quick actions",
  "Pages",
];

const IDLE_SECTION_ORDER: PaletteSection[] = [
  "Quick actions",
  "Opportunities",
  "Discovered jobs",
  "Inbox threads",
  "Resume variants",
  "Pages",
];

function matchesQuery(item: PaletteItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const haystack = `${item.title} ${item.subtitle ?? ""} ${item.meta ?? ""} ${item.keywords}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function toPaletteItems(
  items: SearchResultItem[],
  section: PaletteSection,
  icon: ReactNode
): PaletteItem[] {
  return items.map((item) => ({
    id: item.id,
    section,
    title: item.title,
    subtitle: item.subtitle,
    meta: item.meta,
    href: item.href,
    secondaryHref: item.secondaryHref,
    secondaryLabel: item.secondaryLabel,
    keywords: `${item.title} ${item.subtitle ?? ""} ${item.meta ?? ""}`,
    icon,
  }));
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
  const { configured, user } = useUserSession();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveResponse, setLiveResponse] = useState<LiveSearchResponse | null>(
    null
  );
  const [isFetching, setIsFetching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const normalizedQuery = query.trim().toLowerCase();
  const canQueryLive = configured && Boolean(user);

  // Debounced 150ms live search with AbortController
  useEffect(() => {
    if (!open || !canQueryLive) return;

    const controller = new AbortController();
    const delayMs = normalizedQuery.length === 0 ? 0 : 150;

    const timer = setTimeout(async () => {
      setIsFetching(true);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query.trim())}&limit=5`,
          {
            signal: controller.signal,
            cache: "no-store",
          }
        );
        if (!res.ok) {
          if (!controller.signal.aborted) {
            setLiveResponse(null);
          }
          return;
        }
        const data = (await res.json()) as LiveSearchResponse;
        if (!controller.signal.aborted) {
          setLiveResponse(data);
        }
      } catch {
        // Ignore aborts and transient network errors
      } finally {
        if (!controller.signal.aborted) {
          setIsFetching(false);
        }
      }
    }, delayMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, canQueryLive, query, normalizedQuery]);

  const liveItems = useMemo<PaletteItem[]>(() => {
    if (!liveResponse) return [];
    const s = liveResponse.sections;
    return [
      ...toPaletteItems(
        s.opportunities,
        "Opportunities",
        <KanbanIcon className="size-3.5" />
      ),
      ...toPaletteItems(
        s.jobs,
        "Discovered jobs",
        <BriefcaseIcon className="size-3.5" />
      ),
      ...toPaletteItems(
        s.contacts,
        "Contacts",
        <UsersIcon className="size-3.5" />
      ),
      ...toPaletteItems(
        s.threads,
        "Inbox threads",
        <MailIcon className="size-3.5" />
      ),
      ...toPaletteItems(
        s.resumes,
        "Resume variants",
        <FileTextIcon className="size-3.5" />
      ),
      ...toPaletteItems(
        s.coverLetters,
        "Cover letters",
        <PenLineIcon className="size-3.5" />
      ),
    ];
  }, [liveResponse]);

  const groupedSections = useMemo(() => {
    const filteredStatic = STATIC_ITEMS.filter((item) =>
      matchesQuery(item, normalizedQuery)
    );
    const combined = [...liveItems, ...filteredStatic];
    const order = normalizedQuery ? SECTION_ORDER : IDLE_SECTION_ORDER;

    return order
      .map((section) => ({
        section,
        items: combined.filter((item) => item.section === section),
      }))
      .filter((group) => group.items.length > 0);
  }, [liveItems, normalizedQuery]);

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
      setIsFetching(false);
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
          Search across pages, opportunities, discovered jobs, contacts, inbox
          threads, resumes, cover letters, and quick actions.
        </DialogDescription>

        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-2.5">
          {isFetching ? (
            <Loader2Icon className="size-4 shrink-0 animate-spin text-primary" />
          ) : (
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="Search opportunities, jobs, contacts, threads, resumes, or actions…"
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
            isFetching ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <Loader2Icon className="size-4 animate-spin text-primary" />
                <p className="font-mono text-[11px] text-muted-foreground">
                  Searching workspace…
                </p>
              </div>
            ) : (
              <div className="px-4 py-10 text-center">
                <p className="text-[13px] text-foreground">
                  No matching results
                </p>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                  Try searching for a company, contact, role title, or page.
                </p>
              </div>
            )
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
            {isFetching
              ? "Searching…"
              : `${flatItems.length} ${flatItems.length === 1 ? "result" : "results"}`}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
