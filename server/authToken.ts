/**
 * Derive a bounded cache expiry from the exp claim of a Firebase ID token.
 * The token signature is validated separately by Firebase Identity Toolkit.
 * This helper can only shorten the local cache lifetime; it never extends it
 * beyond the fixed maximum TTL.
 */
export function firebaseTokenCacheExpiry(
  token: string,
  nowMs = Date.now(),
  maxTtlMs = 5 * 60_000,
): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    const expiresAt = payload.exp * 1000;
    if (expiresAt <= nowMs) return null;
    return Math.min(nowMs + maxTtlMs, expiresAt);
  } catch {
    return null;
  }
}
