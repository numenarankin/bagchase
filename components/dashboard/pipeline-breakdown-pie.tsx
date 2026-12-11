"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDownIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { bagchaseHref } from "@/lib/bagchase/canonical";
import {
  formatConnectionTierLabel,
  formatWorkModeLabel,
  type OpportunityRow,
  type TrackSummaryRow,
} from "@/lib/dashboard/data";
import { cn } from "@/lib/utils";

type Breakdown = "stage" | "workMode" | "track" | "connectionTier";

const BREAKDOWNS: { value: Breakdown; label: string }[] = [
  { value: "stage", label: "By stage" },
  { value: "workMode", label: "By work mode" },
  { value: "track", label: "By track" },
  { value: "connectionTier", label: "By connection tier" },
];

const TONAL_PALETTE = [
  "#059669",
  "#10b981",
  "#34d399",
  "#475569",
  "#334155",
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function donutArcPath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const sweep = endDeg - startDeg;
  if (sweep >= 359.99) {
    return [
      `M ${cx} ${cy - outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy + outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy - outerR}`,
      `M ${cx} ${cy - innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy + innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR}`,
      "Z",
    ].join(" ");
  }

  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

export function PipelineBreakdownPie({
  opportunities,
  tracks,
  className,
}: {
  opportunities: OpportunityRow[];
  tracks: TrackSummaryRow[];
  className?: string;
}) {
  const router = useRouter();
  const [breakdown, setBreakdown] = useState<Breakdown>("stage");
  const [hoveredName, setHoveredName] = useState<string | null>(null);
  const pipelineHref = bagchaseHref.pipeline();

  const trackNameMap = useMemo(
    () => Object.fromEntries(tracks.map((t) => [t.key, t.name])),
    [tracks]
  );

  const breakdownLabel =
    BREAKDOWNS.find((b) => b.value === breakdown)?.label ?? "";

  const slices = useMemo(() => {
    const grouped = new Map<string, { name: string; value: number; href: string }>();

    for (const opp of opportunities) {
      let name: string;
      let href: string;

      if (breakdown === "stage") {
        name = opp.stage;
        href = `/pipeline?stage=${encodeURIComponent(opp.stage)}`;
      } else if (breakdown === "track") {
        name = trackNameMap[opp.trackKey] ?? opp.trackKey;
        href = `/pipeline?track=${encodeURIComponent(opp.trackKey)}`;
      } else if (breakdown === "workMode") {
        name = formatWorkModeLabel(opp.remoteVerification, opp.remoteStatus);
        href = `/pipeline?workMode=${encodeURIComponent(
          opp.remoteVerification !== "unclear"
            ? opp.remoteVerification
            : opp.remoteStatus.toLowerCase()
        )}`;
      } else {
        name = formatConnectionTierLabel(opp.bestConnectionTier);
        href = `/pipeline?tier=${encodeURIComponent(opp.bestConnectionTier)}`;
      }

      const existing = grouped.get(name);
      if (existing) {
        existing.value += 1;
      } else {
        grouped.set(name, { name, value: 1, href });
      }
    }

    return [...grouped.values()]
      .sort((a, b) => b.value - a.value)
      .map((s, idx) => ({
        ...s,
        color: TONAL_PALETTE[idx % TONAL_PALETTE.length],
      }));
  }, [opportunities, breakdown, trackNameMap]);

  const total = slices.reduce((acc, s) => acc + s.value, 0);

  const arcs = useMemo(() => {
    if (total === 0) return [];
    const padDeg = slices.length > 1 ? 2 : 0;
    let cursor = 0;
    return slices.map((slice) => {
      const sweep = (slice.value / total) * 360;
      const startDeg = cursor + padDeg / 2;
      const endDeg = cursor + sweep - padDeg / 2;
      cursor += sweep;
      return {
        ...slice,
        startDeg,
        endDeg: Math.max(startDeg + 0.5, endDeg),
        pct: Math.round((slice.value / total) * 100),
      };
    });
  }, [slices, total]);

  const hovered = arcs.find((a) => a.name === hoveredName) ?? null;

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-[0.15rem] border border-border/70 p-4",
        className
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <Link
          href={pipelineHref}
          className="text-sm font-medium text-foreground transition-colors hover:text-primary"
        >
          Pipeline
        </Link>
        {total > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger className="-mx-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 font-mono text-[11px] text-muted-foreground outline-none transition-colors hover:text-foreground">
              {breakdownLabel}
              <ChevronDownIcon className="size-3 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              <DropdownMenuRadioGroup
                value={breakdown}
                onValueChange={(value) => setBreakdown(value as Breakdown)}
              >
                {BREAKDOWNS.map((b) => (
                  <DropdownMenuRadioItem
                    key={b.value}
                    value={b.value}
                    className="cursor-pointer text-xs"
                  >
                    {b.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {total === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-8 text-center">
          <div className="flex size-28 items-center justify-center rounded-full border-8 border-muted/50">
            <div className="text-center">
              <span className="block text-xl font-medium tabular-nums text-foreground">
                0
              </span>
              <span className="font-mono text-[9px] uppercase tracking-widest text-muted-foreground">
                Active
              </span>
            </div>
          </div>
          <p className="max-w-[210px] text-xs text-muted-foreground">
            Promote roles from Jobs or add an opportunity to start tracking your
            pipeline.
          </p>
          <Link
            href="/jobs"
            className="font-mono text-[10px] font-medium uppercase tracking-widest text-primary hover:underline"
          >
            Browse Jobs →
          </Link>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3">
          <svg
            viewBox="0 0 220 220"
            className="h-[196px] w-[196px] overflow-visible"
            onPointerLeave={() => setHoveredName(null)}
          >
            {arcs.map((arc) => {
              const isHovered = hoveredName === arc.name;
              const isDimmed = hoveredName !== null && !isHovered;
              return (
                <path
                  key={arc.name}
                  d={donutArcPath(
                    110,
                    110,
                    68,
                    isHovered ? 88 : 84,
                    arc.startDeg,
                    arc.endDeg
                  )}
                  fill={arc.color}
                  opacity={isDimmed ? 0.3 : 1}
                  role="button"
                  tabIndex={0}
                  aria-label={`${arc.name}: ${arc.value} (${arc.pct}%) — view in Pipeline`}
                  className="cursor-pointer outline-none transition-all duration-150"
                  onPointerEnter={() => setHoveredName(arc.name)}
                  onClick={() => router.push(arc.href)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      router.push(arc.href);
                    }
                  }}
                />
              );
            })}

            <g pointerEvents="none">
              <text
                x="110"
                y="104"
                textAnchor="middle"
                fill="var(--foreground)"
                fontSize={20}
                fontWeight={500}
                className="tabular-nums"
              >
                {hovered ? hovered.value : total}
              </text>
              <text
                x="110"
                y="121"
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize={9.5}
                className="font-mono uppercase tracking-wider"
              >
                {hovered
                  ? hovered.name.length > 14
                    ? `${hovered.name.slice(0, 13)}…`
                    : hovered.name
                  : "Active"}
              </text>
              {hovered ? (
                <text
                  x="110"
                  y="134"
                  textAnchor="middle"
                  fill="var(--primary)"
                  fontSize={9.5}
                  className="font-mono tabular-nums"
                >
                  {hovered.pct}%
                </text>
              ) : null}
            </g>
          </svg>

          <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1">
            {arcs.map((arc) => (
              <button
                key={arc.name}
                type="button"
                onClick={() => router.push(arc.href)}
                onPointerEnter={() => setHoveredName(arc.name)}
                onPointerLeave={() => setHoveredName(null)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 text-[11px] transition-opacity",
                  hoveredName && hoveredName !== arc.name
                    ? "opacity-40"
                    : "opacity-100"
                )}
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: arc.color }}
                />
                <span className="text-muted-foreground">{arc.name}</span>
                <span className="font-mono tabular-nums text-foreground/80">
                  {arc.value}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
