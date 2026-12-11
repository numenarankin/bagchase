import "server-only";

import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TabStopPosition,
  TabStopType,
  TextRun,
} from "docx";
import { resumeToMarkdown } from "./scoring";
import type { ResumeVariant } from "./types";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Generates a clean, deterministic, filesystem-safe export filename
 * (e.g. `Jane_Doe_Acme_C_Suite_EA_v1.0.docx`).
 */
export function buildResumeExportFilename(
  variant: Pick<ResumeVariant, "candidateName" | "name" | "version">,
  ext: "docx" | "md" | "pdf" | "html"
): string {
  const parts = [variant.candidateName, variant.name, variant.version]
    .map((part) =>
      (part || "")
        .trim()
        .replace(/[^a-zA-Z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
    )
    .filter(Boolean);

  const stem = (parts.join("_") || "Resume").slice(0, 90);
  return `${stem}.${ext}`;
}

export function buildResumeMarkdown(variant: ResumeVariant): string {
  return resumeToMarkdown(variant);
}

/**
 * Generates a clean, ATS-friendly `.docx` Word document buffer from a structured `ResumeVariant`.
 */
export async function buildResumeDocxBuffer(
  variant: ResumeVariant
): Promise<Buffer> {
  const children: Paragraph[] = [];

  // Candidate Name Header
  children.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: variant.candidateName || variant.name || "Candidate",
          bold: true,
          size: 36, // 18pt
          font: "Calibri",
          color: "111827",
        }),
      ],
    })
  );

  // Headline
  if (variant.headline) {
    children.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: variant.headline,
            bold: true,
            size: 21, // 10.5pt
            font: "Calibri",
            color: "374151",
          }),
        ],
      })
    );
  }

  // Contact line
  if (variant.contactLine) {
    children.push(
      new Paragraph({
        spacing: { after: 180 },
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
            text: variant.contactLine,
            size: 19, // 9.5pt
            font: "Calibri",
            color: "4B5563",
          }),
        ],
      })
    );
  }

  const pushSectionHeading = (title: string) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 80 },
        border: {
          bottom: {
            color: "E5E7EB",
            space: 3,
            style: BorderStyle.SINGLE,
            size: 4,
          },
        },
        children: [
          new TextRun({
            text: title.toUpperCase(),
            bold: true,
            size: 20, // 10pt
            font: "Calibri",
            color: "1F2937",
          }),
        ],
      })
    );
  };

  // Summary
  if (variant.summary) {
    pushSectionHeading("Summary");
    children.push(
      new Paragraph({
        spacing: { after: 120, line: 276 },
        children: [
          new TextRun({
            text: variant.summary,
            size: 21,
            font: "Calibri",
            color: "1F2937",
          }),
        ],
      })
    );
  }

  // Core Skills
  if (variant.skills.length > 0) {
    pushSectionHeading("Core Skills");
    children.push(
      new Paragraph({
        spacing: { after: 120, line: 260 },
        children: [
          new TextRun({
            text: variant.skills.join("  •  "),
            size: 20,
            font: "Calibri",
            color: "1F2937",
          }),
        ],
      })
    );
  }

  // Experience
  if (variant.experience.length > 0) {
    pushSectionHeading("Experience");
    for (const exp of variant.experience) {
      children.push(
        new Paragraph({
          spacing: { before: 120, after: 30 },
          tabStops: [
            {
              type: TabStopType.RIGHT,
              position: TabStopPosition.MAX,
            },
          ],
          children: [
            new TextRun({
              text: exp.role || "Role",
              bold: true,
              size: 22,
              font: "Calibri",
              color: "111827",
            }),
            ...(exp.company
              ? [
                  new TextRun({
                    text: ` — ${exp.company}`,
                    size: 22,
                    font: "Calibri",
                    color: "374151",
                  }),
                ]
              : []),
            ...(exp.period
              ? [
                  new TextRun({
                    text: `\t${exp.period}`,
                    size: 19,
                    font: "Calibri",
                    color: "6B7280",
                  }),
                ]
              : []),
          ],
        })
      );

      if (exp.location) {
        children.push(
          new Paragraph({
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: exp.location,
                italics: true,
                size: 19,
                font: "Calibri",
                color: "6B7280",
              }),
            ],
          })
        );
      }

      for (const bullet of exp.bullets) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 50, line: 264 },
            children: [
              new TextRun({
                text: bullet,
                size: 20,
                font: "Calibri",
                color: "1F2937",
              }),
            ],
          })
        );
      }
    }
  }

  // Education
  if (variant.education.length > 0) {
    pushSectionHeading("Education");
    for (const edu of variant.education) {
      children.push(
        new Paragraph({
          spacing: { before: 60, after: 40 },
          tabStops: [
            {
              type: TabStopType.RIGHT,
              position: TabStopPosition.MAX,
            },
          ],
          children: [
            new TextRun({
              text: edu.school,
              bold: true,
              size: 21,
              font: "Calibri",
              color: "111827",
            }),
            ...(edu.degree
              ? [
                  new TextRun({
                    text: ` — ${edu.degree}`,
                    size: 21,
                    font: "Calibri",
                    color: "374151",
                  }),
                ]
              : []),
            ...(edu.year
              ? [
                  new TextRun({
                    text: `\t${edu.year}`,
                    size: 19,
                    font: "Calibri",
                    color: "6B7280",
                  }),
                ]
              : []),
          ],
        })
      );
    }
  }

  const doc = new Document({
    creator: "BagChase",
    title: `${variant.candidateName || "Candidate"} — ${variant.name}`,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720, // 0.5 in
              right: 820,
              bottom: 720,
              left: 820,
            },
          },
        },
        children,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

