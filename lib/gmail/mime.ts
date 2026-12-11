import "server-only";

import crypto from "node:crypto";

export interface MimeAttachmentInput {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface BuildMimeParams {
  from?: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  bodyText: string;
  inReplyTo?: string | null;
  references?: string | null;
  messageId?: string;
  attachments?: MimeAttachmentInput[];
}

export interface BuiltMimeMessage {
  rawBase64Url: string;
  rfcMessageId: string;
  headers: Record<string, string>;
}

/**
 * Strips CR, LF, and NUL bytes from any email header value to prevent
 * CRLF header injection attacks.
 */
export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").trim();
}

/**
 * Sanitizes an email address (or `"Name" <email@domain>`) to prevent CRLF injection.
 */
export function sanitizeEmailAddress(raw: string): string {
  return sanitizeHeaderValue(raw).replace(/[<>]/g, (ch) => ch);
}

/**
 * Validates a bare email address string.
 */
export function isValidEmailAddress(email: string): boolean {
  const cleaned = sanitizeHeaderValue(email);
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(cleaned);
}

/**
 * Extracts a bare lowercase email address from headers like `"Lauren Cho" <lcho@stripe.com>`.
 */
export function parseAddressHeader(raw: string | null | undefined): {
  name: string;
  email: string;
} {
  if (!raw) return { name: "", email: "" };
  const cleaned = sanitizeHeaderValue(raw);
  const angleMatch = /^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>\s*$/.exec(cleaned);
  if (angleMatch) {
    const rawName = angleMatch[1].replace(/^["']|["']$/g, "").trim();
    const email = angleMatch[2].trim().toLowerCase();
    return {
      name: rawName || email.split("@")[0] || email,
      email,
    };
  }
  const email = cleaned.toLowerCase();
  return {
    name: email.split("@")[0] || email,
    email,
  };
}

/**
 * Parses a comma-separated list of email headers (`To`, `Cc`, `Bcc`) into lowercase bare emails.
 */
export function parseAddressList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const results: string[] = [];
  // Split on commas outside double quotes
  const parts = raw.match(/(?:"[^"]*"|[^,])+/g) ?? [];
  for (const part of parts) {
    const { email } = parseAddressHeader(part);
    if (email && isValidEmailAddress(email)) {
      results.push(email);
    }
  }
  return Array.from(new Set(results));
}

/**
 * RFC 2047 UTF-8 Base64 header encoding when a header value contains non-ASCII chars.
 */
function encodeMimeHeaderText(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

/**
 * Sanitizes an attachment filename for Content-Disposition / Content-Type headers.
 */
function sanitizeAttachmentFilename(filename: string): string {
  const clean = sanitizeHeaderValue(filename)
    .replace(/["\\/]/g, "_")
    .slice(0, 180);
  return clean || "attachment.bin";
}

function foldBase64(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join("\r\n");
}

export function encodeBase64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

/**
 * Builds a deliverability-safe, plain-text-first RFC 2822 email (no tracking pixels,
 * no marketing HTML wrapper) with optional multipart/mixed attachments and proper
 * `In-Reply-To` & `References` headers for Gmail in-thread replies.
 */
export function buildRawMimeMessage(params: BuildMimeParams): BuiltMimeMessage {
  const toList = params.to.map(sanitizeHeaderValue).filter(isValidEmailAddress);
  if (toList.length === 0) {
    throw new Error("At least one valid recipient email address is required.");
  }

  const ccList = (params.cc ?? [])
    .map(sanitizeHeaderValue)
    .filter(isValidEmailAddress);
  const bccList = (params.bcc ?? [])
    .map(sanitizeHeaderValue)
    .filter(isValidEmailAddress);

  const safeSubject = encodeMimeHeaderText(params.subject || "(no subject)");
  const domain =
    params.from && params.from.includes("@")
      ? sanitizeHeaderValue(params.from.split("@")[1]?.replace(/[>\s].*$/, "") || "bagchase.app")
      : "bagchase.app";
  const rfcMessageId =
    params.messageId
      ? sanitizeHeaderValue(params.messageId)
      : `<${crypto.randomUUID()}@${domain}>`;

  const headers: Record<string, string> = {
    "MIME-Version": "1.0",
    Date: new Date().toUTCString(),
    "Message-ID": rfcMessageId,
    To: toList.join(", "),
    Subject: safeSubject,
  };

  if (params.from) {
    headers.From = sanitizeHeaderValue(params.from);
  }
  if (ccList.length > 0) {
    headers.Cc = ccList.join(", ");
  }
  if (bccList.length > 0) {
    headers.Bcc = bccList.join(", ");
  }

  const cleanInReplyTo = params.inReplyTo
    ? sanitizeHeaderValue(params.inReplyTo)
    : null;
  if (cleanInReplyTo) {
    headers["In-Reply-To"] = cleanInReplyTo;
    const prevRefs = params.references
      ? sanitizeHeaderValue(params.references)
      : "";
    headers.References = prevRefs
      ? prevRefs.includes(cleanInReplyTo)
        ? prevRefs
        : `${prevRefs} ${cleanInReplyTo}`
      : cleanInReplyTo;
  } else if (params.references) {
    headers.References = sanitizeHeaderValue(params.references);
  }

  const normalizedBody = params.bodyText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const bodyCrLf = normalizedBody.replace(/\n/g, "\r\n");

  const attachments = params.attachments ?? [];
  let rawMessage: string;

  if (attachments.length === 0) {
    headers["Content-Type"] = 'text/plain; charset="UTF-8"';
    headers["Content-Transfer-Encoding"] = "base64";
    const headerBlock = Object.entries(headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\r\n");
    rawMessage = `${headerBlock}\r\n\r\n${foldBase64(Buffer.from(bodyCrLf, "utf8").toString("base64"))}`;
  } else {
    const boundary = `bc_${crypto.randomBytes(12).toString("hex")}`;
    headers["Content-Type"] = `multipart/mixed; boundary="${boundary}"`;
    const headerBlock = Object.entries(headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join("\r\n");

    const parts: string[] = [];
    parts.push(
      [
        `--${boundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        foldBase64(Buffer.from(bodyCrLf, "utf8").toString("base64")),
      ].join("\r\n")
    );

    for (const att of attachments) {
      const safeName = sanitizeAttachmentFilename(att.filename);
      const safeMime = sanitizeHeaderValue(att.mimeType || "application/octet-stream");
      parts.push(
        [
          `--${boundary}`,
          `Content-Type: ${safeMime}; name="${safeName}"`,
          `Content-Disposition: attachment; filename="${safeName}"`,
          "Content-Transfer-Encoding: base64",
          "",
          foldBase64(att.content.toString("base64")),
        ].join("\r\n")
      );
    }

    parts.push(`--${boundary}--`);
    rawMessage = `${headerBlock}\r\n\r\n${parts.join("\r\n")}`;
  }

  return {
    rawBase64Url: encodeBase64Url(rawMessage),
    rfcMessageId,
    headers,
  };
}

// ---------------------------------------------------------------------------
// Gmail API Payload Parsers (for inbound sync)
// ---------------------------------------------------------------------------

export interface GmailHeaderLike {
  name?: string;
  value?: string;
}

export interface GmailPayloadPartLike {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeaderLike[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailPayloadPartLike[];
}

export interface ParsedGmailAttachmentMeta {
  gmailAttachmentId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  kind: "pdf" | "doc" | "md" | "file";
}

export function extractGmailHeadersMap(
  headers?: GmailHeaderLike[]
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!headers) return map;
  for (const h of headers) {
    if (h.name && typeof h.value === "string") {
      map[h.name.toLowerCase()] = h.value;
    }
  }
  return map;
}

/**
 * Strips HTML tags into clean plain text when a Gmail message only contains text/html.
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function inferAttachmentKind(
  filename: string,
  mimeType?: string
): "pdf" | "doc" | "md" | "file" {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") return "pdf";
  if (
    lower.endsWith(".doc") ||
    lower.endsWith(".docx") ||
    mimeType?.includes("wordprocessingml")
  ) {
    return "doc";
  }
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "md";
  return "file";
}

export function extractBodyAndAttachments(payload?: GmailPayloadPartLike): {
  bodyText: string;
  attachments: ParsedGmailAttachmentMeta[];
} {
  let plainText = "";
  let htmlFallback = "";
  const attachments: ParsedGmailAttachmentMeta[] = [];

  function walk(part?: GmailPayloadPartLike) {
    if (!part) return;
    const mime = (part.mimeType ?? "").toLowerCase();

    if (part.filename && part.body?.attachmentId) {
      attachments.push({
        gmailAttachmentId: part.body.attachmentId,
        filename: sanitizeHeaderValue(part.filename),
        mimeType: part.mimeType || "application/octet-stream",
        sizeBytes: part.body.size ?? 0,
        kind: inferAttachmentKind(part.filename, part.mimeType),
      });
    } else if (mime === "text/plain" && part.body?.data && !plainText) {
      plainText = decodeBase64Url(part.body.data).toString("utf8");
    } else if (mime === "text/html" && part.body?.data && !htmlFallback) {
      htmlFallback = decodeBase64Url(part.body.data).toString("utf8");
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  }

  walk(payload);

  const bodyText = plainText.trim()
    ? plainText.trim()
    : htmlFallback.trim()
      ? htmlToPlainText(htmlFallback)
      : "";

  return { bodyText, attachments };
}
