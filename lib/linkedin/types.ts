export type LinkedInMessageKind = "connection_note" | "dm" | "warm_intro_ask";

export type LinkedInOutreachMode =
  | "direct"
  | "warm-intro"
  | "referral"
  | "shared-affinity"
  | "follow-up";

export const LINKEDIN_CONNECTION_NOTE_HARD_LIMIT = 300;
export const LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT = 290;
export const LINKEDIN_DM_IDEAL_MIN_WORDS = 40;
export const LINKEDIN_DM_IDEAL_MAX_WORDS = 90;
export const LINKEDIN_STYLE_DIFF_MIN_RATIO = 0.1;
export const LINKEDIN_STYLE_DIFF_MIN_CHARS = 15;

export interface LinkedInMessageKindConfig {
  kind: LinkedInMessageKind;
  label: string;
  shortLabel: string;
  description: string;
  maxChars: number | null;
  draftTargetMaxChars: number | null;
  idealWordRange: [number, number];
}

export const LINKEDIN_MESSAGE_KIND_CONFIG: Record<
  LinkedInMessageKind,
  LinkedInMessageKindConfig
> = {
  connection_note: {
    kind: "connection_note",
    label: "Connection Note (≤300)",
    shortLabel: "Connection Note",
    description: "Personalized LinkedIn invite note with a hard 300-character limit.",
    maxChars: LINKEDIN_CONNECTION_NOTE_HARD_LIMIT,
    draftTargetMaxChars: LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT,
    idealWordRange: [25, 48],
  },
  dm: {
    kind: "dm",
    label: "DM / InMail",
    shortLabel: "DM / InMail",
    description: "Concise LinkedIn Direct Message or InMail (ideal 40–90 words).",
    maxChars: null,
    draftTargetMaxChars: null,
    idealWordRange: [LINKEDIN_DM_IDEAL_MIN_WORDS, LINKEDIN_DM_IDEAL_MAX_WORDS],
  },
  warm_intro_ask: {
    kind: "warm_intro_ask",
    label: "Warm Intro Ask",
    shortLabel: "Warm Intro Ask",
    description: "Short note to a 1st-degree bridge asking for an intro to a target exec/CoS.",
    maxChars: null,
    draftTargetMaxChars: null,
    idealWordRange: [35, 85],
  },
};

export interface LearnedVoiceRule {
  id: string;
  summary: string;
  sentiment: "positive" | "negative";
  evidenceCount: number;
  action: "created" | "reinforced";
  messageKind: LinkedInMessageKind;
}

export interface SimilarLinkedInMessage {
  id: string;
  finalSubject: string | null;
  finalBody: string;
  mode: string;
  similarity: number;
}

export interface LinkedInDraftRequest {
  contactId: string;
  opportunityId?: string | null;
  bridgeContactId?: string | null;
  messageKind?: LinkedInMessageKind;
  messageId?: string | null;
  customInstructions?: string;
}

export interface LinkedInDraftResponse {
  messageId: string;
  draftBody: string;
  originalAiBody: string;
  charCount: number;
  maxChars: number | null;
  messageKind: LinkedInMessageKind;
  appliedVoiceRulesCount: number;
  similarExamplesCount: number;
  usedFallback?: boolean;
  linkedinUrl?: string | null;
}

export interface LinkedInSendRequest {
  contactId: string;
  opportunityId?: string | null;
  bridgeContactId?: string | null;
  messageId?: string | null;
  messageKind?: LinkedInMessageKind;
  originalAiBody?: string;
  finalBody: string;
}

export interface LinkedInSendResponse {
  messageId: string;
  editDistanceRatio: number;
  learnedRules: LearnedVoiceRule[];
  linkedinUrl: string | null;
  outreachStatus?: string;
  styleDiffAnalyzed?: boolean;
  embedded?: boolean;
}

/**
 * Counts whitespace-delimited words in a message.
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizedWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function tokenizeWords(text: string): string[] {
  const cleaned = normalizedWhitespace(text).toLowerCase();
  if (!cleaned) return [];
  return cleaned.split(" ").filter(Boolean);
}

/**
 * Space-efficient Levenshtein distance over arrays of strings or characters.
 */
function levenshteinSequence<T>(a: readonly T[], b: readonly T[]): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  // Ensure `short` is the shorter sequence for O(min(m, n)) memory.
  const [shortSeq, longSeq] = m <= n ? [a, b] : [b, a];
  const sLen = shortSeq.length;
  const lLen = longSeq.length;

  let prev = new Array<number>(sLen + 1);
  let curr = new Array<number>(sLen + 1);

  for (let j = 0; j <= sLen; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= lLen; i++) {
    curr[0] = i;
    const longItem = longSeq[i - 1];
    for (let j = 1; j <= sLen; j++) {
      const cost = longItem === shortSeq[j - 1] ? 0 : 1;
      const deletion = prev[j] + 1;
      const insertion = curr[j - 1] + 1;
      const substitution = prev[j - 1] + cost;
      curr[j] = Math.min(deletion, insertion, substitution);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }

  return prev[sLen];
}