/**
 * Generates clean, ATS-friendly, XSS-escaped printable HTML ready for instant
 * Save-as-PDF in any browser (`GET /api/resumes/[id]/export?format=pdf`).
 */
export function buildResumePrintableHtml(
  variant: ResumeVariant,
  autoPrint = false
): string {
  const title = escapeHtml(
    `${variant.candidateName || "Candidate"} — ${variant.name}`
  );
  const expHtml = variant.experience
    .map((exp) => {
      const bulletsHtml = exp.bullets
        .map((b) => `<li>${escapeHtml(b)}</li>`)
        .join("");
      return `
        <article class="exp-item">
          <div class="exp-head">
            <div>
              <strong>${escapeHtml(exp.role)}</strong>
              ${exp.company ? `<span class="muted"> — ${escapeHtml(exp.company)}</span>` : ""}
            </div>
            <div class="meta">${escapeHtml([exp.period, exp.location].filter(Boolean).join(" · "))}</div>
          </div>
          ${bulletsHtml ? `<ul>${bulletsHtml}</ul>` : ""}
        </article>
      `;
    })
    .join("");

  const eduHtml = variant.education
    .map(
      (edu) => `
      <div class="edu-item">
        <div><strong>${escapeHtml(edu.school)}</strong>${edu.degree ? ` — ${escapeHtml(edu.degree)}` : ""}</div>
        <div class="meta">${escapeHtml(edu.year)}</div>
      </div>
    `
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    @page { size: letter; margin: 0.55in 0.65in; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background: #ffffff;
      margin: 0;
      padding: 32px 24px;
      line-height: 1.45;
      font-size: 13px;
    }
    .sheet { max-width: 780px; margin: 0 auto; }
    .toolbar {
      max-width: 780px;
      margin: 0 auto 20px;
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
    h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: -0.01em; }
    .headline { font-size: 13.5px; font-weight: 600; color: #374151; margin: 0 0 4px; }
    .contact { font-size: 12px; color: #4b5563; padding-bottom: 12px; border-bottom: 1px solid #d1d5db; margin-bottom: 16px; }
    h2 {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #374151;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 4px;
      margin: 18px 0 8px;
    }
    p { margin: 0 0 10px; }
    .skills { color: #1f2937; }
    .exp-item { margin-bottom: 12px; page-break-inside: avoid; }
    .exp-head, .edu-item { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
    .muted { color: #374151; }
    .meta { font-size: 11.5px; color: #6b7280; white-space: nowrap; }
    ul { margin: 5px 0 0 18px; padding: 0; }
    li { margin-bottom: 4px; }
    @media print {
      body { padding: 0; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>ATS-Clean Printable Resume · Use <strong>Save as PDF</strong> in the print dialog</span>
    <button type="button" onclick="window.print()">Print / Save PDF</button>
  </div>
  <main class="sheet">
    <header>
      <h1>${escapeHtml(variant.candidateName || variant.name)}</h1>
      ${variant.headline ? `<p class="headline">${escapeHtml(variant.headline)}</p>` : ""}
      ${variant.contactLine ? `<div class="contact">${escapeHtml(variant.contactLine)}</div>` : ""}
    </header>
    ${variant.summary ? `<section><h2>Summary</h2><p>${escapeHtml(variant.summary)}</p></section>` : ""}
    ${variant.skills.length > 0 ? `<section><h2>Core Skills</h2><p class="skills">${escapeHtml(variant.skills.join(" · "))}</p></section>` : ""}
    ${expHtml ? `<section><h2>Experience</h2>${expHtml}</section>` : ""}
    ${eduHtml ? `<section><h2>Education</h2>${eduHtml}</section>` : ""}
  </main>
  ${autoPrint ? `<script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 180); });</script>` : ""}
</body>
</html>`;
}
