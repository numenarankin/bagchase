"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  ActivitySeriesPoint,
  TrackActivitySeries,
} from "@/lib/dashboard/types";
import { cn } from "@/lib/utils";

type MetricView =
  | "applications"
  | "outreach"
  | "responses"
  | "interviews"
  | "avgMatch"
  | "followUpAdherence";

const VIEWS: {
  value: MetricView;
  label: string;
  percent?: boolean;
}[] = [
  { value: "applications", label: "Applications" },
  { value: "outreach", label: "Outbound sent" },
  { value: "responses", label: "Responses" },
  { value: "interviews", label: "Interviews" },
  { value: "avgMatch", label: "Match score", percent: true },
  { value: "followUpAdherence", label: "Follow-up adherence", percent: true },
];

const TIME_RANGES = [
  { value: "1W", days: 7, bucket: "day" },
  { value: "1M", days: 30, bucket: "day" },
  { value: "3M", days: 91, bucket: "week" },
  { value: "All", days: Infinity, bucket: "month" },
] as const;

type TimeRange = (typeof TIME_RANGES)[number]["value"];

const tickDayFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const tickMonthFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});

function parseKeyDate(key: string): Date {
  return key.length > 7
    ? new Date(`${key}T00:00:00Z`)
    : new Date(`${key}-01T00:00:00Z`);
}

function formatTickDate(key: string): string {
  const d = parseKeyDate(key);
  if (Number.isNaN(d.getTime())) return key;
  return key.length > 7 ? tickDayFmt.format(d) : tickMonthFmt.format(d);
}

function buildSeries(
  dailyByTrack: TrackActivitySeries[],
  monthlyAll: ActivitySeriesPoint[],
  selectedTrackKey: string,
  range: TimeRange
): ActivitySeriesPoint[] {
  const spec = TIME_RANGES.find((r) => r.value === range) ?? TIME_RANGES[1];
  const selectedTrack =
    dailyByTrack.find((t) => t.trackKey === selectedTrackKey) ??
    dailyByTrack[0];

  if (spec.bucket === "month") {
    if (selectedTrackKey === "__all__") {
      return monthlyAll.length > 0 ? monthlyAll : (selectedTrack?.monthly ?? []);
    }
    return selectedTrack?.monthly ?? [];
  }

  if (!selectedTrack || selectedTrack.daily.length === 0) return [];

  const daily = selectedTrack.daily;
  const startIdx = Math.max(0, daily.length - spec.days);
  const sliced = daily.slice(startIdx);

  if (spec.bucket === "day") return sliced;

  const weekly: ActivitySeriesPoint[] = [];
  for (let i = 0; i < sliced.length; i += 7) {
    const chunk = sliced.slice(i, i + 7);
    if (chunk.length === 0) continue;
    const sum = (fn: (p: ActivitySeriesPoint) => number) =>
      Math.round(chunk.reduce((a, p) => a + fn(p), 0) * 10) / 10;
    const avgNonZero = (fn: (p: ActivitySeriesPoint) => number) => {
      const valid = chunk.map(fn).filter((v) => v > 0);
      if (valid.length === 0) return 0;
      return Math.round((valid.reduce((a, v) => a + v, 0) / valid.length) * 10) / 10;
    };
    weekly.push({
      date: chunk[0].date,
      applications: sum((p) => p.applications),
      responses: sum((p) => p.responses),
      interviews: sum((p) => p.interviews),
      outreach: sum((p) => p.outreach),
      avgMatch: avgNonZero((p) => p.avgMatch),
      followUpAdherence: avgNonZero((p) => p.followUpAdherence),
    });
  }
  return weekly;
}

