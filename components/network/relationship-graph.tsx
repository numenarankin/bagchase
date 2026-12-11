"use client";

import { useMemo, useState } from "react";
import { Dataflow03, Plus, RefreshCw02, UploadCloud01 } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import {
  getPrimaryAffinityLabel,
  type CandidateNode,
  type GraphEdge,
  type NetworkContact,
  type WarmPathSummary,
} from "@/lib/network/data";
import { cn } from "@/lib/utils";

interface RelationshipGraphProps {
  candidateNode: CandidateNode;
  bridges: NetworkContact[];
  targets: NetworkContact[];
  edges: GraphEdge[];
  matchingIds: Set<string>;
  selectedId: string | null;
  warmPath: WarmPathSummary;
  totalContactsCount: number;
  graphWindowed: boolean;
  onSelectContact: (contactId: string) => void;
  onResetFilters: () => void;
  onSwitchToDirectory: () => void;
  onOpenIntegrations: () => void;
  onOpenAddContact: () => void;
}

interface PositionedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: "you" | "bridge" | "target";
  contact?: NetworkContact;
}

const VIEW_WIDTH = 960;
const ANCHOR_X = 94;
const BRIDGE_X = 378;
const TARGET_X = 735;

function distributeY(count: number, top: number, bottom: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [Math.round((top + bottom) / 2)];
  const step = (bottom - top) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(top + i * step));
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

function buildCubicPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string {
  const dx = (x2 - x1) * 0.48;
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

function getStatusColor(status: NetworkContact["outreachStatus"]): string {
  if (status === "Replied") return "#10b981";
  if (status === "Intro Requested" || status === "Sequenced") return "#f59e0b";
  if (status === "Draft Ready") return "var(--primary)";
  if (status === "Bounced") return "var(--destructive)";
  return "var(--muted-foreground)";
}

function getTierAccent(tier: NetworkContact["connectionTier"]): string {
  switch (tier) {
    case "direct_1st":
      return "#10b981";
    case "inferred_2nd_bridge":
      return "var(--primary)";
    case "shared_affinity":
      return "#f59e0b";
    case "cold":
    default:
      return "var(--muted-foreground)";
  }
}

export function RelationshipGraph({
  candidateNode,
  bridges,
  targets,
  edges,
  matchingIds,
  selectedId,
  warmPath,
  totalContactsCount,
  graphWindowed,
  onSelectContact,
  onResetFilters,
  onSwitchToDirectory,
  onOpenIntegrations,
  onOpenAddContact,
}: RelationshipGraphProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const activeNodeSet = useMemo(
    () => new Set(warmPath.nodeIds),
    [warmPath.nodeIds]
  );
  const activeEdgeSet = useMemo(
    () => new Set(warmPath.edgeIds),
    [warmPath.edgeIds]
  );

  // Cap SVG column density cleanly at 25 bridges + 25 targets for crisp layout
  const visibleBridges = useMemo(() => bridges.slice(0, 25), [bridges]);
  const visibleTargets = useMemo(() => targets.slice(0, 25), [targets]);

  const viewHeight = Math.max(
    590,
    Math.max(visibleBridges.length, visibleTargets.length) * 82 + 120
  );

  const positioned = useMemo(() => {
    const map = new Map<string, PositionedNode>();

    const anchorNode: PositionedNode = {
      id: candidateNode.id,
      x: ANCHOR_X,
      y: Math.round(viewHeight / 2),
      width: 136,
      height: 64,
      kind: "you",
    };
    map.set(anchorNode.id, anchorNode);

    const bridgeYs = distributeY(visibleBridges.length, 92, viewHeight - 64);
    visibleBridges.forEach((b, idx) => {
      map.set(b.id, {
        id: b.id,
        x: BRIDGE_X,
        y: bridgeYs[idx] ?? viewHeight / 2,
        width: 218,
        height: 58,
        kind: "bridge",
        contact: b,
      });
    });

    const targetTop = visibleTargets.length > 7 ? 72 : 92;
    const targetBottom =
      visibleTargets.length > 7 ? viewHeight - 44 : viewHeight - 64;
    const targetYs = distributeY(
      visibleTargets.length,
      targetTop,
      targetBottom
    );
    const targetHeight = visibleTargets.length > 7 ? 56 : 58;
    visibleTargets.forEach((t, idx) => {
      map.set(t.id, {
        id: t.id,
        x: TARGET_X,
        y: targetYs[idx] ?? viewHeight / 2,
        width: 234,
        height: targetHeight,
        kind: "target",
        contact: t,
      });
    });

    return {
      anchorNode,
      map,
      bridgeNodes: visibleBridges.map((b) => map.get(b.id)!),
      targetNodes: visibleTargets.map((t) => map.get(t.id)!),
    };
  }, [candidateNode.id, visibleBridges, visibleTargets, viewHeight]);

  const visibleEdges = useMemo(() => {
    return edges.filter(
      (e) => positioned.map.has(e.sourceId) && positioned.map.has(e.targetId)
    );
  }, [edges, positioned.map]);

  const hasSelection = Boolean(selectedId);
  const isEmpty = visibleBridges.length === 0 && visibleTargets.length === 0;
  const visibleNodeCount = visibleBridges.length + visibleTargets.length;
  const isTruncated =
    graphWindowed || totalContactsCount > visibleNodeCount;

  if (isEmpty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-background p-8 text-center">
        {totalContactsCount === 0 ? (
          <div className="flex max-w-lg flex-col items-center gap-3.5">
            <div className="flex size-11 items-center justify-center rounded-md border border-border/70 bg-muted/40 text-primary">
              <Dataflow03 className="size-5" strokeWidth={1.6} />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-heading text-base font-semibold tracking-tight text-foreground">
                Seed your relationship &amp; affinity graph
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Upload LinkedIn&apos;s official <code>Connections.csv</code>{" "}
                (zero ban risk) or add key contacts directly. BagChase maps
                1st-degree connections, inferred 2nd-degree bridges, and Shared
                Affinities (schools, past employers) against every open role.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              <Button
                type="button"
                size="sm"
                onClick={onOpenIntegrations}
                className="h-8 cursor-pointer gap-1.5 px-3.5 text-xs"
              >
                <UploadCloud01 className="size-3.5" strokeWidth={1.7} />
                Import LinkedIn Connections.csv
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onOpenAddContact}
                className="h-8 cursor-pointer gap-1.5 px-3.5 text-xs"
              >
                <Plus className="size-3.5" strokeWidth={1.8} />
                Add Contact
              </Button>
            </div>
            <div className="mt-2 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-3">
              <div className="rounded-md border border-border/60 bg-muted/20 p-2.5">
                <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  1st-Degree
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  LinkedIn CSV &amp; Gmail correspondents who work at target
                  companies today.
                </p>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/20 p-2.5">
                <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-primary">
                  2nd-Deg Bridges
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  Auto-inferred warm intro routes to execs, Chiefs of Staff, and
                  recruiters.
                </p>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/20 p-2.5">
                <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Shared Affinity
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                  Matches shared alma maters, past employers, and communities
                  for warm openers.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm font-medium text-foreground">
              No contacts match the active filters
            </p>
            <p className="max-w-xs text-xs text-muted-foreground">
              Adjust company, connection tier, role, or search terms to inspect
              warm paths.
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
              className="mt-1 h-7 cursor-pointer gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw02 className="size-3.5" strokeWidth={1.6} />
              Reset filters
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Top status line & legend */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-1 text-[11px] text-muted-foreground md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full bg-primary" />
          <span className="truncate font-mono text-[11px] text-foreground/90">
            {warmPath.hopsLabel}
          </span>
        </div>

        <div className="hidden shrink-0 items-center gap-3.5 xl:flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 rounded-full bg-emerald-500" />
            <span>1st-deg</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 rounded-full bg-primary" />
            <span>2nd-deg bridge</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-amber-500" />
            <span>Shared Affinity</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-1.5 rounded-full bg-muted-foreground/50" />
            <span>Cold</span>
          </span>
        </div>
      </div>

      {/* Large-graph windowing notice banner */}
      {isTruncated && (
        <div className="mx-4 mt-1 flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground md:mx-6">
          <span>
            Showing{" "}
            <strong className="font-mono text-foreground">
              {visibleNodeCount}
            </strong>{" "}
            highest-signal contacts in Graph
          </span>
          <button
            type="button"
            onClick={onSwitchToDirectory}
            className="cursor-pointer font-medium text-primary hover:underline"
          >
            View all {totalContactsCount.toLocaleString()} in Directory →
          </button>
        </div>
      )}

      {/* Full-height SVG canvas */}
      <div
        className={cn(
          "quiet-scrollbar relative flex min-h-0 flex-1 justify-center overflow-auto px-2 pb-3 md:px-4",
          viewHeight > 590 ? "items-start" : "items-center"
        )}
      >
        <svg
          viewBox={`0 0 ${VIEW_WIDTH} ${viewHeight}`}
          preserveAspectRatio="xMidYMid meet"
          style={
            viewHeight > 590
              ? { height: `${viewHeight}px`, minHeight: `${viewHeight}px` }
              : undefined
          }
          className={cn(
            "w-full min-w-[700px] select-none",
            viewHeight <= 590 && "h-full max-h-[680px] min-h-[420px]"
          )}
          role="img"
          aria-label="4-tier relationship and shared-affinity graph showing You, 1st-degree connections, 2nd-degree bridges, shared affinity matches, and cold targets"
        >
          <defs>
            <pattern
              id="bagchase-net-grid"
              width="24"
              height="24"
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx="1"
                cy="1"
                r="0.85"
                fill="var(--border)"
                opacity="0.55"
              />
            </pattern>

            <linearGradient
              id="bagchase-emerald-edge"
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="1" />
            </linearGradient>
          </defs>

          <rect
            x="0"
            y="0"
            width={VIEW_WIDTH}
            height={viewHeight}
            fill="url(#bagchase-net-grid)"
          />

          {/* Vertical tier hairlines */}
          <line
            x1={ANCHOR_X + 118}
            y1="40"
            x2={ANCHOR_X + 118}
            y2={viewHeight - 20}
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="2 5"
            opacity="0.4"
          />
          <line
            x1={BRIDGE_X + 158}
            y1="40"
            x2={BRIDGE_X + 158}
            y2={viewHeight - 20}
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="2 5"
            opacity="0.4"
          />

          {/* Column labels */}
          <text
            x={ANCHOR_X}
            y="26"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="9.5"
            fontWeight="500"
            letterSpacing="0.08em"
            opacity="0.75"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            YOU
          </text>
          <text
            x={BRIDGE_X}
            y="26"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="9.5"
            fontWeight="500"
            letterSpacing="0.08em"
            opacity="0.75"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            1ST-DEGREE GRAPH · {visibleBridges.length}
          </text>
          <text
            x={TARGET_X}
            y="26"
            textAnchor="middle"
            fill="var(--muted-foreground)"
            fontSize="9.5"
            fontWeight="500"
            letterSpacing="0.08em"
            opacity="0.75"
            style={{ fontFamily: "var(--font-mono)" }}
          >
            TARGETS &amp; AFFINITIES · {visibleTargets.length}
          </text>

          {/* Layer 1: Inactive / alternate edges */}
          <g>
            {visibleEdges
              .filter((e) => !activeEdgeSet.has(e.id))
              .map((edge) => {
                const src = positioned.map.get(edge.sourceId);
                const dst = positioned.map.get(edge.targetId);
                if (!src || !dst) return null;

                const x1 = src.x + src.width / 2;
                const y1 = src.y;
                const x2 = dst.x - dst.width / 2;
                const y2 = dst.y;
                const pathD = buildCubicPath(x1, y1, x2, y2);

                const isSharedAffinity = edge.kind === "shared_affinity";
                const isHoverRelated =
                  hoveredId !== null &&
                  (edge.sourceId === hoveredId || edge.targetId === hoveredId);
                const isAlternateForSelected =
                  selectedId !== null && edge.targetId === selectedId;

                const stroke = isSharedAffinity
                  ? "#f59e0b"
                  : isAlternateForSelected
                    ? "var(--primary)"
                    : isHoverRelated
                      ? "var(--foreground)"
                      : "var(--muted-foreground)";

                const opacity = isAlternateForSelected
                  ? 0.48
                  : isHoverRelated
                    ? 0.55
                    : hasSelection
                      ? isSharedAffinity
                        ? 0.25
                        : 0.14
                      : isSharedAffinity
                        ? 0.52
                        : 0.3;

                return (
                  <path
                    key={edge.id}
                    d={pathD}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={
                      isSharedAffinity || isAlternateForSelected ? 1.4 : 1.1
                    }
                    strokeDasharray={
                      isSharedAffinity
                        ? "5 4"
                        : isAlternateForSelected
                          ? "4 4"
                          : undefined
                    }
                    opacity={opacity}
                    style={{
                      transition: "opacity 180ms ease, stroke 180ms ease",
                    }}
                  />
                );
              })}
          </g>

          {/* Layer 2: Active warm-path / shared-affinity edges */}
          <g>
            {visibleEdges
              .filter((e) => activeEdgeSet.has(e.id))
              .map((edge) => {
                const src = positioned.map.get(edge.sourceId);
                const dst = positioned.map.get(edge.targetId);
                if (!src || !dst) return null;

                const x1 = src.x + src.width / 2;
                const y1 = src.y;
                const x2 = dst.x - dst.width / 2;
                const y2 = dst.y;
                const pathD = buildCubicPath(x1, y1, x2, y2);
                const isSharedAffinity = edge.kind === "shared_affinity";
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isSharedAffinity ? "#f59e0b" : "var(--primary)"}
                      strokeWidth={5.5}
                      strokeLinecap="round"
                      opacity={0.14}
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={
                        isSharedAffinity
                          ? "#f59e0b"
                          : "url(#bagchase-emerald-edge)"
                      }
                      strokeWidth={2}
                      strokeDasharray={isSharedAffinity ? "6 4" : undefined}
                      strokeLinecap="round"
                    />
                    <circle
                      cx={x1}
                      cy={y1}
                      r="3"
                      fill={isSharedAffinity ? "#f59e0b" : "var(--primary)"}
                    />
                    <circle
                      cx={x2}
                      cy={y2}
                      r="3"
                      fill={isSharedAffinity ? "#f59e0b" : "#10b981"}
                    />
                    {isSharedAffinity && edge.affinityLabel && (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <rect
                          x="-66"
                          y="-11"
                          width="132"
                          height="22"
                          rx="11"
                          fill="var(--card)"
                          stroke="#f59e0b"
                          strokeWidth="1.15"
                        />
                        <text
                          x="0"
                          y="3.5"
                          textAnchor="middle"
                          fill="#d97706"
                          fontSize="9.5"
                          fontWeight="600"
                          style={{ fontFamily: "var(--font-mono)" }}
                        >
                          {truncateText(edge.affinityLabel, 18)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
          </g>

          {/* Layer 3: Real User Anchor ("You") Node */}
          <g
            transform={`translate(${positioned.anchorNode.x - positioned.anchorNode.width / 2}, ${positioned.anchorNode.y - positioned.anchorNode.height / 2})`}
          >
            <rect
              x="0"
              y="0"
              width={positioned.anchorNode.width}
              height={positioned.anchorNode.height}
              rx="8"
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth="1.25"
              strokeOpacity="0.65"
            />
            <circle
              cx="26"
              cy={positioned.anchorNode.height / 2}
              r="13"
              fill="var(--primary)"
              opacity="0.14"
            />
            <text
              x="26"
              y={positioned.anchorNode.height / 2 + 3.5}
              textAnchor="middle"
              fill="var(--primary)"
              fontSize="10"
              fontWeight="600"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              {candidateNode.initials}
            </text>
            <text
              x="47"
              y="26"
              fill="var(--foreground)"
              fontSize="12"
              fontWeight="600"
            >
              You
            </text>
            <text
              x="47"
              y="41"
              fill="var(--muted-foreground)"
              fontSize="9.5"
            >
              {truncateText(candidateNode.name, 14)}
            </text>
            {candidateNode.affiliationLabels.length > 0 && (
              <text
                x="47"
                y="54"
                fill="#d97706"
                fontSize="8.5"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {truncateText(candidateNode.affiliationLabels.join(" · "), 16)}
              </text>
            )}
          </g>

          {/* Layer 4: Contact Nodes */}
          {[...positioned.bridgeNodes, ...positioned.targetNodes].map(
            (node) => {
              const contact = node.contact;
              if (!contact) return null;

              const isSelected = selectedId === node.id;
              const isOnPath = activeNodeSet.has(node.id);
              const isHovered = hoveredId === node.id;
              const isDirectFilterMatch = matchingIds.has(node.id);
              const dimmed = hasSelection && !isOnPath && !isHovered;

              const tierAccent = getTierAccent(contact.connectionTier);
              const borderStroke = isSelected
                ? tierAccent
                : isOnPath
                  ? tierAccent
                  : isHovered
                    ? "var(--foreground)"
                    : "var(--border)";

              const strokeWidth = isSelected ? 1.5 : isOnPath ? 1.25 : 1;
              const strokeOpacity = isSelected
                ? 0.95
                : isOnPath
                  ? 0.7
                  : isHovered
                    ? 0.4
                    : 0.8;

              const nodeOpacity = dimmed
                ? 0.32
                : !isDirectFilterMatch && !isOnPath
                  ? 0.62
                  : 1;

              const statusDotColor = getStatusColor(contact.outreachStatus);
              const cy = node.height / 2;
              const affinityLabel =
                contact.connectionTier === "shared_affinity"
                  ? getPrimaryAffinityLabel(contact)
                  : null;
              const displayScore =
                contact.connectionTier === "shared_affinity" ||
                contact.connectionTier === "cold"
                  ? contact.affinityScore
                  : contact.strength;

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x - node.width / 2}, ${node.y - node.height / 2})`}
                  onClick={() => onSelectContact(node.id)}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectContact(node.id);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${contact.name}, ${contact.title} at ${contact.company}, ${contact.connectionTier}`}
                  style={{
                    cursor: "pointer",
                    opacity: nodeOpacity,
                    transition: "opacity 180ms ease",
                  }}
                >
                  {isSelected && (
                    <rect
                      x="-3"
                      y="-3"
                      width={node.width + 6}
                      height={node.height + 6}
                      rx="10"
                      fill={tierAccent}
                      opacity={0.14}
                    />
                  )}

                  <rect
                    x="0"
                    y="0"
                    width={node.width}
                    height={node.height}
                    rx="8"
                    fill="var(--card)"
                    stroke={borderStroke}
                    strokeWidth={strokeWidth}
                    strokeOpacity={strokeOpacity}
                  />

                  {/* Tier left accent bar */}
                  <rect
                    x="0"
                    y="8"
                    width="3"
                    height={node.height - 16}
                    rx="1.5"
                    fill={tierAccent}
                    opacity={contact.connectionTier === "cold" ? 0.35 : 0.85}
                  />

                  {/* Initials avatar */}
                  <circle
                    cx="25"
                    cy={cy}
                    r="12"
                    fill={isOnPath ? tierAccent : "var(--muted)"}
                    opacity={isOnPath ? 0.16 : 1}
                  />
                  <text
                    x="25"
                    y={cy + 3.5}
                    textAnchor="middle"
                    fill={isOnPath ? tierAccent : "var(--muted-foreground)"}
                    fontSize="9.5"
                    fontWeight="600"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {contact.initials}
                  </text>

                  {/* Contact name */}
                  <text
                    x="44"
                    y={cy - 4}
                    fill="var(--foreground)"
                    fontSize="11.5"
                    fontWeight="500"
                  >
                    {truncateText(contact.name, 17)}
                  </text>

                  {/* Subtitle: company · affinity or role */}
                  <text
                    x="44"
                    y={cy + 10.5}
                    fill={
                      affinityLabel ? "#d97706" : "var(--muted-foreground)"
                    }
                    fontSize="9.5"
                  >
                    {truncateText(
                      affinityLabel
                        ? `${contact.company} · ${affinityLabel}`
                        : `${contact.company} · ${contact.roleCategory}`,
                      23
                    )}
                  </text>

                  {/* Score */}
                  <text
                    x={node.width - 12}
                    y={cy - 4}
                    textAnchor="end"
                    fill={isOnPath ? tierAccent : "var(--muted-foreground)"}
                    fontSize="10.5"
                    fontWeight={isOnPath ? "600" : "500"}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {displayScore}
                  </text>

                  {/* Status dot */}
                  <circle
                    cx={node.width - 15}
                    cy={cy + 9}
                    r="2.75"
                    fill={statusDotColor}
                    opacity={
                      contact.outreachStatus === "Not Contacted" ? 0.3 : 0.95
                    }
                  />
                </g>
              );
            }
          )}
        </svg>
      </div>
    </div>
  );
}
