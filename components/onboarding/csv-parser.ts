/**
 * RFC-4180 CSV parser tailored for LinkedIn's official `Connections.csv` export.
 *
 * LinkedIn exports include a 3-line preamble before the column headers:
 *   Notes:
 *   "When exporting your connection data..."
 *   (blank line)
 *   First Name,Last Name,URL,Email Address,Company,Position,Connected On
 */

export interface ParsedLinkedInContact {
  name: string;
  initials: string;
  title: string;
  company: string;
  companyDomain: string | null;
  linkedinUrl: string | null;
  linkedinHandle: string | null;
  email: string | null;
  connectedOn: string | null; // YYYY-MM-DD
}

export interface ParsedLinkedInCsvResult {
  contacts: ParsedLinkedInContact[];
  skippedRows: number;
  uniqueCompanies: number;
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "fastmail.com",
  "hey.com",
  "comcast.net",
  "att.net",
  "sbcglobal.net",
  "verizon.net",
]);

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/**
 * Parses CSV text into a 2D array of string cells, handling quoted fields,
 * escaped quotes (`""`), embedded commas, and CRLF/LF newlines.
 */
export function parseCsvMatrix(raw: string): string[][] {
  // Strip UTF-8 BOM if present
  const input = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (input[i + 1] === "\n") {
        i++;
      }
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows;
}

function buildInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeLinkedInUrl(raw?: string): {
  url: string | null;
  handle: string | null;
} {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { url: null, handle: null };

  // Reject explicit non-http(s) schemes (e.g., javascript:, data:, vbscript:).
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch && !/^https?$/i.test(schemeMatch[1])) {
    return { url: null, handle: null };
  }

  try {
    const withProto = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { url: null, handle: null };
    }
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (hostname !== "linkedin.com" && !hostname.endsWith(".linkedin.com")) {
      return { url: null, handle: null };
    }
    if (parsed.username || parsed.password) {
      return { url: null, handle: null };
    }
    const cleanedPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanedPath || cleanedPath === "/") {
      return { url: null, handle: null };
    }
    const normalized = `https://www.linkedin.com${cleanedPath}`;
    const match = cleanedPath.match(/\/in\/([^/]+)/i);
    return {
      url: normalized,
      handle: match?.[1] ? match[1].toLowerCase() : null,
    };
  } catch {
    return { url: null, handle: null };
  }
}

function extractCompanyDomain(email: string | null): string | null {
  if (!email) return null;
  const atIndex = email.indexOf("@");
  if (atIndex === -1) return null;
  const domain = email.slice(atIndex + 1).trim().toLowerCase();
  if (!domain || !domain.includes(".") || PERSONAL_EMAIL_DOMAINS.has(domain)) {
    return null;
  }
  return domain;
}

function parseConnectedOnDate(raw?: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;

  // LinkedIn standard: "12 Jan 2024" or "05 Sep 2023"
  const ddMonYyyy = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/);
  if (ddMonYyyy) {
    const day = ddMonYyyy[1].padStart(2, "0");
    const month = MONTH_MAP[ddMonYyyy[2].toLowerCase()];
    const year = ddMonYyyy[3];
    if (month) return `${year}-${month}-${day}`;
  }

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

/**
 * Parses a LinkedIn `Connections.csv` file, automatically skipping LinkedIn's
 * 3-line Notes preamble and deduplicating rows.
 */
export function parseLinkedInConnectionsCsv(
  csvText: string
): ParsedLinkedInCsvResult {
  const matrix = parseCsvMatrix(csvText);

  // Locate header row within first 15 rows (handles LinkedIn's 3-line preamble)
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const normalized = matrix[i].map((c) => c.toLowerCase());
    const hasFirst = normalized.some((c) => c === "first name" || c === "firstname");
    const hasLast = normalized.some((c) => c === "last name" || c === "lastname");
    const hasName = normalized.some((c) => c === "name" || c === "full name");
    if ((hasFirst && hasLast) || hasName) {
      headerRowIndex = i;
      break;
    }
  }

  if (headerRowIndex === -1) {
    return { contacts: [], skippedRows: matrix.length, uniqueCompanies: 0 };
  }

  const headers = matrix[headerRowIndex].map((h) => h.toLowerCase().trim());
  const colIndex = (candidates: string[]) =>
    headers.findIndex((h) => candidates.includes(h));

  const idxFirst = colIndex(["first name", "firstname"]);
  const idxLast = colIndex(["last name", "lastname"]);
  const idxFull = colIndex(["name", "full name"]);
  const idxUrl = colIndex(["url", "profile url", "linkedin url", "linkedin"]);
  const idxEmail = colIndex(["email address", "email"]);
  const idxCompany = colIndex(["company", "organization"]);
  const idxPosition = colIndex(["position", "title", "role"]);
  const idxConnected = colIndex(["connected on", "connected date", "date"]);

  const seenKeys = new Set<string>();
  const companies = new Set<string>();
  const contacts: ParsedLinkedInContact[] = [];
  let skippedRows = 0;

  for (let i = headerRowIndex + 1; i < matrix.length; i++) {
    const row = matrix[i];
    if (!row || row.every((cell) => cell === "")) {
      continue;
    }

    const first = idxFirst >= 0 ? (row[idxFirst] ?? "").trim() : "";
    const last = idxLast >= 0 ? (row[idxLast] ?? "").trim() : "";
    const full =
      idxFull >= 0
        ? (row[idxFull] ?? "").trim()
        : `${first} ${last}`.trim();

    if (!full || full.length < 2) {
      skippedRows++;
      continue;
    }

    const rawEmail = idxEmail >= 0 ? (row[idxEmail] ?? "").trim().toLowerCase() : "";
    const email = rawEmail && rawEmail.includes("@") ? rawEmail : null;
    const company = idxCompany >= 0 ? (row[idxCompany] ?? "").trim() : "";
    const title = idxPosition >= 0 ? (row[idxPosition] ?? "").trim() : "";
    const rawUrl = idxUrl >= 0 ? row[idxUrl] : "";
    const { url: linkedinUrl, handle: linkedinHandle } =
      normalizeLinkedInUrl(rawUrl);
    const connectedOn =
      idxConnected >= 0 ? parseConnectedOnDate(row[idxConnected]) : null;

    const dedupeKey = linkedinUrl
      ? `url:${linkedinUrl.toLowerCase()}`
      : email
        ? `email:${email}`
        : `name:${full.toLowerCase()}::${company.toLowerCase()}`;

    if (seenKeys.has(dedupeKey)) {
      skippedRows++;
      continue;
    }
    seenKeys.add(dedupeKey);

    if (company) {
      companies.add(company.toLowerCase());
    }

    contacts.push({
      name: full,
      initials: buildInitials(full),
      title,
      company,
      companyDomain: extractCompanyDomain(email),
      linkedinUrl,
      linkedinHandle,
      email,
      connectedOn,
    });
  }

  return {
    contacts,
    skippedRows,
    uniqueCompanies: companies.size,
  };
}
