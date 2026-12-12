/**
 * In-process LRU cache for stitched Home hero PNGs (/api/home-map).
 *
 * Budget: 16 MiB of payload bytes (Buffer.byteLength only). At z15 the mosaic
 * is 1280×1024; compressed PNGs are typically ~250–700 KiB, so this holds on
 * the order of two dozen distinct lat/lng×style stitches per warm isolate —
 * enough for repeat Home loads without unbounded growth on long-lived instances.
 */
export const HOME_MAP_STITCH_CACHE_MAX_BYTES = 16 * 1024 * 1024;

const STITCH_CACHE_TTL_MS = 15 * 60 * 1000;

type StitchEntry = {
  png: Buffer;
  expiresAt: number;
  bytes: number;
};

const stitchCache = new Map<string, StitchEntry>();
let stitchCacheBytes = 0;

/** One in-flight stitch per cache key so concurrent misses share tile fetches. */
const inflightStitches = new Map<string, Promise<Buffer>>();

/**
 * Runs `stitch` once per key while a stitch is pending; concurrent callers await
 * the same promise. Cleared on success or failure so a later request can retry.
 */
export function coalesceHomeMapStitch(
  key: string,
  stitch: () => Promise<Buffer>
): Promise<Buffer> {
  const existing = inflightStitches.get(key);
  if (existing) return existing;

  const run = stitch().finally(() => {
    if (inflightStitches.get(key) === run) inflightStitches.delete(key);
  });
  inflightStitches.set(key, run);
  return run;
}

/** @internal Vitest only — production code never calls this. */
let byteBudgetOverride: number | null = null;

function maxByteBudget(): number {
  return byteBudgetOverride ?? HOME_MAP_STITCH_CACHE_MAX_BYTES;
}

function entryBytes(png: Buffer): number {
  return png.byteLength;
}

function removeEntry(key: string, entry: StitchEntry): void {
  stitchCache.delete(key);
  stitchCacheBytes -= entry.bytes;
}

function pruneExpired(now: number): void {
  for (const [key, entry] of stitchCache) {
    if (entry.expiresAt <= now) {
      removeEntry(key, entry);
    }
  }
}

function evictOldestWhileOverBudget(): void {
  while (stitchCacheBytes > maxByteBudget() && stitchCache.size > 0) {
    const oldestKey = stitchCache.keys().next().value as string;
    const oldest = stitchCache.get(oldestKey);
    if (!oldest) break;
    removeEntry(oldestKey, oldest);
  }
}

/** @param ttlMs Defaults to the route stitch TTL (15 min). */
export function homeMapStitchCacheGet(key: string, now = Date.now()): Buffer | undefined {
  pruneExpired(now);
  const hit = stitchCache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= now) {
    removeEntry(key, hit);
    return undefined;
  }
  // LRU: refresh insertion order on hit.
  stitchCache.delete(key);
  stitchCache.set(key, hit);
  return hit.png;
}

export function homeMapStitchCacheSet(
  key: string,
  png: Buffer,
  ttlMs = STITCH_CACHE_TTL_MS,
  now = Date.now()
): void {
  const bytes = entryBytes(png);
  const existing = stitchCache.get(key);
  if (existing) {
    removeEntry(key, existing);
  }

  stitchCache.set(key, { png, expiresAt: now + ttlMs, bytes });
  stitchCacheBytes += bytes;

  pruneExpired(now);
  evictOldestWhileOverBudget();
}

/** Test hook — clears the stitch cache between cases. */
export function clearHomeMapStitchCache(): void {
  stitchCache.clear();
  stitchCacheBytes = 0;
  byteBudgetOverride = null;
  inflightStitches.clear();
}

/** @internal Lower the byte cap in unit tests; pass null to restore production budget. */
export function setHomeMapStitchCacheByteBudgetForTests(bytes: number | null): void {
  byteBudgetOverride = bytes;
  evictOldestWhileOverBudget();
}

/** @internal Exposed for assertions in unit tests. */
export function homeMapStitchCacheStats(): { entries: number; bytes: number } {
  return { entries: stitchCache.size, bytes: stitchCacheBytes };
}