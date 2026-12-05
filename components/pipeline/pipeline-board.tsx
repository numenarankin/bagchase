"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "framer-motion";
import { Plus } from "@untitledui/icons";
import { cn } from "@/lib/utils";
import {
  INITIAL_PIPELINE_CARDS,
  PIPELINE_COLUMNS,
  PIPELINE_TRACKS,
  type KanbanColumnDef,
  type KanbanStage,
  type PipelineCard,
  type PipelineTrackKey,
} from "@/lib/pipeline/data";
import { StageMark } from "@/components/pipeline/stage-icons";
import {
  PipelineCardItem,
  PipelineCardSurface,
} from "@/components/pipeline/pipeline-card";
import {
  PipelineToolbar,
  type GroupByMode,
  type PipelineFilters,
} from "@/components/pipeline/pipeline-toolbar";
import { OpportunityDetailPanel } from "@/components/pipeline/opportunity-detail-panel";
import { AddOpportunityDialog } from "@/components/pipeline/add-opportunity-dialog";

interface DropTarget {
  stage: KanbanStage;
  trackKey: PipelineTrackKey | null;
  index: number;
}

interface ActivePointerDrag {
  card: PipelineCard;
  width: number;
  offsetX: number;
  offsetY: number;
}

function moveCardInList(
  list: PipelineCard[],
  cardId: string,
  targetStage: KanbanStage,
  targetTrackKey: PipelineTrackKey | null,
  targetIndexInBucket: number
): PipelineCard[] {
  const existing = list.find((c) => c.id === cardId);
  if (!existing) return list;

  const stageChanged = existing.stage !== targetStage;
  const trackChanged = targetTrackKey !== null && existing.trackKey !== targetTrackKey;

  const updated: PipelineCard = {
    ...existing,
    stage: targetStage,
    trackKey: targetTrackKey ?? existing.trackKey,
    lastActivityLabel: stageChanged || trackChanged ? "Just now" : existing.lastActivityLabel,
    activity: stageChanged
      ? [
          {
            id: `move-${Date.now()}`,
            kind: "stage",
            actor: "You",
            message: `Moved from ${existing.stage} → ${targetStage}.`,
            timestamp: "Just now",
          },
          ...existing.activity,
        ]
      : existing.activity,
  };

  const without = list.filter((c) => c.id !== cardId);

  let seenInBucket = 0;
  let insertAt = without.length;
  for (let i = 0; i < without.length; i++) {
    const item = without[i];
    const matchesBucket =
      item.stage === targetStage &&
      (targetTrackKey === null || item.trackKey === targetTrackKey);
    if (matchesBucket) {
      if (seenInBucket === targetIndexInBucket) {
        insertAt = i;
        break;
      }
      seenInBucket++;
      insertAt = i + 1;
    }
  }

  const next = [...without];
  next.splice(insertAt, 0, updated);
  return next;
}

function DropIndicator() {
  return (
    <div
      aria-hidden="true"
      className="my-0.5 h-0.5 w-full rounded-full bg-primary/90"
    />
  );
}

