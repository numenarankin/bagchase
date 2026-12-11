import "server-only";

import {
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import type { SavedDraft } from "./types";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildCoverLetterExportFilename(
  draft: Pick<SavedDraft, "company" | "role" | "title">,
  ext: "docx" | "md" | "html"
): string {
  const parts = [draft.company, draft.role, "Cover_Letter"]
    .map((p) =>
      (p || "")
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
    )
    .filter(Boolean);
  const stem = (parts.join("_") || "Cover_Letter").slice(0, 90);
  return `${stem}.${ext}`;
}

export function buildCoverLetterMarkdown(
  draft: Pick<SavedDraft, "title" | "company" | "role" | "content">,
  candidateName?: string
): string {
  const lines = [
    `# ${draft.title || `${draft.company} — ${draft.role}`}`,
    candidateName ? `*${candidateName}*` : "",
    "",
    draft.content.trim(),
  ].filter((line, idx) => idx >= 2 || line !== "");

  return lines.join("\n").trim() + "\n";
}

export async function buildCoverLetterDocxBuffer(params: {
  draft: Pick<SavedDraft, "title" | "company" | "role" | "content">;
  candidateName?: string;
  contactLine?: string;
}): Promise<Buffer> {
  const { draft, candidateName, contactLine } = params;
  const children: Paragraph[] = [];

  if (candidateName) {
    children.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: candidateName,
            bold: true,
            size: 32,
            font: "Calibri",
            color: "111827",
          }),
        ],
      })
    );
  }

  if (contactLine) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        border: {
          bottom: {
            color: "D1D5DB",
            space: 6,
            style: BorderStyle.SINGLE,
            size: 6,
          },
        },
        children: [
          new TextRun({
            text: contactLine,
            size: 19,
            font: "Calibri",
            color: "4B5563",
          }),
        ],
      })
    );
  }

  // Date & role reference line
  const todayLabel = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  children.push(
    new Paragraph({
      spacing: { before: 80, after: 180 },
      children: [
        new TextRun({
          text: `${todayLabel}  ·  Re: ${draft.role} at ${draft.company}`,
          size: 19,
          font: "Calibri",
          color: "6B7280",
        }),
      ],
    })
  );

  const paragraphs = draft.content
    .trim()
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    const lines = para.split(/\n/);
    const runs: TextRun[] = [];
    lines.forEach((line, idx) => {
      runs.push(
        new TextRun({
          text: line,
          size: 22,
          font: "Calibri",
          color: "1F2937",
          break: idx > 0 ? 1 : undefined,
        })
      );
    });

    children.push(
      new Paragraph({
        spacing: { after: 160, line: 288 },
        children: runs,
      })
    );
  }

  const doc = new Document({
    creator: "BagChase",
    title: draft.title || `${draft.company} — ${draft.role} Cover Letter`,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1080, // 0.75 in
              right: 1080,
              bottom: 1080,
              left: 1080,
            },
          },
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

export function buildCoverLetterPrintableHtml(params: {
  draft: Pick<SavedDraft, "title" | "company" | "role" | "content">;
  candidateName?: string;
  contactLine?: string;
  autoPrint?: boolean;
}): string {
  const { draft, candidateName, contactLine, autoPrint } = params;
  const paragraphsHtml = draft.content
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p.trim()).replaceAll("\n", "<br />")}</p>`)
    .join("");

  const todayLabel = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(draft.title || `${draft.company} — ${draft.role}`)}</title>
  <style>
    @page { size: letter; margin: 0.85in; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background: #ffffff;
      margin: 0;
      padding: 36px 24px;
      line-height: 1.62;
      font-size: 14px;
    }
    .toolbar {
      max-width: 720px;
      margin: 0 auto 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      background: #f3f4f6;
      border-radius: 8px;
      font-size: 12px;
      color: #374151;
    }
    .toolbar button {
      background: #111827;
      color: #ffffff;
      border: 0;
      border-radius: 6px;
      padding: 7px 14px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .sheet { max-width: 720px; margin: 0 auto; }
    header { padding-bottom: 14px; border-bottom: 1px solid #d1d5db; margin-bottom: 22px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .contact { font-size: 12.5px; color: #4b5563; }
    .meta { font-size: 12.5px; color: #6b7280; margin-bottom: 20px; }
    p { margin: 0 0 14px; }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>Letterhead Cover Letter · Use <strong>Save as PDF</strong> in the print dialog</span>
    <button type="button" onclick="window.print()">Print / Save PDF</button>
  </div>
  <main class="sheet">
    ${
      candidateName || contactLine
        ? `<header>
            ${candidateName ? `<h1>${escapeHtml(candidateName)}</h1>` : ""}
            ${contactLine ? `<div class="contact">${escapeHtml(contactLine)}</div>` : ""}
          </header>`
        : ""
    }
    <div class="meta">${escapeHtml(todayLabel)} · Re: ${escapeHtml(draft.role)} at ${escapeHtml(draft.company)}</div>
    <article>${paragraphsHtml}</article>
  </main>
  ${autoPrint ? `<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 180); });</script>` : ""}
</body>
</html>`;
}
