export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "169.254.169.254",
  "100.100.100.200",
]);

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

export function isIpv4Literal(host: string): boolean {
  return parseIpv4Octets(host) !== null;
}

export function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return true;

  const [a, b, c] = octets;

  // 0.0.0.0/8 (current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (Carrier-Grade NAT / Tailscale)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24, 192.0.2.0/24 (IETF / TEST-NET-1)
  if (a === 192 && b === 0) return true;
  // 192.88.99.0/24 (deprecated 6to4 relay)
  if (a === 192 && b === 88 && c === 99) return true;
  // 192.168.0.0/16 (RFC1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmark)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  if (a >= 224) return true;

  return false;
}

/**
 * Parses an IPv6 literal (with or without surrounding brackets or zone ID)
 * into eight 16-bit unsigned integer groups, or `null` if invalid.
 */
function parseIpv6Groups(rawIp: string): number[] | null {
  let ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  // Strip optional zone index (e.g. fe80::1%eth0)
  const zoneIdx = ip.indexOf("%");
  if (zoneIdx !== -1) {
    ip = ip.slice(0, zoneIdx);
  }
  if (!ip.includes(":")) return null;

  // Handle embedded dotted-quad IPv4 tail (e.g. ::ffff:127.0.0.1 or 64:ff9b::127.0.0.1)
  let ipv4Groups: [number, number] | null = null;
  if (ip.includes(".")) {
    const lastColon = ip.lastIndexOf(":");
    const v4Part = ip.slice(lastColon + 1);
    const octets = parseIpv4Octets(v4Part);
    if (!octets) return null;
    ipv4Groups = [
      (octets[0] << 8) | octets[1],
      (octets[2] << 8) | octets[3],
    ];
    ip = ip.slice(0, lastColon);
    if (ip.endsWith(":") && !ip.endsWith("::")) {
      return null;
    }
  }

  const targetGroupCount = ipv4Groups ? 6 : 8;
  const doubleColonParts = ip.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseChunk = (chunk: string): number[] | null => {
    if (!chunk) return [];
    const tokens = chunk.split(":");
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  let groups: number[];
  if (doubleColonParts.length === 2) {
    const left = parseChunk(doubleColonParts[0]);
    const right = parseChunk(doubleColonParts[1]);
    if (!left || !right) return null;
    const missing = targetGroupCount - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const parsed = parseChunk(ip);
    if (!parsed || parsed.length !== targetGroupCount) return null;
    groups = parsed;
  }

  if (ipv4Groups) {
    groups.push(ipv4Groups[0], ipv4Groups[1]);
  }

  return groups.length === 8 ? groups : null;
}

export function isIpv6Literal(host: string): boolean {
  return parseIpv6Groups(host) !== null;
}

export function isPrivateOrReservedIpv6(rawIp: string): boolean {
  const g = parseIpv6Groups(rawIp);
  if (!g) return true;

  // Unspecified (::/128), Loopback (::1/128), and deprecated IPv4-compatible (::/96)
  if (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0 &&
    g[5] === 0
  ) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:0:0/96)
  if (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0 &&
    g[5] === 0xffff
  ) {
    const v4 = `${(g[6] >> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >> 8) & 0xff}.${g[7] & 0xff}`;
    return isPrivateOrReservedIpv4(v4);
  }

  // IPv4-translated / SIIT (::ffff:0:0:0/96)
  if (
    g[0] === 0 &&
    g[1] === 0 &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0xffff &&
    g[5] === 0
  ) {
    return true;
  }

  // NAT64 well-known prefix (64:ff9b::/96)
  if (
    g[0] === 0x0064 &&
    g[1] === 0xff9b &&
    g[2] === 0 &&
    g[3] === 0 &&
    g[4] === 0 &&
    g[5] === 0
  ) {
    return true;
  }

  // NAT64 local-use prefix (64:ff9b:1::/48)
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0x0001) {
    return true;
  }

  // Discard-Only (100::/64)
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) {
    return true;
  }

  // Teredo (2001::/32)
  if (g[0] === 0x2001 && g[1] === 0x0000) {
    return true;
  }

  // Benchmarking (2001:2::/48)
  if (g[0] === 0x2001 && g[1] === 0x0002 && g[2] === 0x0000) {
    return true;
  }

  // Documentation (2001:db8::/32)
  if (g[0] === 0x2001 && g[1] === 0x0db8) {
    return true;
  }

  // 6to4 (2002::/16)
  if (g[0] === 0x2002) {
    return true;
  }

  // Unique local addresses (fc00::/7)
  if ((g[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local (fe80::/10)
  if ((g[0] & 0xffc0) === 0xfe80) {
    return true;
  }

  // Deprecated site-local (fec0::/10)
  if ((g[0] & 0xffc0) === 0xfec0) {
    return true;
  }

  // Multicast (ff00::/8)
  if ((g[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

/**
 * Validates that a user-supplied external URL is safe for server-side fetching
 * (blocks SSRF against localhost, private/RFC1918 networks, link-local,
 * cloud metadata endpoints, IPv6 internal/reserved ranges, and non-HTTP(S) schemes).
 */
export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UnsafeUrlError("Invalid URL syntax.");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new UnsafeUrlError(`Disallowed URL protocol: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError("URLs containing embedded credentials are not allowed.");
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) {
    throw new UnsafeUrlError("URL hostname is empty.");
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".arpa")
  ) {
    throw new UnsafeUrlError(`Blocked internal hostname: ${hostname}`);
  }

  // Block pure integer / hex / octal IP representations (e.g. http://2130706433)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    throw new UnsafeUrlError("Numeric IP hostnames are not allowed.");
  }

  const unbracketed = hostname.replace(/^\[|\]$/g, "");
  if (isIpv4Literal(unbracketed)) {
    if (isPrivateOrReservedIpv4(unbracketed)) {
      throw new UnsafeUrlError(
        `Blocked private/reserved IPv4 address: ${unbracketed}`
      );
    }
  } else if (hostname.startsWith("[") || unbracketed.includes(":")) {
    if (!isIpv6Literal(unbracketed) || isPrivateOrReservedIpv6(unbracketed)) {
      throw new UnsafeUrlError(
        `Blocked private/reserved IPv6 address: ${unbracketed}`
      );
    }
  }

  return parsed;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    assertSafeExternalUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks that a non-empty profile URL (e.g. LinkedIn or portfolio) uses strictly
 * `http:` or `https:` (rejects `javascript:`, `data:`, `file:`, etc.).
 */
export function isHttpOrHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}
