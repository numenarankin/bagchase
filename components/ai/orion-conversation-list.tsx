"use client";

import { useCallback, useMemo, useState } from "react";
import {
  ChevronLeftDouble,
  ClockRewind,
  Loading01,
  Plus,
  Printer,
  SearchMd,
  XClose,
} from "@untitledui/icons";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { OrionConversation } from "@/components/ai/orion-types";

export interface UiChatAttachment {
  name: string;
}

export interface UiChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachments?: UiChatAttachment[];
  createdAt: number;
}

export interface UiConversation {
  id: string;
  title: string;
  messages: UiChatMessage[];
  messageCount?: number;
  isDraft?: boolean;
  createdAt: number;
  updatedAt: number;
}

interface OrionConversationListProps {
  conversations: OrionConversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onPrint: () => void;
  onSearchQueryChange?: (query: string) => void;
  canPrint: boolean;
  printing?: boolean;
  loading?: boolean;
  deletingId?: string | null;
}

const SKELETON_TITLE_WIDTHS = [
  "w-48",
  "w-56",
  "w-40",
  "w-52",
  "w-60",
  "w-44",
  "w-52",
  "w-36",
  "w-56",
  "w-48",
] as const;

export function ConversationListSkeleton() {
  return (
    <div role="status" aria-label="Loading chat history" className="space-y-1">
      {SKELETON_TITLE_WIDTHS.map((width, i) => (
        <div key={i} className="px-2.5 py-2.5">
          <Skeleton className={cn("h-4 rounded", width)} />
        </div>
      ))}
    </div>
  );
}

