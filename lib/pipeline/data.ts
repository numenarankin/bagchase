/**
 * Shared Pipeline CRM types, formatting utilities, and backwards-compatible
 * constants. Live `/pipeline` views hydrate exclusively from Supabase via
 * `lib/pipeline/queries.ts`.
 */

import {
  DEFAULT_EA_TRACKS,
  type PipelineCard,
  type SearchTrack,
} from "@/lib/pipeline/types";

export * from "@/lib/pipeline/types";

export const PIPELINE_TRACKS: SearchTrack[] = DEFAULT_EA_TRACKS;

export const TRACK_MAP: Record<string, SearchTrack> = Object.fromEntries(
  PIPELINE_TRACKS.map((t) => [t.key, t])
);

/**
 * Legacy fallback list kept only for unmigrated cross-page consumers.
 * Pipeline UI itself always loads live `resume_variants` from Supabase.
 */
export const RESUME_VARIANTS: string[] = [
  "Executive Assistant — C-Suite",
  "Chief of Staff & Operations",
  "Remote Executive Partner",
];

/**
 * Legacy fixture cards retained solely for backwards compatibility with
 * inbox components until Wave 2B/2E migrates them to Supabase queries.
 * `/pipeline` itself NEVER renders these static fixtures.
 */
export const INITIAL_PIPELINE_CARDS: PipelineCard[] = [];
