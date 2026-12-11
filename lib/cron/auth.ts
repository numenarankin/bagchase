import "server-only";

import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

/**
 * Constant-time verification of Vercel Cron requests against
 * `Authorization: Bearer ${CRON_SECRET}`.
 *
 * Returns a typed `503` result when `CRON_SECRET` is not configured yet
 * (never throws at import/build time).
 */
export function verifyCronRequest(req: Request): CronAuthResult {
  const secret = getEnv().cronSecret;
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: "Cron authentication is not configured (CRON_SECRET missing).",
    };
  }

  const header = req.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: missing Bearer token.",
    };
  }

  const provided = header.slice("Bearer ".length).trim();
  if (!provided) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: empty Bearer token.",
    };
  }

  // Compare fixed-length SHA-256 digests so timingSafeEqual never leaks secret length.
  const providedDigest = crypto.createHash("sha256").update(provided, "utf8").digest();
  const expectedDigest = crypto.createHash("sha256").update(secret, "utf8").digest();

  if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: invalid cron token.",
    };
  }

  return { ok: true };
}

export function cronAuthErrorResponse(
  result: Extract<CronAuthResult, { ok: false }>
): NextResponse {
  return NextResponse.json({ error: result.error }, { status: result.status });
}
