import { NextResponse } from "next/server";

/**
 * Small shared guards for the API routes: per-IP rate limiting, client-IP
 * extraction, and production-safe error responses. Kept dependency-free and
 * in-memory on purpose.
 *
 * ponytail: in-memory per-process limiter. CTRLPaste runs a single Railway
 * replica, so this Map is authoritative. If we ever scale past one replica,
 * swap the Map for Redis — the call sites don't change.
 */

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

/** Fixed-window limiter. Returns true if the call is allowed, false if the
 * caller has exceeded `limit` requests within `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  // Bound memory: purge expired buckets only once the map grows large.
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/** Best-effort client IP. Behind Railway's proxy the real client is in
 * x-forwarded-for; the first entry is the originating address. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return "unknown";
}

/** Logs the real error server-side and returns a generic message in
 * production so SQL text, stack traces, or internal details never reach the
 * client. In dev the real message is surfaced to make debugging quick. */
export function fail(error: unknown, fallback = "Something went wrong. Please try again.", status = 500): NextResponse {
  console.error(error);
  const message = process.env.NODE_ENV === "production" ? fallback : error instanceof Error ? error.message : fallback;
  return NextResponse.json({ error: message }, { status });
}

/** Standard 429 response for a tripped rate limit. */
export function tooMany(): NextResponse {
  return NextResponse.json({ error: "Too many requests — please wait a moment and try again." }, { status: 429 });
}
