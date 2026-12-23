type Bucket = { hits: number[] };

const g = globalThis as typeof globalThis & { __coldErpRate?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = g.__coldErpRate ?? new Map();
g.__coldErpRate = buckets;

/** Sliding-window in-memory rate limiter. Returns true when the request is allowed. */
export function checkRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= limit) {
    buckets.set(key, bucket);
    return false;
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return true;
}

export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

export function clientKey(req: Request, scope: string): string {
  const fwd = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "local";
  return `${scope}:${fwd.split(",")[0].trim()}`;
}
