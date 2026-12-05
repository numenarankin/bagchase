"use client";

import { useMemo, useState } from "react";
import { RefreshCw02 } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CANDIDATE_NODE,
  type GraphEdge,
  type NetworkContact,
  type WarmPathSummary,
} from "@/lib/network/data";

interface RelationshipGraphProps {
  bridges: NetworkContact[];
  targets: NetworkContact[];
  edges: GraphEdge[];
  matchingIds: Set<string>;
  selectedId: string | null;
  warmPath: WarmPathSummary;
  onSelectContact: (contactId: string) => void;
  onResetFilters: () => void;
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

const VIEW_WIDTH = 940;
const ANCHOR_X = 96;
const BRIDGE_X = 374;
const TARGET_X = 720;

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
  if (status === "Replied") return "var(--primary)";
  if (status === "Intro Requested") return "#f59e0b";
  return "var(--muted-foreground)";
}

export function RelationshipGraph({
  bridges,
  targets,
  edges,
  matchingIds,
  selectedId,
  warmPath,
  onSelectContact,
  onResetFilters,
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

  const viewHeight = Math.max(
    590,
    Math.max(bridges.length, targets.length) * 84 + 120
  );

  const positioned = useMemo(() => {
    const map = new Map<string, PositionedNode>();

    const anchorNode: PositionedNode = {
      id: CANDIDATE_NODE.id,
      x: ANCHOR_X,
      y: Math.round(viewHeight / 2),
      width: 132,
      height: 62,
      kind: "you",
    };
    map.set(anchorNode.id, anchorNode);

    const bridgeYs = distributeY(bridges.length, 92, viewHeight - 64);
    bridges.forEach((b, idx) => {
      map.set(b.id, {
        id: b.id,
        x: BRIDGE_X,
        y: bridgeYs[idx] ?? viewHeight / 2,
        width: 214,
        height: 56,
        kind: "bridge",
        contact: b,
      });
    });

    const targetTop = targets.length > 7 ? 72 : 94;
    const targetBottom =
      targets.length > 7 ? viewHeight - 44 : viewHeight - 64;
    const targetYs = distributeY(targets.length, targetTop, targetBottom);
    const targetHeight = targets.length > 7 ? 52 : 54;
    targets.forEach((t, idx) => {
      map.set(t.id, {
        id: t.id,
        x: TARGET_X,
        y: targetYs[idx] ?? viewHeight / 2,
        width: 224,
        height: targetHeight,
        kind: "target",
        contact: t,
      });
    });

    return {
      anchorNode,
      map,
      bridgeNodes: bridges.map((b) => map.get(b.id)!),
      targetNodes: targets.map((t) => map.get(t.id)!),
    };
  }, [bridges, targets, viewHeight]);

  const visibleEdges = useMemo(() => {
    return edges.filter(
      (e) => positioned.map.has(e.sourceId) && positioned.map.has(e.targetId)
    );
  }, [edges, positioned.map]);

  const hasSelection = Boolean(selectedId);
  const isEmpty = bridges.length === 0 && targets.length === 0;

  if (isEmpty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 bg-background p-8 text-center">
        <p className="text-sm font-medium text-foreground">
          No contacts match the active filters
        </p>
        <p className="max-w-xs text-xs text-muted-foreground">
          Adjust company, degree, role, or search terms to inspect warm intro
          routes.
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
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Whisper-quiet top status line */}
      <div className="flex shrink-0 items-center justify-between gap-4 px-4 pt-3 pb-1 text-[11px] text-muted-foreground md:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 shrink-0 rounded-full bg-primary" />
          <span className="truncate font-mono text-[11px] text-foreground/90">
            {warmPath.hopsLabel}
          </span>
        </div>

        <div className="hidden shrink-0 items-center gap-4 xl:flex">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 rounded-full bg-primary" />
            <span>Active path</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 border-t border-dashed border-primary/70" />
            <span>Alternate</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-1.5 rounded-full bg-primary" />
            <span>Replied</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block size-1.5 rounded-full bg-amber-400" />
            <span>Requested</span>
          </span>
        </div>
      </div>

      {/* Seamless full-height SVG canvas */}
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
            "w-full min-w-[680px] select-none",
            viewHeight <= 590 && "h-full max-h-[680px] min-h-[420px]"
          )}
          role="img"
          aria-label="Interactive LinkedIn relationship graph showing You, 1st-degree bridge contacts, and 2nd-degree target contacts"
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

          {/* Subtle dot field */}
          <rect
            x="0"
            y="0"
            width={VIEW_WIDTH}
            height={viewHeight}
            fill="url(#bagchase-net-grid)"
          />

          {/* Faint vertical tier hairlines */}
          <line
            x1={ANCHOR_X + 114}
            y1="40"
            x2={ANCHOR_X + 114}
            y2={viewHeight - 20}
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="2 5"
            opacity="0.4"
          />
          <line
            x1={BRIDGE_X + 152}
            y1="40"
            x2={BRIDGE_X + 152}
            y2={viewHeight - 20}
            stroke="var(--border)"
            strokeWidth="1"
            strokeDasharray="2 5"
            opacity="0.4"
          />

          {/* Quiet tier column labels */}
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
            1ST-DEGREE BRIDGES · {bridges.length}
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
            2ND-DEGREE TARGETS · {targets.length}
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

                const isHoverRelated =
                  hoveredId !== null &&
                  (edge.sourceId === hoveredId || edge.targetId === hoveredId);
                const isAlternateForSelected =
                  selectedId !== null && edge.targetId === selectedId;

                const stroke = isAlternateForSelected
                  ? "var(--primary)"
                  : isHoverRelated
                    ? "var(--foreground)"
                    : "var(--muted-foreground)";

                const opacity = isAlternateForSelected
                  ? 0.42
                  : isHoverRelated
                    ? 0.45
                    : hasSelection
                      ? 0.14
                      : 0.3;

                return (
                  <path
                    key={edge.id}
                    d={pathD}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isAlternateForSelected ? 1.4 : 1.1}
                    strokeDasharray={
                      isAlternateForSelected ? "4 4" : undefined
                    }
                    opacity={opacity}
                    style={{
                      transition: "opacity 180ms ease, stroke 180ms ease",
                    }}
                  />
                );
              })}
          </g>

          {/* Layer 2: Active warm-intro path edges */}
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

                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth={5.5}
                      strokeLinecap="round"
                      opacity={0.14}
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke="url(#bagchase-emerald-edge)"
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                    <circle cx={x1} cy={y1} r="3" fill="var(--primary)" />
                    <circle cx={x2} cy={y2} r="3" fill="#10b981" />
                  </g>
                );
              })}
          </g>

          {/* Layer 3: Anchor ("You") Node */}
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
              {CANDIDATE_NODE.initials}
            </text>
            <text
              x="47"
              y="28"
              fill="var(--foreground)"
              fontSize="12"
              fontWeight="600"
            >
              You
            </text>
            <text
              x="47"
              y="43"
              fill="var(--muted-foreground)"
              fontSize="9.5"
            >
              {truncateText(CANDIDATE_NODE.name, 14)}
            </text>
          </g>

          {/* Layer 4: 1st-degree bridge & 2nd-degree target nodes */}
          {[...positioned.bridgeNodes, ...positioned.targetNodes].map(
            (node) => {
              const contact = node.contact;
              if (!contact) return null;

              const isSelected = selectedId === node.id;
              const isOnPath = activeNodeSet.has(node.id);
              const isHovered = hoveredId === node.id;
              const isDirectFilterMatch = matchingIds.has(node.id);

              const dimmed = hasSelection && !isOnPath && !isHovered;

              const borderStroke = isSelected
                ? "var(--primary)"
                : isOnPath
                  ? "var(--primary)"
                  : isHovered
                    ? "var(--foreground)"
                    : "var(--border)";

              const strokeWidth = isSelected ? 1.5 : isOnPath ? 1.25 : 1;
              const strokeOpacity = isSelected
                ? 0.9
                : isOnPath
                  ? 0.6
                  : isHovered
                    ? 0.35
                    : 0.8;

              const nodeOpacity = dimmed
                ? 0.3
                : !isDirectFilterMatch && !isOnPath
                  ? 0.62
                  : 1;

              const statusDotColor = getStatusColor(contact.outreachStatus);
              const cy = node.height / 2;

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
                  aria-label={`${contact.name}, ${contact.title} at ${contact.company}, ${contact.degree === 1 ? "1st" : "2nd"} degree`}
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
                      fill="var(--primary)"
                      opacity={0.12}
                    />
                  )}

                  {/* Node card surface */}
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

                  {/* Initials avatar */}
                  <circle
                    cx="24"
                    cy={cy}
                    r="12.5"
                    fill={isOnPath ? "var(--primary)" : "var(--muted)"}
                    opacity={isOnPath ? 0.14 : 1}
                  />
                  <text
                    x="24"
                    y={cy + 3.5}
                    textAnchor="middle"
                    fill={
                      isOnPath
                        ? "var(--primary)"
                        : "var(--muted-foreground)"
                    }
                    fontSize="9.5"
                    fontWeight="600"
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {contact.initials}
                  </text>

                  {/* Contact name */}
                  <text
                    x="44"
                    y={cy - 3.5}
                    fill="var(--foreground)"
                    fontSize="11.5"
                    fontWeight="500"
                  >
                    {truncateText(contact.name, 17)}
                  </text>

                  {/* Company · Role subtitle */}
                  <text
                    x="44"
                    y={cy + 10.5}
                    fill="var(--muted-foreground)"
                    fontSize="9.5"
                  >
                    {truncateText(
                      `${contact.company} · ${contact.roleCategory}`,
                      22
                    )}
                  </text>

                  {/* Strength score */}
                  <text
                    x={node.width - 12}
                    y={cy - 3.5}
                    textAnchor="end"
                    fill={
                      isOnPath
                        ? "var(--primary)"
                        : "var(--muted-foreground)"
                    }
                    fontSize="10.5"
                    fontWeight={isOnPath ? "600" : "500"}
                    style={{ fontFamily: "var(--font-mono)" }}
                  >
                    {contact.strength}
                  </text>

                  {/* Quiet outreach status dot */}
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