/**
 * Computes a normalized edit distance ratio in `[0, 1]` between an AI draft
 * (`original`) and the user's sent text (`edited`), blending word-level and
 * character-level Levenshtein distance so meaningful edits trigger learning
 * while minor typo fixes stay below threshold.
 */
export function computeEditDistanceRatio(
  original: string,
  edited: string
): number {
  const origNorm = normalizedWhitespace(original).slice(0, 4000);
  const editNorm = normalizedWhitespace(edited).slice(0, 4000);

  if (!origNorm && !editNorm) return 0;
  if (!origNorm || !editNorm) return 1;
  if (origNorm === editNorm) return 0;

  const origWords = tokenizeWords(origNorm).slice(0, 600);
  const editWords = tokenizeWords(editNorm).slice(0, 600);
  const maxWords = Math.max(origWords.length, editWords.length);
  const wordDist = levenshteinSequence(origWords, editWords);
  const wordRatio = maxWords > 0 ? wordDist / maxWords : 0;

  // Cap char-level comparison to 1500 chars to keep DP O(1) fast.
  const origChars = Array.from(origNorm.slice(0, 1500));
  const editChars = Array.from(editNorm.slice(0, 1500));
  const maxChars = Math.max(origChars.length, editChars.length);
  const charDist = levenshteinSequence(origChars, editChars);
  const charRatio = maxChars > 0 ? charDist / maxChars : 0;

  const blended =
    wordRatio > 0 ? 0.6 * wordRatio + 0.4 * charRatio : charRatio;
  const clamped = Math.max(0, Math.min(1, blended));
  return Number(clamped.toFixed(4));
}

/**
 * Returns true when a user edited an AI-generated LinkedIn message enough to
 * extract durable voice/style preferences (`ratio >= 0.10` and `edited >= 15 chars`).
 */
export function shouldAnalyzeStyleDiff(
  original: string,
  edited: string
): boolean {
  const origTrimmed = original.trim();
  const editTrimmed = edited.trim();
  if (!origTrimmed || editTrimmed.length < LINKEDIN_STYLE_DIFF_MIN_CHARS) {
    return false;
  }
  return computeEditDistanceRatio(origTrimmed, editTrimmed) >= LINKEDIN_STYLE_DIFF_MIN_RATIO;
}

/**
 * Enforces a hard character ceiling (default 290 chars for LinkedIn connection
 * notes) by trimming cleanly at sentence, punctuation, or word boundaries.
 */
export function enforceMaxChars(
  text: string,
  maxChars: number = LINKEDIN_CONNECTION_NOTE_DRAFT_LIMIT
): string {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (cleaned.length <= maxChars) return cleaned;

  const slice = cleaned.slice(0, maxChars);

  // Prefer cutting at a sentence boundary if we keep at least 60% of the budget.
  const minSentenceKeep = Math.floor(maxChars * 0.6);
  const sentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf(".\n"),
    slice.lastIndexOf("!\n"),
    slice.lastIndexOf("?\n")
  );
  if (sentenceEnd >= minSentenceKeep) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }

  // Otherwise cut cleanly at the last whitespace before maxChars - 1 and append ellipsis if truncated mid-thought.
  const budget = Math.max(1, maxChars - 1);
  const wordSlice = cleaned.slice(0, budget);
  const lastSpace = wordSlice.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(budget * 0.5)
    ? wordSlice.slice(0, lastSpace).replace(/[,;:\-—\s]+$/, "")
    : wordSlice.trimEnd();

  if (/[.!?]$/.test(cut)) {
    return cut;
  }
  return `${cut}…`.slice(0, maxChars);
}

/**
 * Validates and normalizes a LinkedIn profile URL to strictly `https://` on a
 * `linkedin.com` host (blocking `javascript:`, `data:`, non-HTTPS, and SSRF hosts).
 */
export function sanitizeLinkedInUrl(
  rawUrl?: string | null,
  handle?: string | null
): string | null {
  const candidate = rawUrl?.trim() ?? "";

  if (candidate) {
    let normalized = candidate;
    if (/^(www\.)?linkedin\.com\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    } else if (/^http:\/\/(www\.)?linkedin\.com\//i.test(normalized)) {
      normalized = normalized.replace(/^http:\/\//i, "https://");
    }

    try {
      const parsed = new URL(normalized);
      const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
      if (
        parsed.protocol === "https:" &&
        !parsed.username &&
        !parsed.password &&
        (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com"))
      ) {
        return parsed.toString();
      }
    } catch {
      // Fall through to handle resolution.
    }
  }

  const rawHandle = handle?.trim() ?? "";
  if (rawHandle) {
    const cleanedHandle = rawHandle
      .replace(/^https?:\/\/(www\.)?linkedin\.com\/in\//i, "")
      .replace(/^@/, "")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "")
      .split(/[?#]/)[0];

    if (/^[a-zA-Z0-9._%-]{2,120}$/.test(cleanedHandle)) {
      return `https://www.linkedin.com/in/${encodeURIComponent(cleanedHandle)}`;
    }
  }

  return null;
}
