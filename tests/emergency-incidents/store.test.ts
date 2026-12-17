// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canUseLocalStorage,
  emptyState,
  loadState,
  sanitiseState,
  saveState,
  storageKey,
} from "@/lib/emergency-incidents/store";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("incident view storage (state isolation)", () => {
  it("round-trips the view for the same household and user", () => {
    const state = {
      ...emptyState(),
      bookmarked: ["usgs:x"],
      following: ["eonet:y"],
      notes: { "usgs:x": "check the aftershock" },
      watchlist: ["floods"],
    };
    expect(saveState("h1", "u1", state)).toBe(true);

    const loaded = loadState("h1", "u1");
    expect(loaded.storageOk).toBe(true);
    expect(loaded.state.bookmarked).toEqual(["usgs:x"]);
    expect(loaded.state.notes["usgs:x"]).toBe("check the aftershock");
    expect(loaded.state.watchlist).toEqual(["floods"]);
  });

  it("keeps households and users isolated", () => {
    saveState("h1", "u1", { ...emptyState(), following: ["a"] });
    expect(loadState("h2", "u1").state.following).toEqual([]);
    expect(loadState("h1", "u2").state.following).toEqual([]);
    expect(loadState("h1", "u1").state.following).toEqual(["a"]);
  });

  it("namespaces the storage key by household AND user", () => {
    expect(storageKey("h1", "u1")).not.toBe(storageKey("h2", "u1"));
    expect(storageKey("h1", "u1")).not.toBe(storageKey("h1", "u2"));
    expect(storageKey("h1", "u1")).toBe(storageKey("h1", "u1"));
  });
});

describe("sanitiseState", () => {
  it("returns a fresh state for non-objects and junk", () => {
    expect(sanitiseState(null).watchlist).toEqual([]);
    expect(sanitiseState("nope").notes).toEqual({});
  });

  it("cleans ids, deduplicates, trims and caps notes", () => {
    const state = sanitiseState({
      bookmarked: [" a ", "a", "", 42],
      notes: { id: "  tidy  ", empty: "   " },
      watchlist: ["FLOODS", "floods", "x".repeat(100)],
    });
    expect(state.bookmarked).toEqual(["a"]);
    expect(state.notes).toEqual({ id: "tidy" });
    expect(state.watchlist).toEqual(["floods", "x".repeat(40)]);
  });

  it("caps the watchlist length", () => {
    const words = Array.from({ length: 30 }, (_, i) => `word${i}`);
    const state = sanitiseState({ watchlist: words });
    expect(state.watchlist.length).toBeLessThanOrEqual(12);
  });
});

describe("storage failure handling", () => {
  it("falls back gracefully when writes throw", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    expect(canUseLocalStorage()).toBe(false);
    expect(saveState("h1", "u1", emptyState())).toBe(false);
  });

  it("falls back when reads throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    expect(loadState("h1", "u1").storageOk).toBe(false);
  });

  it("treats a corrupt value as an empty state, not an error", () => {
    window.localStorage.setItem(
      "hearth.emergency-incidents.v1.h1.u1",
      "{not-json",
    );
    const loaded = loadState("h1", "u1");
    expect(loaded.storageOk).toBe(true);
    expect(loaded.state.following).toEqual([]);
  });
});
