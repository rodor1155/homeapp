import { afterEach, describe, expect, it } from "vitest";

import {
  clearHomeMapStitchCache,
  homeMapStitchCacheGet,
  homeMapStitchCacheSet,
  homeMapStitchCacheStats,
  setHomeMapStitchCacheByteBudgetForTests,
} from "@/lib/home-map-stitch-cache";

function buf(size: number, fill = 0x61): Buffer {
  return Buffer.alloc(size, fill);
}

afterEach(() => {
  clearHomeMapStitchCache();
});

describe("homeMapStitchCache", () => {
  it("returns a cache hit before the byte budget forces eviction", () => {
    setHomeMapStitchCacheByteBudgetForTests(10_000);
    const now = 1_000_000;

    homeMapStitchCacheSet("a", buf(100), 60_000, now);
    homeMapStitchCacheSet("b", buf(100), 60_000, now);

    expect(homeMapStitchCacheGet("a", now)?.byteLength).toBe(100);
    expect(homeMapStitchCacheGet("b", now)?.byteLength).toBe(100);
    expect(homeMapStitchCacheStats()).toEqual({ entries: 2, bytes: 200 });
  });

  it("evicts least-recently-used entries when payload bytes exceed the budget", () => {
    setHomeMapStitchCacheByteBudgetForTests(250);
    const now = 2_000_000;

    homeMapStitchCacheSet("first", buf(100), 60_000, now);
    homeMapStitchCacheSet("second", buf(100), 60_000, now);
    // Touch first so second is LRU among the pair.
    expect(homeMapStitchCacheGet("first", now)?.byteLength).toBe(100);

    homeMapStitchCacheSet("third", buf(100), 60_000, now);

    expect(homeMapStitchCacheGet("second", now)).toBeUndefined();
    expect(homeMapStitchCacheGet("first", now)?.byteLength).toBe(100);
    expect(homeMapStitchCacheGet("third", now)?.byteLength).toBe(100);
    expect(homeMapStitchCacheStats()).toEqual({ entries: 2, bytes: 200 });
  });

  it("drops expired entries on get", () => {
    const now = 3_000_000;
    homeMapStitchCacheSet("old", buf(50), 1_000, now);
    expect(homeMapStitchCacheGet("old", now + 1_001)).toBeUndefined();
    expect(homeMapStitchCacheStats()).toEqual({ entries: 0, bytes: 0 });
  });
});