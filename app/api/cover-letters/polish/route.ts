import { NextResponse } from "next/server";
import { generateOpenRouterText } from "@/lib/ai/openrouter";
import { STYLE_PROFILES } from "@/lib/cover-letters/data";
import { scrubClichesFromText } from "@/lib/cover-letters/engine";
import { polishCoverLetterRequestSchema } from "@/lib/cover-letters/schemas";
import { normalizeStyleProfileId } from "@/lib/cover-letters/server";
import { isOpenRouterConfigured } from "@/lib/env";
import { requireAuthedSupabase } from "@/lib/resumes/server";

export const maxDuration = 30;

export async function POST(request: Request) {
  const auth = await requireAuthedSupabase();
  if (!auth.ok) return auth.response;
  const { user } = auth.ctx;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = polishCoverLetterRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { content, avoidPhrases, styleProfileId, instruction } = parsed.data;
  const styleId = normalizeStyleProfileId(styleProfileId);
  const stylePreset =
    STYLE_PROFILES.find((s) => s.id === styleId) ?? STYLE_PROFILES[0];

  const mergedAvoid = Array.from(
    new Set([...avoidPhrases, ...stylePreset.avoidedCliches])
  ).filter(Boolean);

  if (!isOpenRouterConfigured()) {
    return NextResponse.json({
      content: scrubClichesFromText(content, mergedAvoid),
      aiUsed: false,
    });
  }

  try {
    const result = await generateOpenRouterText({
      tier: "fast",
      feature: "cover_letter_polish",
      userId: user.id,
      zdr: true,
      temperature: 0.35,
      maxOutputTokens: 4096,
      system: [
        "You tighten and de-cliché a candidate's cover letter.",
        "RULES:",
        "- Remove every listed cliché/buzzword and replace with crisp, natural executive phrasing.",
        "- Preserve 100% of factual details (employers, titles, metrics, names, dates). Never invent new claims.",
        `- Match style: ${stylePreset.name} (${stylePreset.tagline}).`,
        "- Return ONLY the revised cover letter text with no commentary.",
      ].join("\n"),
      prompt: [
        `AVOID PHRASES: ${mergedAvoid.join(", ")}`,
        instruction ? `USER INSTRUCTION: ${instruction}` : "",
        "",
        "COVER LETTER TO POLISH:",
        content,
      ]
        .filter(Boolean)
        .join("\n"),
    });

    return NextResponse.json({
      content: result.text.trim() || scrubClichesFromText(content, mergedAvoid),
      aiUsed: true,
      modelId: result.modelId,
    });
  } catch {
    return NextResponse.json({
      content: scrubClichesFromText(content, mergedAvoid),
      aiUsed: false,
    });
  }
}