export function PipelineBoard() {
  const prefersReducedMotion = useReducedMotion() ?? false;
  const searchParams = useSearchParams();
  const paramCardId = searchParams.get("card");

  const [cards, setCards] = useState<PipelineCard[]>(INITIAL_PIPELINE_CARDS);
  const [groupBy, setGroupBy] = useState<GroupByMode>("stage");
  const [filters, setFilters] = useState<PipelineFilters>({
    query: "",
    remotes: [],
    priorities: [],
    compRange: null,
    signals: [],
  });

  const [selectionOverride, setSelectionOverride] = useState<{
    forParam: string | null;
    cardId: string | null;
  } | null>(null);

  const selectedCardId =
    selectionOverride && selectionOverride.forParam === paramCardId
      ? selectionOverride.cardId
      : paramCardId && cards.some((c) => c.id === paramCardId)
        ? paramCardId
        : null;

  const setSelectedCardId = useCallback(
    (cardId: string | null) => {
      setSelectionOverride({ forParam: paramCardId, cardId });
    },
    [paramCardId]
  );

  const [focusedCardId, setFocusedCardId] = useState<string | null>(() => {
    if (paramCardId && INITIAL_PIPELINE_CARDS.some((c) => c.id === paramCardId)) {
      return paramCardId;
    }
    return INITIAL_PIPELINE_CARDS[0]?.id ?? null;
  });
  const [keyboardLift, setKeyboardLift] = useState<{
    cardId: string;
    originCards: PipelineCard[];
  } | null>(null);
  const [addDialogStage, setAddDialogStage] = useState<KanbanStage | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const [pointerDrag, setPointerDrag] = useState<ActivePointerDrag | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  const suppressClickRef = useRef(false);

  const boardScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawTilt = useMotionValue(0);
  const springTilt = useSpring(rawTilt, {
    stiffness: 380,
    damping: 32,
    mass: 0.6,
  });

  const announce = useCallback((msg: string) => {
    setAnnouncement("");
    requestAnimationFrame(() => setAnnouncement(msg));
  }, []);

  const registerCardRef = useCallback(
    (cardId: string, el: HTMLButtonElement | null) => {
      if (el) {
        cardRefs.current.set(cardId, el);
      } else {
        cardRefs.current.delete(cardId);
      }
    },
    []
  );

  const visibleCards = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return cards.filter((card) => {
      if (
        filters.remotes.length > 0 &&
        !filters.remotes.includes(card.remoteStatus)
      ) {
        return false;
      }
      if (
        filters.priorities.length > 0 &&
        !filters.priorities.includes(card.priority)
      ) {
        return false;
      }
      if (
        filters.compRange !== null &&
        (card.targetComp < filters.compRange[0] ||
          card.targetComp > filters.compRange[1])
      ) {
        return false;
      }
      if (filters.signals.length > 0) {
        for (const sig of filters.signals) {
          if (sig === "top-match" && card.matchScore < 90) return false;
          if (
            sig === "follow-up" &&
            (!card.followUp ||
              card.followUp.state === "done" ||
              card.followUp.state === "scheduled")
          ) {
            return false;
          }
          if (sig === "warm-path" && card.warmPaths === 0) return false;
          if (sig === "replied" && !card.responded) return false;
        }
      }
      if (q) {
        const hay = `${card.company} ${card.role} ${card.location} ${card.code} ${card.topConnection}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [cards, filters]);

  const cardsByStage = useMemo(() => {
    const map = new Map<KanbanStage, PipelineCard[]>();
    for (const col of PIPELINE_COLUMNS) {
      map.set(col.id, []);
    }
    for (const c of visibleCards) {
      map.get(c.stage)?.push(c);
    }
    return map;
  }, [visibleCards]);

  const visibleTracks = PIPELINE_TRACKS;

  const orderedVisibleCards = useMemo(() => {
    const out: PipelineCard[] = [];
    for (const col of PIPELINE_COLUMNS) {
      out.push(...(cardsByStage.get(col.id) ?? []));
    }
    return out;
  }, [cardsByStage]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === selectedCardId) ?? null,
    [cards, selectedCardId]
  );

  const selectedVisibleIndex = useMemo(
    () => orderedVisibleCards.findIndex((c) => c.id === selectedCardId),
    [orderedVisibleCards, selectedCardId]
  );

  const effectiveFocusedCardId = useMemo(() => {
    if (orderedVisibleCards.length === 0) return null;
    if (focusedCardId && orderedVisibleCards.some((c) => c.id === focusedCardId)) {
      return focusedCardId;
    }
    return orderedVisibleCards[0].id;
  }, [orderedVisibleCards, focusedCardId]);

  const handleUpdateCard = useCallback(
    (cardId: string, updater: (prev: PipelineCard) => PipelineCard) => {
      setCards((prev) => prev.map((c) => (c.id === cardId ? updater(c) : c)));
    },
    []
  );

  const handleDeleteCard = useCallback(
    (cardId: string) => {
      const target = cards.find((c) => c.id === cardId);
      setCards((prev) => prev.filter((c) => c.id !== cardId));
      setSelectedCardId(null);
      if (target) {
        announce(`Removed ${target.company} ${target.role} from pipeline`);
      }
    },
    [cards, announce, setSelectedCardId]
  );

  const handleCreateCard = useCallback(
    (card: PipelineCard) => {
      setCards((prev) => [card, ...prev]);
      setSelectedCardId(card.id);
      setFocusedCardId(card.id);
      announce(`Created ${card.company} ${card.role} in ${card.stage}`);
    },
    [announce, setSelectedCardId]
  );

  const handleCloseDetails = useCallback(() => {
    const returnId = selectedCardId;
    setSelectedCardId(null);
    if (returnId) {
      requestAnimationFrame(() => {
        cardRefs.current.get(returnId)?.focus();
      });
    }
  }, [selectedCardId, setSelectedCardId]);

  // ── Pointer Drag & Drop ──────────────────────────────────────────────
  const computeDropTarget = useCallback(
    (clientX: number, clientY: number, draggedId: string): DropTarget | null => {
      const buckets = document.querySelectorAll<HTMLElement>("[data-drop-bucket]");
      let matched: HTMLElement | null = null;
      let bestDist = Infinity;

      for (const el of buckets) {
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          matched = el;
          break;
        }
        const cx = Math.max(rect.left, Math.min(clientX, rect.right));
        const cy = Math.max(rect.top, Math.min(clientY, rect.bottom));
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist && dist < 140) {
          bestDist = dist;
          matched = el;
        }
      }

      if (!matched) return null;

      const stage = matched.dataset.dropStage as KanbanStage;
      const trackAttr = matched.dataset.dropTrack;
      const trackKey = trackAttr ? (trackAttr as PipelineTrackKey) : null;

      const cardNodes = matched.querySelectorAll<HTMLElement>("[data-card-id]");
      let index = 0;
      for (const node of cardNodes) {
        if (node.dataset.cardId === draggedId) continue;
        const r = node.getBoundingClientRect();
        if (clientY > r.top + r.height / 2) {
          index++;
        } else {
          break;
        }
      }

      return { stage, trackKey, index };
    },
    []
  );

  const handleCardPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, card: PipelineCard) => {
      if (e.button !== 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const offsetX = startX - rect.left;
      const offsetY = startY - rect.top;
      let started = false;
      let lastX = startX;
      let tiltTimer = 0;

      function onMove(ev: PointerEvent) {
        if (!started) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
          started = true;
          suppressClickRef.current = true;
          setKeyboardLift(null);
          rawX.set(ev.clientX - offsetX);
          rawY.set(ev.clientY - offsetY);
          setPointerDrag({ card, width: rect.width, offsetX, offsetY });
          document.body.style.userSelect = "none";
          document.body.style.cursor = "grabbing";
        }

        rawX.set(ev.clientX - offsetX);
        rawY.set(ev.clientY - offsetY);

        if (!prefersReducedMotion) {
          const vx = ev.clientX - lastX;
          rawTilt.set(Math.max(-5, Math.min(5, vx * 0.38)));
          window.clearTimeout(tiltTimer);
          tiltTimer = window.setTimeout(() => rawTilt.set(0), 70);
        }
        lastX = ev.clientX;

        const nextTarget = computeDropTarget(ev.clientX, ev.clientY, card.id);
        dropTargetRef.current = nextTarget;
        setDropTarget(nextTarget);

        const scroller = boardScrollRef.current;
        if (scroller) {
          const sRect = scroller.getBoundingClientRect();
          if (ev.clientX < sRect.left + 72) {
            scroller.scrollLeft -= 14;
          } else if (ev.clientX > sRect.right - 72) {
            scroller.scrollLeft += 14;
          }
        }
      }

      function cleanup() {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onEsc);
        window.clearTimeout(tiltTimer);
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        rawTilt.set(0);
      }

      function onUp() {
        cleanup();
        if (started) {
          const target = dropTargetRef.current;
          if (target) {
            setCards((prev) =>
              moveCardInList(
                prev,
                card.id,
                target.stage,
                target.trackKey,
                target.index
              )
            );
            announce(`Moved ${card.company} ${card.role} to ${target.stage}`);
          }
          setPointerDrag(null);
          setDropTarget(null);
          dropTargetRef.current = null;
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 50);
        }
      }

      function onCancel() {
        cleanup();
        if (started) {
          setPointerDrag(null);
          setDropTarget(null);
          dropTargetRef.current = null;
          suppressClickRef.current = false;
        }
      }

      function onEsc(ev: KeyboardEvent) {
        if (ev.key === "Escape") {
          ev.preventDefault();
          onCancel();
        }
      }

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onEsc);
    },
    [announce, computeDropTarget, prefersReducedMotion, rawTilt, rawX, rawY]
  );

  const handleCardClick = useCallback(
    (card: PipelineCard) => {
      if (suppressClickRef.current) return;
      setFocusedCardId(card.id);
      setSelectedCardId(card.id);
    },
    [setSelectedCardId]
  );

  // ── Keyboard Shortcuts & Board Navigation ────────────────────────────
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (isEditing || addDialogStage !== null) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }
      if ((e.key === "c" || e.key === "C") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setAddDialogStage("Saved");
        return;
      }

      if (selectedCardId) {
        if (e.key === "Escape") {
          e.preventDefault();
          handleCloseDetails();
        }
        return;
      }

      if (!effectiveFocusedCardId) return;
      const focusedCard = visibleCards.find((c) => c.id === effectiveFocusedCardId);
      if (!focusedCard) return;

      if (e.key === " ") {
        e.preventDefault();
        if (keyboardLift?.cardId === focusedCard.id) {
          setKeyboardLift(null);
          announce(`Dropped ${focusedCard.company} in ${focusedCard.stage}`);
        } else {
          setKeyboardLift({ cardId: focusedCard.id, originCards: cards });
          announce(`Picked up ${focusedCard.company} ${focusedCard.role}.`);
        }
        return;
      }

      if (e.key === "Enter") {
        if (keyboardLift) {
          e.preventDefault();
          setKeyboardLift(null);
          announce(`Dropped ${focusedCard.company} in ${focusedCard.stage}`);
        } else if (document.activeElement === cardRefs.current.get(focusedCard.id)) {
          e.preventDefault();
          setSelectedCardId(focusedCard.id);
        }
        return;
      }

      if (e.key === "Escape" && keyboardLift) {
        e.preventDefault();
        setCards(keyboardLift.originCards);
        setKeyboardLift(null);
        return;
      }

      if (
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight"
      ) {
        const activeInsideBoard =
          keyboardLift !== null ||
          (boardScrollRef.current?.contains(document.activeElement) ?? false);
        if (!activeInsideBoard) return;

        e.preventDefault();
        const colIdx = PIPELINE_COLUMNS.findIndex((c) => c.id === focusedCard.stage);
        const bucketCards = visibleCards.filter(
          (c) =>
            c.stage === focusedCard.stage &&
            (groupBy === "stage" || c.trackKey === focusedCard.trackKey)
        );
        const posInBucket = bucketCards.findIndex((c) => c.id === focusedCard.id);

        if (keyboardLift) {
          if (e.shiftKey && groupBy === "track" && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            const laneIdx = visibleTracks.findIndex((t) => t.key === focusedCard.trackKey);
            const nextLaneIdx =
              e.key === "ArrowUp"
                ? Math.max(0, laneIdx - 1)
                : Math.min(visibleTracks.length - 1, laneIdx + 1);
            const nextTrack = visibleTracks[nextLaneIdx];
            if (nextTrack && nextTrack.key !== focusedCard.trackKey) {
              setCards((prev) =>
                moveCardInList(prev, focusedCard.id, focusedCard.stage, nextTrack.key, 0)
              );
              requestAnimationFrame(() => cardRefs.current.get(focusedCard.id)?.focus());
            }
            return;
          }

          if (e.key === "ArrowUp" && posInBucket > 0) {
            setCards((prev) =>
              moveCardInList(
                prev,
                focusedCard.id,
                focusedCard.stage,
                groupBy === "track" ? focusedCard.trackKey : null,
                posInBucket - 1
              )
            );
          } else if (e.key === "ArrowDown" && posInBucket < bucketCards.length - 1) {
            setCards((prev) =>
              moveCardInList(
                prev,
                focusedCard.id,
                focusedCard.stage,
                groupBy === "track" ? focusedCard.trackKey : null,
                posInBucket + 1
              )
            );
          } else if (e.key === "ArrowLeft" && colIdx > 0) {
            setCards((prev) =>
              moveCardInList(
                prev,
                focusedCard.id,
                PIPELINE_COLUMNS[colIdx - 1].id,
                groupBy === "track" ? focusedCard.trackKey : null,
                0
              )
            );
          } else if (e.key === "ArrowRight" && colIdx < PIPELINE_COLUMNS.length - 1) {
            setCards((prev) =>
              moveCardInList(
                prev,
                focusedCard.id,
                PIPELINE_COLUMNS[colIdx + 1].id,
                groupBy === "track" ? focusedCard.trackKey : null,
                0
              )
            );
          }
          requestAnimationFrame(() => cardRefs.current.get(focusedCard.id)?.focus());
          return;
        }

        let nextCard: PipelineCard | undefined;
        if (e.key === "ArrowUp" && posInBucket > 0) {
          nextCard = bucketCards[posInBucket - 1];
        } else if (e.key === "ArrowDown" && posInBucket < bucketCards.length - 1) {
          nextCard = bucketCards[posInBucket + 1];
        } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          const dir = e.key === "ArrowLeft" ? -1 : 1;
          for (
            let c = colIdx + dir;
            c >= 0 && c < PIPELINE_COLUMNS.length;
            c += dir
          ) {
            const stageId = PIPELINE_COLUMNS[c].id;
            const candidates = visibleCards.filter(
              (item) =>
                item.stage === stageId &&
                (groupBy === "stage" || item.trackKey === focusedCard.trackKey)
            );
            if (candidates.length > 0) {
              nextCard = candidates[Math.min(posInBucket, candidates.length - 1)];
              break;
            }
          }
        }

        if (nextCard) {
          setFocusedCardId(nextCard.id);
          requestAnimationFrame(() => cardRefs.current.get(nextCard!.id)?.focus());
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    addDialogStage,
    announce,
    cards,
    effectiveFocusedCardId,
    groupBy,
    handleCloseDetails,
    keyboardLift,
    selectedCardId,
    setSelectedCardId,
    visibleCards,
    visibleTracks,
  ]);

  const nextCodeNumber = useMemo(() => {
    let maxNum = 114;
    for (const c of cards) {
      const m = c.code.match(/(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number.parseInt(m[1], 10));
    }
    return maxNum + 1;
  }, [cards]);

  function renderColumnHeader(col: KanbanColumnDef, stageCards: PipelineCard[]) {
    const count = stageCards.length;
    const overLimit = col.wipLimit !== undefined && count > col.wipLimit;

    return (
      <div className="group/col flex shrink-0 items-center justify-between gap-2 px-1.5 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <StageMark stage={col.id} className="size-3" />
          <h2 className="truncate text-xs font-medium text-foreground/90">
            {col.title}
          </h2>
          <span
            className={cn(
              "font-mono text-[11px] tabular-nums",
              overLimit ? "text-destructive" : "text-muted-foreground/70"
            )}
          >
            {col.wipLimit !== undefined ? `${count}/${col.wipLimit}` : count}
          </span>
        </div>

        <button
          type="button"
          aria-label={`Add opportunity to ${col.title}`}
          onClick={() => setAddDialogStage(col.id)}
          className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground/60 opacity-0 transition-opacity group-hover/col:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
        >
          <Plus className="size-3.5" strokeWidth={1.7} />
        </button>
      </div>
    );
  }

  function renderCardBucket(
    stage: KanbanStage,
    bucketCards: PipelineCard[],
    trackKey: PipelineTrackKey | null
  ) {
    const isDropHere =
      pointerDrag !== null &&
      dropTarget?.stage === stage &&
      dropTarget.trackKey === trackKey;

    const visibleNonDragged = pointerDrag
      ? bucketCards.filter((c) => c.id !== pointerDrag.card.id)
      : bucketCards;

    return (
      <div
        data-drop-bucket="true"
        data-drop-stage={stage}
        data-drop-track={trackKey ?? ""}
        className={cn(
          "flex flex-1 flex-col gap-2 rounded-lg p-1 transition-colors",
          isDropHere && "bg-primary/5"
        )}
      >
        {bucketCards.length === 0 ? (
          <div
            className={cn(
              "flex min-h-[64px] flex-1 items-center justify-center rounded-lg text-xs transition-colors",
              isDropHere
                ? "border border-dashed border-primary/45 text-primary"
                : "text-muted-foreground/30"
            )}
          >
            {isDropHere ? stage : "—"}
          </div>
        ) : (
          <>
            {bucketCards.map((card) => {
              const nonDraggedIdx = visibleNonDragged.findIndex(
                (c) => c.id === card.id
              );
              const showBefore =
                isDropHere &&
                nonDraggedIdx !== -1 &&
                dropTarget?.index === nonDraggedIdx;

              return (
                <div key={card.id} className="flex flex-col gap-1.5">
                  {showBefore && <DropIndicator />}
                  <PipelineCardItem
                    card={card}
                    isSelected={selectedCardId === card.id}
                    isDragging={pointerDrag?.card.id === card.id}
                    isKeyboardLifted={keyboardLift?.cardId === card.id}
                    isFocused={effectiveFocusedCardId === card.id}
                    reducedMotion={prefersReducedMotion}
                    onPointerDown={handleCardPointerDown}
                    onClick={handleCardClick}
                    onFocus={setFocusedCardId}
                    registerRef={registerCardRef}
                  />
                </div>
              );
            })}
            {isDropHere &&
              dropTarget &&
              dropTarget.index >= visibleNonDragged.length && <DropIndicator />}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      <PipelineToolbar
        filters={filters}
        onFiltersChange={setFilters}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        searchInputRef={searchInputRef}
        onOpenAdd={() => setAddDialogStage("Saved")}
        reducedMotion={prefersReducedMotion}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={boardScrollRef}
          className="quiet-scrollbar flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden"
        >
          {groupBy === "stage" ? (
            /* ── Minimal Open Columns View ─────────────────────────── */
            <div className="flex h-full min-w-max gap-5 px-4 pt-5 pb-4 md:px-6">
              {PIPELINE_COLUMNS.map((col) => {
                const stageCards = cardsByStage.get(col.id) ?? [];
                return (
                  <section
                    key={col.id}
                    aria-label={`${col.title} stage`}
                    className="flex h-full w-[288px] shrink-0 flex-col"
                  >
                    {renderColumnHeader(col, stageCards)}
                    <div className="quiet-scrollbar -mx-1 flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-6">
                      {renderCardBucket(col.id, stageCards, null)}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            /* ── Minimal Track Swimlanes View ──────────────────────── */
            <div className="quiet-scrollbar flex h-full min-w-max flex-col overflow-y-auto px-4 pt-4 pb-8 md:px-6">
              <div className="sticky top-0 z-10 mb-2 flex gap-5 border-b border-border/50 bg-background/95 pt-1 pb-1 backdrop-blur-sm">
                {PIPELINE_COLUMNS.map((col) => {
                  const stageCards = cardsByStage.get(col.id) ?? [];
                  return (
                    <div key={col.id} className="w-[276px] shrink-0">
                      {renderColumnHeader(col, stageCards)}
                    </div>
                  );
                })}
              </div>

              <div className="divide-y divide-border/50">
                {visibleTracks.map((track) => {
                  const laneCards = visibleCards.filter(
                    (c) => c.trackKey === track.key
                  );
                  return (
                    <div key={track.key} className="py-4">
                      <div className="mb-2.5 flex items-center gap-2 px-1">
                        <span className="text-xs font-medium text-foreground/85">
                          {track.name}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground/70 tabular-nums">
                          {laneCards.length}
                        </span>
                      </div>

                      <div className="flex gap-5">
                        {PIPELINE_COLUMNS.map((col) => {
                          const cellCards = laneCards.filter(
                            (c) => c.stage === col.id
                          );
                          return (
                            <div
                              key={`${track.key}-${col.id}`}
                              className="flex w-[276px] shrink-0 flex-col"
                            >
                              {renderCardBucket(col.id, cellCards, track.key)}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <OpportunityDetailPanel
          card={selectedCard}
          onClose={handleCloseDetails}
          onPrev={() => {
            if (selectedVisibleIndex > 0) {
              const prev = orderedVisibleCards[selectedVisibleIndex - 1];
              setSelectedCardId(prev.id);
              setFocusedCardId(prev.id);
            }
          }}
          onNext={() => {
            if (
              selectedVisibleIndex >= 0 &&
              selectedVisibleIndex < orderedVisibleCards.length - 1
            ) {
              const next = orderedVisibleCards[selectedVisibleIndex + 1];
              setSelectedCardId(next.id);
              setFocusedCardId(next.id);
            }
          }}
          hasPrev={selectedVisibleIndex > 0}
          hasNext={
            selectedVisibleIndex >= 0 &&
            selectedVisibleIndex < orderedVisibleCards.length - 1
          }
          onUpdateCard={handleUpdateCard}
          onDeleteCard={handleDeleteCard}
          onAnnounce={announce}
          reducedMotion={prefersReducedMotion}
        />
      </div>

      {/* Physical Drag Overlay */}
      {pointerDrag && (
        <motion.div
          aria-hidden="true"
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: pointerDrag.width,
            x: rawX,
            y: rawY,
            rotate: prefersReducedMotion ? 0 : springTilt,
            scale: prefersReducedMotion ? 1 : 1.02,
            pointerEvents: "none",
            zIndex: 100,
          }}
        >
          <PipelineCardSurface card={pointerDrag.card} isOverlay />
        </motion.div>
      )}

      <AddOpportunityDialog
        open={addDialogStage !== null}
        defaultStage={addDialogStage ?? "Saved"}
        nextCodeNumber={nextCodeNumber}
        onClose={() => setAddDialogStage(null)}
        onCreate={handleCreateCard}
        reducedMotion={prefersReducedMotion}
      />
    </div>
  );
}
