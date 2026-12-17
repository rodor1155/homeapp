/*
 * Hearth — global major incidents: user-scoped browser storage.
 *
 * The only persistence for a household's personal view of the dashboard:
 * which incidents they follow / bookmark / mute / have read, any private notes,
 * and their keyword watchlist. It lives in window.localStorage, scoped by
 * household AND signed-in user, exactly like the emergency plan store, and it
 * never leaves the device. When storage is unavailable (private mode, a native
 * WebView that blocks it, a thrown SecurityError) the dashboard still works for
 * the session in memory and says so — nothing is lost except "not remembered".
 *
 * Notes are treated as private: they are excluded from exports unless the user
 * explicitly opts in (see lib/emergency-incidents/export.ts).
 */

import type { IncidentUserState } from "@/lib/emergency-incidents/types";

const MAX_NOTE_LENGTH = 2_000;
const MAX_WATCHLIST_WORDS = 12;
const MAX_WATCHLIST_WORD_LENGTH = 40;

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function cleanIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const id = cleanText(item, 120);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out.slice(0, 500);
}

function cleanWatchlist(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const word = cleanText(item, MAX_WATCHLIST_WORD_LENGTH).toLowerCase();
    if (word && !seen.has(word)) {
      seen.add(word);
      out.push(word);
    }
    if (out.length >= MAX_WATCHLIST_WORDS) break;
  }
  return out;
}

function cleanNotes(value: unknown): Record<string, string> {
  if (value == null || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, note] of Object.entries(value as Record<string, unknown>)) {
    const text = cleanText(note, MAX_NOTE_LENGTH);
    if (text) out[key] = text;
  }
  return out;
}

/** Turns anything (localStorage, a stale shape, a hand-edited value) into a
 *  valid IncidentUserState. Never throws. */
export function sanitiseState(raw: unknown): IncidentUserState {
  const base = emptyState();
  if (raw == null || typeof raw !== "object") return base;
  const record = raw as Record<string, unknown>;
  return {
    version: 1,
    bookmarked: cleanIdList(record.bookmarked),
    following: cleanIdList(record.following),
    muted: cleanIdList(record.muted),
    read: cleanIdList(record.read),
    notes: cleanNotes(record.notes),
    watchlist: cleanWatchlist(record.watchlist),
  };
}

export function emptyState(): IncidentUserState {
  return {
    version: 1,
    bookmarked: [],
    following: [],
    muted: [],
    read: [],
    notes: {},
    watchlist: [],
  };
}

export const STATE_VERSION = 1;

/** One store per household AND per signed-in user — never shared between either. */
export function storageKey(householdId: string, userId: string): string {
  return `hearth.emergency-incidents.v${STATE_VERSION}.${householdId}.${userId}`;
}

function storageUnavailable(): boolean {
  return typeof window === "undefined" || typeof window.localStorage === "undefined";
}

export type LoadStateResult = {
  state: IncidentUserState;
  storageOk: boolean;
};

/** True when localStorage can actually be written, not just present. */
export function canUseLocalStorage(): boolean {
  if (storageUnavailable()) return false;
  try {
    const probe = "hearth.emergency-incidents.probe";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function loadState(householdId: string, userId: string): LoadStateResult {
  if (storageUnavailable()) {
    return { state: emptyState(), storageOk: false };
  }
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(storageKey(householdId, userId));
  } catch {
    return { state: emptyState(), storageOk: false };
  }
  if (raw == null) return { state: emptyState(), storageOk: true };
  try {
    return { state: sanitiseState(JSON.parse(raw) as unknown), storageOk: true };
  } catch {
    return { state: emptyState(), storageOk: true };
  }
}

export function saveState(
  householdId: string,
  userId: string,
  state: IncidentUserState,
): boolean {
  if (storageUnavailable()) return false;
  try {
    const clean = sanitiseState(state);
    window.localStorage.setItem(
      storageKey(householdId, userId),
      JSON.stringify(clean),
    );
    return true;
  } catch {
    return false;
  }
}
