import crypto from "node:crypto";
import dns from "node:dns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockTryCreateAdminSupabaseClient = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  tryCreateAdminSupabaseClient: () => mockTryCreateAdminSupabaseClient(),
}));

import {
  assertSafeExternalUrl,
  assertSafeExternalUrlResolved,
  decryptSecret,
  EncryptionError,
  encryptSecret,
  isSafeExternalUrl,
  resolveEncryptionKey,
  signStateToken,
  UnsafeUrlError,
  verifyStateToken,
} from "@/lib/security/encryption";
import { verifyCronRequest } from "@/lib/cron/auth";
import {
  isEmailWhitelisted,
  isEmailWhitelistedSync,
  isEnvWhitelistActive,
} from "@/lib/auth/whitelist";
import {
  checkAndRecordJSearchSpend,
  checkJSearchSpendLimit,
  getWeeklyApiSpend,
} from "@/lib/usage/ledger";
import {
  parseCsvMatrix,
  parseLinkedInConnectionsCsv,
} from "@/components/onboarding/csv-parser";
import {
  configPatchSchema,
  dreamJobPromptSchema,
  dreamJobRubricSchema,
  settingsPatchSchema,
} from "@/lib/config/schemas";
import {
  computeConfigReadiness,
  formatHourlyEquivalent,
  formatUsd,
  fromDbDiscoveryCadence,
  fromDbJobSources,
  fromDbMirroringIntensity,
  fromDbResumeExportFormat,
  INITIAL_AFFILIATIONS,
  INITIAL_APPLICATION_PROFILE,
  INITIAL_SEARCH_CONFIG,
  normalizeScoringWeights,
  toDbDiscoveryCadence,
  toDbJobSources,
  toDbMirroringIntensity,
  toDbResumeExportFormat,
} from "@/lib/config/data";