export function OrionConversationList({
  conversations,
  activeId,
  onSelect,
  onCreate,
  onDelete,
  onPrint,
  onSearchQueryChange,
  canPrint,
  printing = false,
  loading = false,
  deletingId = null,
}: OrionConversationListProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");

  const updateQuery = useCallback(
    (next: string) => {
      setQuery(next);
      onSearchQueryChange?.(next);
    },
    [onSearchQueryChange]
  );

  const closeSearch = useCallback(() => {
    setSearching(false);
    updateQuery("");
  }, [updateQuery]);

  const started = useMemo(
    () =>
      conversations.filter(
        (c) =>
          !c.isDraft &&
          (c.messages.length > 0 || (c.messageCount ?? 0) > 0)
      ),
    [conversations]
  );

  const sorted = useMemo(() => {
    const q = (searching ? query : "").trim().toLowerCase();
    const filtered =
      q && !onSearchQueryChange
        ? started.filter(
            (c) =>
              c.title.toLowerCase().includes(q) ||
              c.messages.some((m) => m.text.toLowerCase().includes(q))
          )
        : started;
    return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
  }, [started, searching, query, onSearchQueryChange]);

  return (
    <AnimatePresence initial={false}>
      {collapsed ? (
        <motion.div
          key="strip"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15, ease: "linear" }}
          className="absolute top-3 left-3 z-20 flex flex-col gap-1.5 rounded-lg border border-border bg-background-surface p-1.5 shadow-lg"
        >
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="New chat"
            title="New chat"
            onClick={onCreate}
          >
            <Plus className="size-4" strokeWidth={1.6} />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Show chat history"
            title="Show chat history"
            aria-expanded={false}
            onClick={() => setCollapsed(false)}
          >
            <ClockRewind className="size-4" strokeWidth={1.6} />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Print conversation"
            title="Print conversation"
            disabled={!canPrint || printing}
            onClick={onPrint}
          >
            {printing ? (
              <Loading01 className="size-4 animate-spin" strokeWidth={1.6} />
            ) : (
              <Printer className="size-4" strokeWidth={1.6} />
            )}
          </Button>
        </motion.div>
      ) : (
        <motion.div
          key="panel"
          initial={{ width: 0 }}
          animate={{ width: "20rem" }}
          exit={{ width: 0 }}
          transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}
          className="h-full shrink-0 overflow-hidden border-r border-border/60 bg-background"
        >
          <div className="flex h-full w-80 flex-col">
            <div className="flex h-11 shrink-0 items-center gap-0.5 border-b border-border/50 pr-2 pl-3.5 text-xs font-medium text-muted-foreground">
              Chats
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Collapse chat history"
                title="Collapse"
                aria-expanded
                className="ml-auto aria-expanded:bg-transparent"
                onClick={() => setCollapsed(true)}
              >
                <ChevronLeftDouble
                  className="size-4 text-muted-foreground"
                  strokeWidth={1.6}
                />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Print conversation"
                title="Print conversation"
                disabled={!canPrint || printing}
                onClick={onPrint}
              >
                {printing ? (
                  <Loading01
                    className="size-4 animate-spin text-muted-foreground"
                    strokeWidth={1.6}
                  />
                ) : (
                  <Printer
                    className="size-4 text-muted-foreground"
                    strokeWidth={1.6}
                  />
                )}
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={searching ? "Close search" : "Search chats"}
                title="Search chats"
                onClick={() => {
                  if (searching) {
                    closeSearch();
                  } else {
                    setSearching(true);
                  }
                }}
              >
                <SearchMd
                  className="size-4 text-muted-foreground"
                  strokeWidth={1.6}
                />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="New chat"
                title="New chat"
                onClick={onCreate}
              >
                <Plus className="size-4" strokeWidth={1.6} />
              </Button>
            </div>

            <AnimatePresence initial={false}>
              {searching && (
                <motion.div
                  key="search"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18, ease: [0.4, 0, 0.2, 1] }}
                  className="shrink-0 overflow-hidden border-b"
                >
                  <div className="relative px-3 py-2">
                    <input
                      autoFocus
                      type="text"
                      value={query}
                      onChange={(e) => updateQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") closeSearch();
                      }}
                      placeholder="Search chats by topic or message…"
                      className="h-8 w-full rounded-md border border-border bg-background pr-8 pl-2.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
                    />
                    {query && (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Clear search"
                        title="Clear search"
                        className="absolute top-1/2 right-4 size-6 -translate-y-1/2"
                        onClick={() => updateQuery("")}
                      >
                        <XClose
                          className="size-4 text-muted-foreground"
                          strokeWidth={1.6}
                        />
                      </Button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="slim-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
              <div className="space-y-1">
                {sorted.map((c) => {
                  const isActive = activeId === c.id;
                  const isDeleting = deletingId === c.id;
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        "group relative rounded-lg transition-colors hover:bg-muted/60",
                        isActive && "bg-muted"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onSelect(c.id)}
                        title={c.title}
                        className="flex w-full min-w-0 items-center px-2.5 py-2.5 text-left"
                      >
                        <span
                          className={cn(
                            "block w-full overflow-hidden whitespace-nowrap text-[13.5px] leading-5 font-normal",
                            "[mask-image:linear-gradient(to_right,black_90%,transparent_100%)]",
                            "group-hover:[mask-image:linear-gradient(to_right,black_78%,transparent_92%)]",
                            "group-focus-within:[mask-image:linear-gradient(to_right,black_78%,transparent_92%)]",
                            isActive
                              ? "text-foreground"
                              : "text-foreground/85 group-hover:text-foreground"
                          )}
                        >
                          {c.title}
                        </span>
                      </button>

                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        disabled={isDeleting}
                        aria-label="Delete conversation"
                        onClick={() => onDelete(c.id)}
                        className="absolute inset-y-0 right-1 my-auto size-6 text-muted-foreground opacity-45 transition-opacity hover:bg-transparent hover:text-error focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        {isDeleting ? (
                          <Loading01
                            className="size-3.5 animate-spin"
                            strokeWidth={1.6}
                          />
                        ) : (
                          <XClose className="size-3.5" strokeWidth={1.6} />
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
              {loading ? (
                <ConversationListSkeleton />
              ) : (
                sorted.length === 0 && (
                  <p className="px-2.5 py-4 text-xs text-muted-foreground">
                    {query.trim()
                      ? "No chats mention that."
                      : "No conversations yet."}
                  </p>
                )
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