function buildMonotonePath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    dy.push(points[i + 1].y - points[i].y);
    slopes.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = points[i].x + h;
    const cp1y = points[i].y + h * tangents[i];
    const cp2x = points[i + 1].x - h;
    const cp2y = points[i + 1].y - h * tangents[i + 1];
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function niceScale(minVal: number, maxVal: number, isPercent: boolean) {
  if (isPercent) {
    if (maxVal <= 0) {
      return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };
    }
    const low = Math.max(0, Math.floor((minVal - 4) / 10) * 10);
    const high = Math.min(100, Math.max(low + 20, Math.ceil((maxVal + 2) / 10) * 10));
    const step = high - low > 50 ? 25 : 10;
    const ticks: number[] = [];
    for (let v = low; v <= high; v += step) ticks.push(v);
    return { min: low, max: high, ticks };
  }

  const ceiling = Math.max(4, maxVal * 1.15);
  const rawStep = ceiling / 3;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step =
    norm <= 1 ? mag : norm <= 2 ? 2 * mag : norm <= 5 ? 5 * mag : 10 * mag;
  const max = Math.ceil(ceiling / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= max + step * 0.01; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  return { min: 0, max, ticks };
}

export function SearchActivityChart({
  dailyByTrack,
  monthlyAll,
  hasActivityData,
  className,
}: {
  dailyByTrack: TrackActivitySeries[];
  monthlyAll: ActivitySeriesPoint[];
  hasActivityData: boolean;
  className?: string;
}) {
  const [view, setView] = useState<MetricView>("applications");
  const [trackKey, setTrackKey] = useState<string>("__all__");
  const [range, setRange] = useState<TimeRange>("1M");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 640, height: 250 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const currentView = VIEWS.find((v) => v.value === view) ?? VIEWS[0];
  const currentTrack =
    dailyByTrack.find((t) => t.trackKey === trackKey) ??
    dailyByTrack[0] ?? { trackKey: "__all__", trackName: "All tracks" };

  const series = useMemo(
    () => buildSeries(dailyByTrack, monthlyAll, trackKey, range),
    [dailyByTrack, monthlyAll, trackKey, range]
  );

  const values = useMemo(() => series.map((pt) => pt[view]), [series, view]);
  const hasVisibleSeriesValues = useMemo(
    () => values.some((v) => v > 0),
    [values]
  );

  const scale = useMemo(() => {
    if (values.length === 0) return { min: 0, max: 10, ticks: [0, 5, 10] };
    return niceScale(
      Math.min(...values),
      Math.max(...values),
      Boolean(currentView.percent)
    );
  }, [values, currentView.percent]);

  const margin = { top: 10, right: 10, bottom: 24, left: 36 };
  const plotW = Math.max(100, size.width - margin.left - margin.right);
  const plotH = Math.max(100, size.height - margin.top - margin.bottom);

  const coords = useMemo(() => {
    const n = series.length;
    const spanY = Math.max(0.001, scale.max - scale.min);
    return series.map((pt, i) => {
      const x =
        n <= 1
          ? margin.left + plotW / 2
          : margin.left + (i / (n - 1)) * plotW;
      const rawVal = Number(pt[view] ?? 0);
      const val = Number.isFinite(rawVal) ? rawVal : 0;
      const y = margin.top + plotH - ((val - scale.min) / spanY) * plotH;
      return { x, y, val, date: pt.date };
    });
  }, [series, view, scale.min, scale.max, margin.left, margin.top, plotW, plotH]);

  const linePath = useMemo(() => buildMonotonePath(coords), [coords]);

  const xTickIndices = useMemo(() => {
    const n = coords.length;
    if (n === 0) return [];
    const maxTicks = Math.max(3, Math.min(6, Math.floor(plotW / 100)));
    if (n <= maxTicks) return coords.map((_, i) => i);
    const step = (n - 1) / (maxTicks - 1);
    const set = new Set<number>();
    for (let k = 0; k < maxTicks; k++) set.add(Math.round(k * step));
    return [...set];
  }, [coords, plotW]);

  const hovered = hoverIdx != null ? coords[hoverIdx] : null;
  const formatVal = (v: number) =>
    currentView.percent
      ? `${v.toFixed(1)}%`
      : v.toLocaleString("en-US", { maximumFractionDigits: 1 });

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (coords.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const clamped = Math.max(margin.left, Math.min(margin.left + plotW, px));
    const ratio = (clamped - margin.left) / plotW;
    const idx = Math.round(ratio * (coords.length - 1));
    setHoverIdx(Math.max(0, Math.min(coords.length - 1, idx)));
  }

  return (
    <div
      className={cn(
        "flex flex-col rounded-[0.15rem] border border-border/70 p-4",
        className
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="-mx-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 text-sm font-medium text-foreground outline-none transition-colors hover:bg-muted">
              {currentView.label}
              <ChevronDownIcon className="size-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-44">
              {VIEWS.map((o) => (
                <DropdownMenuItem
                  key={o.value}
                  className="cursor-pointer text-xs"
                  onClick={() => setView(o.value)}
                >
                  {o.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {dailyByTrack.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-border/60 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground outline-none transition-colors hover:border-border hover:text-foreground">
                {currentTrack.trackName}
                <ChevronDownIcon className="size-3 opacity-70" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                {dailyByTrack.map((track) => (
                  <DropdownMenuItem
                    key={track.trackKey}
                    className="cursor-pointer text-xs"
                    onClick={() => setTrackKey(track.trackKey)}
                  >
                    {track.trackName}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        <div
          role="group"
          aria-label="Select time range"
          className="inline-flex items-center gap-3"
        >
          {TIME_RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={range === r.value}
              onClick={() => setRange(r.value)}
              className={cn(
                "cursor-pointer font-mono text-[11px] transition-colors",
                range === r.value
                  ? "font-medium text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r.value}
            </button>
          ))}
        </div>
      </div>

      <div
        ref={containerRef}
        className="relative h-[250px] w-full flex-1 select-none"
      >
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          className={cn(
            "block overflow-visible transition-opacity",
            (!hasActivityData || !hasVisibleSeriesValues) && "opacity-40"
          )}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          {scale.ticks.map((tick) => {
            const spanY = Math.max(0.001, scale.max - scale.min);
            const y = margin.top + plotH - ((tick - scale.min) / spanY) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  x2={margin.left + plotW}
                  y1={y}
                  y2={y}
                  stroke="var(--border)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                />
                <text
                  x={margin.left - 8}
                  y={y}
                  dy="0.32em"
                  textAnchor="end"
                  fill="var(--muted-foreground)"
                  fontSize={10}
                  className="font-mono tabular-nums"
                >
                  {currentView.percent ? `${tick}%` : tick}
                </text>
              </g>
            );
          })}

          {xTickIndices.map((idx) => {
            const pt = coords[idx];
            if (!pt) return null;
            return (
              <text
                key={pt.date}
                x={pt.x}
                y={margin.top + plotH + 16}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize={10}
                className="font-mono"
              >
                {formatTickDate(pt.date)}
              </text>
            );
          })}

          {linePath && hasVisibleSeriesValues ? (
            <path
              d={linePath}
              fill="none"
              stroke="var(--primary)"
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}

          {hovered && hasVisibleSeriesValues ? (
            <g pointerEvents="none">
              <line
                x1={hovered.x}
                x2={hovered.x}
                y1={margin.top}
                y2={margin.top + plotH}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <circle
                cx={hovered.x}
                cy={hovered.y}
                r={3.5}
                fill="var(--primary)"
                stroke="var(--background)"
                strokeWidth={2}
              />
            </g>
          ) : null}
        </svg>

        {!hasActivityData || !hasVisibleSeriesValues ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center">
            <p className="max-w-xs rounded-sm border border-border/60 bg-background/90 px-3 py-2 text-xs text-muted-foreground backdrop-blur-xs">
              Activity will chart automatically as you log applications, send
              outbound emails, and sync Gmail replies.
            </p>
          </div>
        ) : null}

        {hovered && hasVisibleSeriesValues ? (
          <div
            className="pointer-events-none absolute top-1 z-20 flex items-center gap-2 rounded-sm border border-border/70 bg-background/95 px-2 py-1 font-mono text-[11px] backdrop-blur-sm"
            style={{
              left:
                hovered.x > size.width * 0.65
                  ? Math.max(8, hovered.x - 130)
                  : Math.max(8, Math.min(size.width - 130, hovered.x + 12)),
            }}
          >
            <span className="text-muted-foreground">
              {formatTickDate(hovered.date)}
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {formatVal(hovered.val)}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