// ---------------------------------------------------------------------------
// 1. lib/security/encryption.ts
// ---------------------------------------------------------------------------
describe("lib/security/encryption", () => {
  const hexKey = crypto.randomBytes(32).toString("hex");
  const base64Key = crypto.randomBytes(32).toString("base64");
  const base64UrlKey = crypto.randomBytes(32).toString("base64url");

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("encrypts and decrypts round-trip with a 64-char hex 32-byte key", () => {
    const plaintext = "sk-or-v1-super-secret-token-12345";
    const encrypted = encryptSecret(plaintext, hexKey);

    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted.split(":")).toHaveLength(4);
    expect(encrypted).not.toContain(plaintext);
    expect(decryptSecret(encrypted, hexKey)).toBe(plaintext);

    // Random IV ensures non-deterministic ciphertexts
    const encryptedAgain = encryptSecret(plaintext, hexKey);
    expect(encryptedAgain).not.toBe(encrypted);
    expect(decryptSecret(encryptedAgain, hexKey)).toBe(plaintext);
  });

  it("encrypts and decrypts round-trip with standard and URL-safe base64 32-byte keys", () => {
    const plaintext = "hunter_live_key_abc987";

    const encB64 = encryptSecret(plaintext, base64Key);
    expect(decryptSecret(encB64, base64Key)).toBe(plaintext);

    const encB64Url = encryptSecret(plaintext, base64UrlKey);
    expect(decryptSecret(encB64Url, base64UrlKey)).toBe(plaintext);
  });

  it("rejects invalid key lengths", () => {
    expect(() => resolveEncryptionKey("too-short")).toThrow(EncryptionError);
    expect(() => resolveEncryptionKey("a".repeat(62))).toThrow(EncryptionError);
  });

  it("rejects tampered ciphertext, auth tag, wrong key, and malformed payloads", () => {
    const encrypted = encryptSecret("sensitive-oauth-refresh-token", hexKey);
    const [version, ivB64, tagB64, ctB64] = encrypted.split(":");

    // Flip a byte in the ciphertext
    const ctBuf = Buffer.from(ctB64, "base64");
    ctBuf[0] ^= 0xff;
    const tamperedCt = [version, ivB64, tagB64, ctBuf.toString("base64")].join(":");
    expect(() => decryptSecret(tamperedCt, hexKey)).toThrow(EncryptionError);

    // Flip a byte in the auth tag
    const tagBuf = Buffer.from(tagB64, "base64");
    tagBuf[0] ^= 0x01;
    const tamperedTag = [version, ivB64, tagBuf.toString("base64"), ctB64].join(":");
    expect(() => decryptSecret(tamperedTag, hexKey)).toThrow(EncryptionError);

    // Decrypt with wrong key
    expect(() => decryptSecret(encrypted, base64Key)).toThrow(EncryptionError);

    // Unsupported version & malformed format
    expect(() => decryptSecret(`v2:${ivB64}:${tagB64}:${ctB64}`, hexKey)).toThrow(
      EncryptionError
    );
    expect(() => decryptSecret("not-a-valid-payload", hexKey)).toThrow(
      EncryptionError
    );
  });

  it("signs and verifies HMAC state tokens and rejects tampered or expired tokens", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));

    const payload = { userId: "usr_123", nonce: "abc-xyz" };
    const token = signStateToken(payload, 300, hexKey);

    expect(verifyStateToken<typeof payload>(token, hexKey)).toEqual(payload);

    // Wrong key fails verification
    expect(verifyStateToken(token, base64Key)).toBeNull();

    // Tampered payload fails verification
    const [body, sig] = token.split(".");
    const tamperedBody = Buffer.from(
      JSON.stringify({ p: { userId: "usr_evil", nonce: "abc-xyz" }, exp: 9999999999 })
    ).toString("base64url");
    expect(verifyStateToken(`${tamperedBody}.${sig}`, hexKey)).toBeNull();

    // Tampered signature fails verification
    const flippedSig = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    expect(verifyStateToken(`${body}.${flippedSig}`, hexKey)).toBeNull();

    // Expiration boundary: valid at +300s, expired at +301s
    vi.advanceTimersByTime(300_000);
    expect(verifyStateToken<typeof payload>(token, hexKey)).toEqual(payload);

    vi.advanceTimersByTime(1_000);
    expect(verifyStateToken<typeof payload>(token, hexKey)).toBeNull();
  });

  it("blocks SSRF targets and allows safe external HTTPS URLs", () => {
    const blockedUrls = [
      "http://localhost",
      "http://localhost:3000/api",
      "http://sub.localhost/test",
      "http://127.0.0.1",
      "http://127.0.0.1:8080/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://10.0.0.1/internal",
      "http://172.16.0.5/",
      "http://192.168.1.1/",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::127.0.0.1]/",
      "http://[0:0:0:0:0:0:7f00:1]/",
      "http://[64:ff9b::127.0.0.1]/",
      "http://[64:ff9b:1::1]/",
      "http://[100::1]/",
      "http://[2001:db8::1]/",
      "http://[2002:7f00:1::1]/",
      "http://[fec0::1]/",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://2130706433/",
      "http://user:pass@boards.greenhouse.io/",
      "file:///etc/passwd",
      "ftp://boards.greenhouse.io/file",
      "javascript:alert(1)",
    ];

    for (const url of blockedUrls) {
      expect(() => assertSafeExternalUrl(url), `Expected blocked: ${url}`).toThrow(
        UnsafeUrlError
      );
      expect(isSafeExternalUrl(url)).toBe(false);
    }

    const allowedUrls = [
      "https://boards.greenhouse.io/stripe/jobs/123456",
      "https://jobs.ashbyhq.com/linear/abcdef",
      "https://jobs.lever.co/openai/role-1",
      "https://[2606:4700:4700::1111]/careers",
    ];

    for (const url of allowedUrls) {
      const parsed = assertSafeExternalUrl(url);
      expect(parsed.href).toBe(url);
      expect(isSafeExternalUrl(url)).toBe(true);
    }
  });

  it("verifies resolved DNS records in assertSafeExternalUrlResolved", async () => {
    const lookupSpy = vi.spyOn(dns.promises, "lookup");

    // Public IPs succeed
    lookupSpy.mockResolvedValueOnce([
      { address: "104.18.2.10", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    const safe = await assertSafeExternalUrlResolved(
      "https://boards.greenhouse.io/stripe/jobs/1"
    );
    expect(safe.hostname).toBe("boards.greenhouse.io");

    // Rebinding / private IPv4 among multiple records must be blocked
    lookupSpy.mockResolvedValueOnce([
      { address: "104.18.2.10", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    await expect(
      assertSafeExternalUrlResolved("https://rebind.example.com/jobs")
    ).rejects.toThrow(UnsafeUrlError);

    // NAT64 IPv6 resolution must be blocked
    lookupSpy.mockResolvedValueOnce([
      { address: "64:ff9b::127.0.0.1", family: 6 },
    ] as unknown as Awaited<ReturnType<typeof dns.promises.lookup>>);

    await expect(
      assertSafeExternalUrlResolved("https://nat64.example.com/jobs")
    ).rejects.toThrow(UnsafeUrlError);

    lookupSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// 2. lib/cron/auth.ts
// ---------------------------------------------------------------------------
describe("lib/cron/auth", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 503 when CRON_SECRET is not configured", () => {
    vi.stubEnv("CRON_SECRET", "");
    const req = new Request("https://bagchase.app/api/cron/discover", {
      headers: { Authorization: "Bearer anything" },
    });

    const result = verifyCronRequest(req);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(503);
    }
  });

  it("accepts a valid Bearer token matching CRON_SECRET", () => {
    vi.stubEnv("CRON_SECRET", "super-secret-cron-token-2026");
    const req = new Request("https://bagchase.app/api/cron/discover", {
      headers: { Authorization: "Bearer super-secret-cron-token-2026" },
    });

    expect(verifyCronRequest(req)).toEqual({ ok: true });
  });

  it("rejects missing, empty, non-Bearer, or wrong tokens with 401", () => {
    vi.stubEnv("CRON_SECRET", "super-secret-cron-token-2026");

    const cases = [
      new Request("https://bagchase.app/api/cron/discover"),
      new Request("https://bagchase.app/api/cron/discover", {
        headers: { Authorization: "Basic dXNlcjpwYXNz" },
      }),
      new Request("https://bagchase.app/api/cron/discover", {
        headers: { Authorization: "Bearer    " },
      }),
      new Request("https://bagchase.app/api/cron/discover", {
        headers: { Authorization: "Bearer wrong-token" },
      }),
      new Request("https://bagchase.app/api/cron/discover", {
        headers: { Authorization: "Bearer super-secret-cron-token-202" },
      }),
    ];

    for (const req of cases) {
      const result = verifyCronRequest(req);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(401);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// 3. lib/usage/ledger.ts
// ---------------------------------------------------------------------------
describe("lib/usage/ledger", () => {
  beforeEach(() => {
    mockTryCreateAdminSupabaseClient.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function mockAdminWithRpcSpend(totalCostUsd: number, totalRequests = 100) {
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    const rpcMock = vi.fn().mockResolvedValue({
      data: [
        {
          total_cost_usd: totalCostUsd,
          total_requests: totalRequests,
          window_start: "2026-06-01T00:00:00.000Z",
        },
      ],
      error: null,
    });

    mockTryCreateAdminSupabaseClient.mockReturnValue({
      rpc: rpcMock,
      from: vi.fn().mockReturnValue({
        insert: insertMock,
      }),
    });

    return { rpcMock, insertMock };
  }

  it("allows calls safely below JSEARCH_WEEKLY_SPEND_LIMIT_USD", async () => {
    vi.stubEnv("JSEARCH_WEEKLY_SPEND_LIMIT_USD", "50");
    vi.stubEnv("JSEARCH_COST_PER_REQUEST_USD", "0.005");
    mockAdminWithRpcSpend(12.5, 2500);

    const res = await checkJSearchSpendLimit(4);
    expect(res.allowed).toBe(true);
    expect(res.currentSpendUsd).toBe(12.5);
    expect(res.projectedSpendUsd).toBe(12.52);
    expect(res.limitUsd).toBe(50);
    expect(res.remainingUsd).toBe(37.5);
    expect(res.ledgerAvailable).toBe(true);
  });

  it("enforces exact boundary at JSEARCH_WEEKLY_SPEND_LIMIT_USD", async () => {
    vi.stubEnv("JSEARCH_WEEKLY_SPEND_LIMIT_USD", "50");
    vi.stubEnv("JSEARCH_COST_PER_REQUEST_USD", "0.005");

    // 49.995 + 0.005 === 50.000 -> allowed (reaches cap cleanly)
    mockAdminWithRpcSpend(49.995, 9999);
    const exactFit = await checkJSearchSpendLimit(1);
    expect(exactFit.allowed).toBe(true);
    expect(exactFit.projectedSpendUsd).toBe(50);

    // 49.995 + 0.010 === 50.005 > 50 -> blocked
    const overByOneUnit = await checkJSearchSpendLimit(2);
    expect(overByOneUnit.allowed).toBe(false);
    expect(overByOneUnit.projectedSpendUsd).toBe(50.005);
    expect(overByOneUnit.reason).toContain("circuit breaker triggered");

    // spend === limitUsd ($50.00) -> further calls blocked
    mockAdminWithRpcSpend(50, 10000);
    const atCap = await checkJSearchSpendLimit(1);
    expect(atCap.allowed).toBe(false);
    expect(atCap.remainingUsd).toBe(0);
    expect(atCap.projectedSpendUsd).toBe(50.005);

    // spend > limitUsd ($52.10) -> further calls blocked
    mockAdminWithRpcSpend(52.1, 10420);
    const overCap = await checkJSearchSpendLimit(1);
    expect(overCap.allowed).toBe(false);
    expect(overCap.remainingUsd).toBe(0);
  });

  it("records usage only when checkAndRecordJSearchSpend is allowed", async () => {
    vi.stubEnv("JSEARCH_WEEKLY_SPEND_LIMIT_USD", "10");
    vi.stubEnv("JSEARCH_COST_PER_REQUEST_USD", "0.05");

    // Allowed path -> inserts row
    const { insertMock: insertAllowed } = mockAdminWithRpcSpend(9.5, 190);
    const allowedRes = await checkAndRecordJSearchSpend({
      userId: "user-1",
      endpoint: "/search",
      requestUnits: 2,
    });
    expect(allowedRes.allowed).toBe(true);
    expect(insertAllowed).toHaveBeenCalledTimes(1);
    expect(insertAllowed).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "jsearch",
        request_units: 2,
        estimated_cost_usd: 0.1,
      })
    );

    // Blocked path -> does NOT insert row
    const { insertMock: insertBlocked } = mockAdminWithRpcSpend(10.0, 200);
    const blockedRes = await checkAndRecordJSearchSpend({
      userId: "user-1",
      endpoint: "/search",
      requestUnits: 1,
    });
    expect(blockedRes.allowed).toBe(false);
    expect(insertBlocked).not.toHaveBeenCalled();
  });

  it("falls back to paginated table aggregation if RPC fails and fails CLOSED when ledger is unavailable or write fails", async () => {
    const rangeMock = vi.fn().mockResolvedValueOnce({
      data: [
        { estimated_cost_usd: 1.25, request_units: 250 },
        { estimated_cost_usd: 0.75, request_units: 150 },
      ],
      error: null,
    });
    const orderMock = vi.fn().mockReturnValue({ range: rangeMock });
    const gteMock = vi.fn().mockReturnValue({ order: orderMock });
    const eqMock = vi.fn().mockReturnValue({ gte: gteMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });

    mockTryCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "rpc missing" } }),
      from: vi.fn().mockReturnValue({ select: selectMock }),
    });

    const snapshot = await getWeeklyApiSpend("jsearch", 7);
    expect(snapshot.ledgerAvailable).toBe(true);
    expect(snapshot.totalCostUsd).toBe(2);
    expect(snapshot.totalRequests).toBe(400);
    expect(rangeMock).toHaveBeenCalledWith(0, 999);

    // Without admin client -> ledger unavailable -> checkJSearchSpendLimit fails CLOSED
    mockTryCreateAdminSupabaseClient.mockReturnValue(null);
    const degraded = await getWeeklyApiSpend("jsearch", 7);
    expect(degraded.ledgerAvailable).toBe(false);
    expect(degraded.totalCostUsd).toBe(0);

    const closedCheck = await checkJSearchSpendLimit(1);
    expect(closedCheck.allowed).toBe(false);
    expect(closedCheck.ledgerAvailable).toBe(false);
    expect(closedCheck.reason).toContain("Spend ledger unavailable");

    // When recording spend fails -> checkAndRecordJSearchSpend fails CLOSED
    const failingInsert = vi
      .fn()
      .mockResolvedValue({ error: { message: "db write error" } });
    mockTryCreateAdminSupabaseClient.mockReturnValue({
      rpc: vi.fn().mockResolvedValue({
        data: [
          {
            total_cost_usd: 5,
            total_requests: 1000,
            window_start: "2026-06-01T00:00:00.000Z",
          },
        ],
        error: null,
      }),
      from: vi.fn().mockReturnValue({ insert: failingInsert }),
    });

    const writeFailedRes = await checkAndRecordJSearchSpend({
      userId: "user-1",
      endpoint: "/search",
      requestUnits: 1,
    });
    expect(writeFailedRes.allowed).toBe(false);
    expect(writeFailedRes.reason).toBe("Failed to record spend in ledger.");
  });
});

// ---------------------------------------------------------------------------
// 4. components/onboarding/csv-parser.ts
// ---------------------------------------------------------------------------
describe("components/onboarding/csv-parser", () => {
  it("parses RFC-4180 CSV with BOM, quoted commas, escaped quotes, and CRLF", () => {
    const raw =
      '\uFEFFName,Title,Company\r\n"Jane Doe","VP, Operations & ""Chief"" of Staff","Acme, Inc."\r\n';
    const matrix = parseCsvMatrix(raw);

    expect(matrix).toHaveLength(2);
    expect(matrix[0]).toEqual(["Name", "Title", "Company"]);
    expect(matrix[1]).toEqual([
      "Jane Doe",
      'VP, Operations & "Chief" of Staff',
      "Acme, Inc.",
    ]);
  });

  it("parses LinkedIn Connections.csv with 3-line preamble, dates, dedupe, and consumer-email exclusion", () => {
    const sampleCsv = [
      "Notes:",
      '"When exporting your connection data, you may notice that some of the email addresses are missing."',
      "",
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
      'Sarah,Jenkins,https://www.linkedin.com/in/sarah-jenkins/,sarah.jenkins@stripe.com,"Stripe, Inc.","VP, People & Ops",12 Jan 2024',
      // Duplicate by LinkedIn URL (without trailing slash) -> should be skipped
      "Sarah,Jenkins,https://www.linkedin.com/in/sarah-jenkins,sarah.jenkins@stripe.com,Stripe,VP People,12 Jan 2024",
      // Consumer Gmail -> companyDomain must be null
      "Marcus,Vance,https://www.linkedin.com/in/marcusvance,mvance@gmail.com,Anthropic,Executive Recruiter,5 Sep 2023",
      // Consumer Outlook -> companyDomain must be null; ISO date format
      "Elena,Rostova,,elena.r@outlook.com,Notion,Chief of Staff,2025-02-14",
      // Duplicate by email (no URL) -> should be skipped
      "Elena,Rostova,,ELENA.R@OUTLOOK.COM,Notion,Chief of Staff,2025-02-14",
      // Same company (case-insensitive) as Stripe above, no URL/email -> dedupe by name+company
      'David,Kim,,,anthropic,"Senior Recruiter, G&A",03 Dec 2024',
      "David,Kim,,,Anthropic,Recruiter,03 Dec 2024",
      // Invalid short name -> skipped
      "A,,,,Acme,Intern,01 Jan 2024",
    ].join("\r\n");

    const result = parseLinkedInConnectionsCsv(sampleCsv);

    expect(result.contacts).toHaveLength(4);
    expect(result.skippedRows).toBe(4); // 3 duplicates + 1 single-char name
    expect(result.uniqueCompanies).toBe(3); // "stripe, inc.", "anthropic", "notion"

    const [sarah, marcus, elena, david] = result.contacts;

    expect(sarah).toEqual({
      name: "Sarah Jenkins",
      initials: "SJ",
      title: "VP, People & Ops",
      company: "Stripe, Inc.",
      companyDomain: "stripe.com",
      linkedinUrl: "https://www.linkedin.com/in/sarah-jenkins",
      linkedinHandle: "sarah-jenkins",
      email: "sarah.jenkins@stripe.com",
      connectedOn: "2024-01-12",
    });

    expect(marcus.companyDomain).toBeNull();
    expect(marcus.email).toBe("mvance@gmail.com");
    expect(marcus.connectedOn).toBe("2023-09-05");
    expect(marcus.linkedinHandle).toBe("marcusvance");

    expect(elena.companyDomain).toBeNull();
    expect(elena.connectedOn).toBe("2025-02-14");

    expect(david.title).toBe("Senior Recruiter, G&A");
    expect(david.connectedOn).toBe("2024-12-03");
    expect(david.initials).toBe("DK");
  });

  it("returns empty contacts when header row cannot be found", () => {
    const result = parseLinkedInConnectionsCsv("foo,bar,baz\n1,2,3");
    expect(result.contacts).toEqual([]);
    expect(result.uniqueCompanies).toBe(0);
    expect(result.skippedRows).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// 5. lib/config/schemas.ts & lib/config/data.ts
// ---------------------------------------------------------------------------
describe("lib/config/schemas & lib/config/data", () => {
  it("validates Dream Job rubric and prompt schemas", () => {
    const validRubric = {
      mustHaves: ["100% US Remote", "W-2 Full-Time"],
      idealTraits: ["CEO 1:1 support"],
      redFlags: ["Staffing agency"],
      searchQueries: ["Remote Executive Assistant to CEO W-2"],
    };
    expect(dreamJobRubricSchema.safeParse(validRubric).success).toBe(true);

    // Rejects blank entries after trim
    expect(
      dreamJobRubricSchema.safeParse({
        ...validRubric,
        mustHaves: ["   "],
      }).success
    ).toBe(false);

    // Rejects > 25 mustHaves
    expect(
      dreamJobRubricSchema.safeParse({
        ...validRubric,
        mustHaves: Array.from({ length: 26 }, (_, i) => `item ${i}`),
      }).success
    ).toBe(false);

    // Prompt requires at least 10 chars
    expect(dreamJobPromptSchema.safeParse({ dreamJobPrompt: "short" }).success).toBe(
      false
    );
    expect(
      dreamJobPromptSchema.safeParse({
        dreamJobPrompt: "100% remote W-2 Executive Assistant supporting a founder.",
      }).success
    ).toBe(true);
  });

  it("validates full-USD compensation fields in configPatchSchema and settingsPatchSchema", () => {
    expect(
      configPatchSchema.safeParse({
        compFloorUsd: 95_000,
        compTargetUsd: 125_000,
        requiresHealthcare: true,
        excludeAgencies: true,
      }).success
    ).toBe(true);

    // Rejects negative, fractional, and above-$2M USD values
    expect(configPatchSchema.safeParse({ compFloorUsd: -1 }).success).toBe(false);
    expect(configPatchSchema.safeParse({ compFloorUsd: 95_000.5 }).success).toBe(false);
    expect(configPatchSchema.safeParse({ compTargetUsd: 2_500_000 }).success).toBe(
      false
    );

    expect(
      settingsPatchSchema.safeParse({
        criteria: {
          compFloorUsd: 100_000,
          requiresHealthcare: true,
          workModes: ["Remote"],
        },
      }).success
    ).toBe(true);
    expect(
      settingsPatchSchema.safeParse({
        criteria: { compFloorUsd: -500 },
      }).success
    ).toBe(false);

    // Validates customCareerUrls against SSRF & profile URLs against non-HTTP(S) schemes
    expect(
      configPatchSchema.safeParse({
        customCareerUrls: ["https://boards.greenhouse.io/stripe"],
        roleLevels: ["C-Suite / Founder Support"],
        companyStages: ["Series A–B"],
        teamSizePreference: "50-300 employees",
      }).success
    ).toBe(true);

    expect(
      configPatchSchema.safeParse({
        customCareerUrls: ["http://169.254.169.254/latest/meta-data/"],
      }).success
    ).toBe(false);

    expect(
      configPatchSchema.safeParse({
        applicationProfile: {
          linkedinUrl: "javascript:alert(1)",
        },
      }).success
    ).toBe(false);

    expect(
      configPatchSchema.safeParse({
        applicationProfile: {
          linkedinUrl: "https://www.linkedin.com/in/candidate",
          portfolioUrl: "",
        },
      }).success
    ).toBe(true);
  });

  it("formats full-USD amounts and 2080-hr hourly equivalents accurately", () => {
    expect(formatUsd(95_000)).toBe("$95,000");
    expect(formatUsd(120_000.4)).toBe("$120,000");
    expect(formatUsd(-100)).toBe("$0");
    expect(formatUsd(Number.NaN)).toBe("$0");

    // 2080 hours/year standard conversion
    expect(formatHourlyEquivalent(104_000)).toBe("≈ $50.00/hr");
    expect(formatHourlyEquivalent(95_000)).toBe("≈ $45.67/hr");
    expect(formatHourlyEquivalent(0)).toBe("≈ $0.00/hr");
    expect(formatHourlyEquivalent(-50_000)).toBe("≈ $0.00/hr");
  });

  it("computes config readiness score and missing items accurately", () => {
    // Initial default config has no affiliations or application profile yet -> 6/8 (75%)
    const initialReadiness = computeConfigReadiness(
      INITIAL_SEARCH_CONFIG,
      INITIAL_AFFILIATIONS,
      INITIAL_APPLICATION_PROFILE
    );
    expect(initialReadiness.completedChecks).toBe(6);
    expect(initialReadiness.totalChecks).toBe(8);
    expect(initialReadiness.score).toBe(75);
    expect(initialReadiness.missingItems).toEqual([
      "Background & affiliations",
      "Application profile",
    ]);

    // Fully configured -> 8/8 (100%)
    const fullReadiness = computeConfigReadiness(
      INITIAL_SEARCH_CONFIG,
      {
        schools: [{ id: "s1", name: "University of Texas", aliases: ["UT Austin"] }],
        pastEmployers: [],
        cities: ["Austin, TX"],
        communities: [],
      },
      {
        ...INITIAL_APPLICATION_PROFILE,
        phone: "512-555-0199",
        city: "Austin",
        linkedinUrl: "https://www.linkedin.com/in/candidate",
      }
    );
    expect(fullReadiness.completedChecks).toBe(8);
    expect(fullReadiness.totalChecks).toBe(8);
    expect(fullReadiness.score).toBe(100);
    expect(fullReadiness.missingItems).toEqual([]);

    // Broken comp target (< floor) and disabled job sources lower readiness
    const degradedReadiness = computeConfigReadiness(
      {
        ...INITIAL_SEARCH_CONFIG,
        dreamJobPrompt: "Too short",
        compFloorUsd: 100_000,
        compTargetUsd: 90_000,
        jobSources: INITIAL_SEARCH_CONFIG.jobSources.map((s) => ({
          ...s,
          enabled: false,
        })),
      },
      INITIAL_AFFILIATIONS,
      INITIAL_APPLICATION_PROFILE
    );
    expect(degradedReadiness.missingItems).toContain("Dream Job prompt & rubric");
    expect(degradedReadiness.missingItems).toContain("EA gates & compensation floor");
    expect(degradedReadiness.missingItems).toContain("Active discovery channels");
    expect(degradedReadiness.completedChecks).toBe(3);
  });

  it("round-trips DB <-> UI config mappers cleanly", () => {
    expect(toDbResumeExportFormat("PDF")).toBe("pdf");
    expect(toDbResumeExportFormat("Markdown")).toBe("md");
    expect(fromDbResumeExportFormat("docx")).toBe("DOCX");
    expect(fromDbResumeExportFormat("md")).toBe("Markdown");

    expect(toDbMirroringIntensity(30)).toBe("subtle");
    expect(toDbMirroringIntensity(70)).toBe("balanced");
    expect(toDbMirroringIntensity(90)).toBe("strict");
    expect(fromDbMirroringIntensity("subtle")).toBe(35);
    expect(fromDbMirroringIntensity("balanced")).toBe(75);
    expect(fromDbMirroringIntensity("strict")).toBe(95);

    expect(toDbDiscoveryCadence("Every 6h")).toBe("every_6h");
    expect(fromDbDiscoveryCadence("every_6h")).toBe("Every 6h");

    const dbSources = toDbJobSources(INITIAL_SEARCH_CONFIG.jobSources);
    expect(dbSources.ats_feeds).toBe(true);
    expect(fromDbJobSources(dbSources)).toHaveLength(4);

    const weights = normalizeScoringWeights({ roleFit: 35, compensationFit: 25 });
    expect(weights.roleFit).toBe(35);
    expect(weights.compensationFit).toBe(25);
    expect(weights.benefitsAndHealthcare).toBe(15);
  });
});

// ---------------------------------------------------------------------------
// 6. lib/auth/whitelist.ts
// ---------------------------------------------------------------------------
describe("lib/auth/whitelist", () => {
  beforeEach(() => {
    mockTryCreateAdminSupabaseClient.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function mockAdminAllowedEmails(options: {
    matchRow: { email: string } | null;
    matchError?: { code?: string; message: string } | null;
    tableCount?: number;
    countError?: { code?: string; message: string } | null;
  }) {
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: options.matchRow,
      error: options.matchError ?? null,
    });
    const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });

    const selectMock = vi
      .fn()
      .mockImplementation((_cols: string, opts?: { count?: string; head?: boolean }) => {
        if (opts?.head) {
          return Promise.resolve({
            count: options.tableCount ?? 0,
            error: options.countError ?? null,
          });
        }
        return { eq: eqMock };
      });

    const fromMock = vi.fn().mockReturnValue({ select: selectMock });
    mockTryCreateAdminSupabaseClient.mockReturnValue({ from: fromMock });
    return { fromMock, selectMock, eqMock, maybeSingleMock };
  }

  it("allows both whitelisted emails case-insensitively with whitespace trimming in sync check", () => {
    vi.stubEnv(
      "ALLOWED_SIGNUP_EMAILS",
      "  Maddie.Hanratty14@Gmail.com ,  rankinpoage@gmail.com  "
    );

    expect(isEnvWhitelistActive()).toBe(true);
    expect(isEmailWhitelistedSync("maddie.hanratty14@gmail.com")).toBe(true);
    expect(isEmailWhitelistedSync("rankinpoage@gmail.com")).toBe(true);
    expect(isEmailWhitelistedSync("  MADDIE.HANRATTY14@GMAIL.COM  ")).toBe(true);
    expect(isEmailWhitelistedSync("  RankinPoage@Gmail.COM\t")).toBe(true);

    // Rejects random/unlisted/empty emails
    expect(isEmailWhitelistedSync("random@example.com")).toBe(false);
    expect(isEmailWhitelistedSync("maddie.hanratty14@evil.com")).toBe(false);
    expect(isEmailWhitelistedSync("")).toBe(false);
    expect(isEmailWhitelistedSync("   ")).toBe(false);
    expect(isEmailWhitelistedSync(null)).toBe(false);
    expect(isEmailWhitelistedSync(undefined)).toBe(false);
  });

  it("reports inactive sync whitelist when ALLOWED_SIGNUP_EMAILS is unset", () => {
    vi.stubEnv("ALLOWED_SIGNUP_EMAILS", "");
    expect(isEnvWhitelistActive()).toBe(false);
    expect(isEmailWhitelistedSync("maddie.hanratty14@gmail.com")).toBe(false);
  });

  it("allows whitelisted emails and fails closed for unlisted emails when ALLOWED_SIGNUP_EMAILS is configured", async () => {
    vi.stubEnv(
      "ALLOWED_SIGNUP_EMAILS",
      "maddie.hanratty14@gmail.com,rankinpoage@gmail.com"
    );
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    await expect(isEmailWhitelisted("maddie.hanratty14@gmail.com")).resolves.toBe(true);
    await expect(isEmailWhitelisted("  RANKINPOAGE@GMAIL.COM ")).resolves.toBe(true);
    await expect(isEmailWhitelisted("uninvited@example.com")).resolves.toBe(false);
    await expect(isEmailWhitelisted("   ")).resolves.toBe(false);
    expect(mockTryCreateAdminSupabaseClient).not.toHaveBeenCalled();
  });

  it("checks Supabase allowed_emails table via service_role and fails closed when table has rows", async () => {
    vi.stubEnv("ALLOWED_SIGNUP_EMAILS", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test_key");

    // Matched in DB table -> allowed
    mockAdminAllowedEmails({
      matchRow: { email: "maddie.hanratty14@gmail.com" },
      tableCount: 2,
    });
    await expect(
      isEmailWhitelisted("  Maddie.Hanratty14@Gmail.com  ")
    ).resolves.toBe(true);

    // Not in DB table, but table has rows -> fail-closed (false)
    mockAdminAllowedEmails({
      matchRow: null,
      tableCount: 2,
    });
    await expect(isEmailWhitelisted("stranger@gmail.com")).resolves.toBe(false);

    // Neither env nor DB table has entries -> open signup (true)
    mockAdminAllowedEmails({
      matchRow: null,
      tableCount: 0,
    });
    await expect(isEmailWhitelisted("anyone@example.com")).resolves.toBe(true);
  });

  it("allows DB-whitelisted emails even when ALLOWED_SIGNUP_EMAILS is also set", async () => {
    vi.stubEnv("ALLOWED_SIGNUP_EMAILS", "maddie.hanratty14@gmail.com");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test_key");

    mockAdminAllowedEmails({
      matchRow: { email: "rankinpoage@gmail.com" },
    });
    await expect(isEmailWhitelisted("RankinPoage@gmail.com")).resolves.toBe(true);

    // Unlisted in both env and DB -> false
    mockAdminAllowedEmails({
      matchRow: null,
    });
    await expect(isEmailWhitelisted("nobody@example.com")).resolves.toBe(false);
  });
});
