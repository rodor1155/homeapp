// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  canUseLocalStorage,
  clearHistory,
  emptyState,
  loadState,
  MAX_HISTORY_ENTRIES,
  mergeHistory,
  sanitiseIncident,
  sanitiseState,
  saveState,
  storageKey,
} from "@/lib/emergency-incidents/store";
import type { Incident } from "@/lib/emergency-incidents/types";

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

const incident = (id: string): Incident => ({
  id,
  category: "flood",
  title: `Flood ${id}`,
  place: "Somewhere",
  region: "europe",
  magnitude: null,
  magnitudeKind: null,
  occurredAt: "2026-12-17T12:00:00.000Z",
  updatedAt: "2026-12-17T12:00:00.000Z",
  summary: "A flood.",
  sources: [{ label: "GDACS", url: "https://www.gdacs.org" }],
  score: 0.5,
});

describe("history snapshots", () => {
  it("mergeHistory upserts live incidents and keeps dropped ones", () => {
    const seen = mergeHistory({}, [incident("a"), incident("b")], "2026-12-17T12:00:00.000Z");
    const later = mergeHistory(seen, [incident("a")], "2026-12-17T13:00:00.000Z");
    expect(Object.keys(later).sort()).toEqual(["a", "b"]);
    expect(later.a.lastSeenAt).toBe("2026-12-17T13:00:00.000Z");
    expect(later.b.lastSeenAt).toBe("2026-12-17T12:00:00.000Z");
  });

  it("bounds history to the most recently seen entries", () => {
    const many = Array.from({ length: MAX_HISTORY_ENTRIES + 50 }, (_, i) =>
      incident(`id-${String(i).padStart(3, "0")}`),
    );
    const seen = mergeHistory({}, many, "2026-12-17T12:00:00.000Z");
    expect(Object.keys(seen).length).toBeLessThanOrEqual(MAX_HISTORY_ENTRIES);
  });

  it("clearHistory empties history and leaves the rest intact", () => {
    const state = { ...emptyState(), following: ["a"], history: { a: { incident: incident("a"), lastSeenAt: "2026-12-17T12:00:00.000Z" } } };
    const cleared = clearHistory(state);
    expect(cleared.history).toEqual({});
    expect(cleared.following).toEqual(["a"]);
  });
});

describe("persisted history link validation", () => {
  it("drops persisted links that are no longer trusted", () => {
    const state = sanitiseState({
      history: {
        a: {
          incident: {
            ...incident("a"),
            sources: [
              { label: "ok", url: "https://www.gdacs.org" },
              { label: "bad", url: "https://evil.example.com/tracker" },
              { label: "bad", url: "javascript:alert(1)" },
            ],
          },
          lastSeenAt: "2026-12-17T12:00:00.000Z",
        },
      },
    });
    expect(state.history.a.incident.sources.map((s) => s.url)).toEqual([
      "https://www.gdacs.org/",
    ]);
  });

  it("rejects history entries whose id does not match their snapshot", () => {
    const state = sanitiseState({
      history: {
        wrong: {
          incident: incident("right"),
          lastSeenAt: "2026-12-17T12:00:00.000Z",
        },
      },
    });
    expect(state.history).toEqual({});
  });

  it("sanitiseIncident drops unusable shapes and unknown categories", () => {
    expect(sanitiseIncident(null)).toBeNull();
    expect(sanitiseIncident({ id: "x", category: "nonsense" })).toBeNull();
    expect(sanitiseIncident(incident("a"))?.id).toBe("a");
  });

  it("round-trips history through save/load", () => {
    const state = {
      ...emptyState(),
      history: {
        a: { incident: incident("a"), lastSeenAt: "2026-12-17T12:00:00.000Z" },
      },
    };
    expect(saveState("h1", "u1", state)).toBe(true);
    const loaded = loadState("h1", "u1");
    expect(loaded.state.history.a.incident.title).toBe("Flood a");
    expect(loaded.state.history.a.lastSeenAt).toBe("2026-12-17T12:00:00.000Z");
  });
});
