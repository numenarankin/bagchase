import "server-only";

import crypto from "node:crypto";
import dns from "node:dns";
import net from "node:net";
import { EnvNotConfiguredError, getEnv } from "@/lib/env";
import {
  assertSafeExternalUrl,
  isPrivateOrReservedIpv4,
  isPrivateOrReservedIpv6,
  isSafeExternalUrl,
  UnsafeUrlError,
} from "@/lib/security/url";

export { assertSafeExternalUrl, isSafeExternalUrl, UnsafeUrlError };

const AES_ALGORITHM = "aes-256-gcm";
const CURRENT_KEY_VERSION = "v1";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;

export class EncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EncryptionError";
  }
}

/**
 * Decodes `TOKEN_ENCRYPTION_KEY` into a strict 32-byte (256-bit) Buffer.
 * Accepts either 64-character hex or standard/URL-safe base64 encoding 32 bytes.
 */
export function resolveEncryptionKey(explicitKey?: string): Buffer {
  const raw = (explicitKey ?? getEnv().tokenEncryptionKey)?.trim();
  if (!raw) {
    throw new EnvNotConfiguredError(["TOKEN_ENCRYPTION_KEY"], "Token encryption");
  }

  // 64 hex chars => 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }

  // Try base64 / base64url decoding to 32 bytes
  const normalizedB64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = Buffer.from(normalizedB64, "base64");
  if (decoded.length === 32) {
    return decoded;
  }

  throw new EncryptionError(
    "TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64."
  );
}

/**
 * Encrypts a secret string with AES-256-GCM.
 * Output format: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`
 */
export function encryptSecret(plaintext: string, explicitKey?: string): string {
  const key = resolveEncryptionKey(explicitKey);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    CURRENT_KEY_VERSION,
    iv.toString("base64"),
    authTag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

/**
 * Decrypts a payload produced by `encryptSecret`.
 */
export function decryptSecret(payload: string, explicitKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new EncryptionError("Invalid encrypted payload format.");
  }

  const [version, ivB64, tagB64, ctB64] = parts;
  if (version !== CURRENT_KEY_VERSION) {
    throw new EncryptionError(`Unsupported encryption key version: ${version}`);
  }

  const key = resolveEncryptionKey(explicitKey);
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(ctB64, "base64");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new EncryptionError("Invalid AES-GCM IV length.");
  }
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new EncryptionError("Invalid AES-GCM auth tag length.");
  }

  const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new EncryptionError("Failed to authenticate or decrypt secret payload.");
  }
}

interface SignedEnvelope<T> {
  p: T;
  exp: number;
}

/**
 * Signs an arbitrary JSON-serializable state payload with HMAC-SHA256 + TTL
 * for CSRF-safe OAuth state cookies/parameters.
 */
export function signStateToken<T>(
  payload: T,
  ttlSeconds = 600,
  explicitKey?: string
): string {
  const key = resolveEncryptionKey(explicitKey);
  const envelope: SignedEnvelope<T> = {
    p: payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const bodyB64 = Buffer.from(JSON.stringify(envelope), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", key)
    .update(bodyB64)
    .digest("base64url");

  return `${bodyB64}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed state token and checks expiration.
 * Returns `null` on tampered, malformed, or expired tokens.
 */
export function verifyStateToken<T>(
  token: string,
  explicitKey?: string
): T | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [bodyB64, providedSig] = parts;
  if (!bodyB64 || !providedSig) return null;

  const key = resolveEncryptionKey(explicitKey);
  const expectedSig = crypto
    .createHmac("sha256", key)
    .update(bodyB64)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(bodyB64, "base64url").toString("utf8")
    ) as SignedEnvelope<T>;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (Math.floor(Date.now() / 1000) > parsed.exp) {
      return null;
    }
    return parsed.p;
  } catch {
    return null;
  }
}

/**
 * Performs full SSRF validation including DNS resolution (`dns.promises.lookup(..., { all: true })`)
 * and verifies EVERY resolved IPv4/IPv6 address against private/reserved CIDR ranges
 * to prevent DNS rebinding and internal IP resolution bypasses.
 */
export async function assertSafeExternalUrlResolved(rawUrl: string): Promise<URL> {
  const parsed = assertSafeExternalUrl(rawUrl);
  const unbracketed = parsed.hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^\[|\]$/g, "");

  // Direct IP literals were already validated by `assertSafeExternalUrl`
  if (net.isIP(unbracketed) !== 0) {
    return parsed;
  }

  let records: dns.LookupAddress[];
  try {
    records = await dns.promises.lookup(unbracketed, {
      all: true,
      verbatim: true,
    });
  } catch {
    throw new UnsafeUrlError(
      `Failed to resolve external hostname: ${unbracketed}`
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new UnsafeUrlError(
      `Hostname resolved to no IP addresses: ${unbracketed}`
    );
  }

  for (const record of records) {
    const addr = record.address;
    if (net.isIPv4(addr)) {
      if (isPrivateOrReservedIpv4(addr)) {
        throw new UnsafeUrlError(
          `Hostname ${unbracketed} resolved to blocked IPv4 address: ${addr}`
        );
      }
    } else if (net.isIPv6(addr)) {
      if (isPrivateOrReservedIpv6(addr)) {
        throw new UnsafeUrlError(
          `Hostname ${unbracketed} resolved to blocked IPv6 address: ${addr}`
        );
      }
    } else {
      throw new UnsafeUrlError(
        `Hostname ${unbracketed} resolved to unrecognized IP address: ${addr}`
      );
    }
  }

  return parsed;
}
