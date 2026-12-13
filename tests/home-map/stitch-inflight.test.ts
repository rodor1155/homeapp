import { afterEach, describe, expect, it } from "vitest";

import {
  clearHomeMapStitchCache,
  coalesceHomeMapStitch,
} from "@/lib/home-map-stitch-cache";

afterEach(() => {
  clearHomeMapStitchCache();
});

describe("coalesceHomeMapStitch", () => {
  it("runs one stitch for concurrent identical keys", async () => {
    const key = "home-map:png:v3:light:51.5007:-0.1246";
    let stitches = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stitch = () => {
      stitches += 1;
      return gate.then(() => Buffer.from("png"));
    };

    const p1 = coalesceHomeMapStitch(key, stitch);
    const p2 = coalesceHomeMapStitch(key, stitch);
    const p3 = coalesceHomeMapStitch(key, stitch);

    await Promise.resolve();
    expect(stitches).toBe(1);

    release();
    const [a, b, c] = await Promise.all([p1, p2, p3]);
    expect(stitches).toBe(1);
    expect(a.equals(b) && b.equals(c)).toBe(true);
  });

  it("does not coalesce different cache keys", async () => {
    let stitches = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stitch = (tag: string) => () => {
      stitches += 1;
      return gate.then(() => Buffer.from(tag));
    };

    const keyA = "home-map:png:v3:light:51.5007:-0.1246";
    const keyB = "home-map:png:v3:dark:51.5007:-0.1246";

    const pA = coalesceHomeMapStitch(keyA, stitch("a"));
    const pB = coalesceHomeMapStitch(keyB, stitch("b"));

    await Promise.resolve();
    expect(stitches).toBe(2);

    release();
    const [bufA, bufB] = await Promise.all([pA, pB]);
    expect(bufA.toString()).toBe("a");
    expect(bufB.toString()).toBe("b");
  });

  it("clears in-flight on failure so a retry can stitch again", async () => {
    const key = "home-map:png:v3:light:51.5007:-0.1246";
    let stitches = 0;

    const fail = () => {
      stitches += 1;
      return Promise.reject(new Error("tile down"));
    };

    await expect(coalesceHomeMapStitch(key, fail)).rejects.toThrow("tile down");
    expect(stitches).toBe(1);

    const ok = () => {
      stitches += 1;
      return Promise.resolve(Buffer.from("retry-ok"));
    };

    const png = await coalesceHomeMapStitch(key, ok);
    expect(stitches).toBe(2);
    expect(png.toString()).toBe("retry-ok");
  });
});