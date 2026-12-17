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

import type {
  Incident,
  IncidentCategoryId,
  IncidentHistoryEntry,
  IncidentSource,
  IncidentUserState,
  RegionId,
} from "@/lib/emergency-incidents/types";
import { CATEGORY_LABEL, REGION_LABEL } from "@/lib/emergency-incidents/types";
import { sanitiseLink } from "@/lib/emergency-incidents/normalise";

const MAX_NOTE_LENGTH = 2_000;
const MAX_WATCHLIST_WORDS = 12;
const MAX_WATCHLIST_WORD_LENGTH = 40;

/** Hard cap on retained history snapshots (most recent by last-seen first). */
export const MAX_HISTORY_ENTRIES = 200;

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

const CATEGORY_IDS = new Set<string>(Object.keys(CATEGORY_LABEL));
const REGION_IDS = new Set<string>(Object.keys(REGION_LABEL));

function cleanNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function cleanIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || Number.isNaN(Date.parse(text))) return null;
  return text.slice(0, 40);
}

function cleanSources(value: unknown): IncidentSource[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: IncidentSource[] = [];
  for (const item of value) {
    if (item == null || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const url = sanitiseLink(record.url);
    if (!url) continue; // drop any persisted link that is no longer trusted
    const label = cleanText(record.label, 60) || "Source";
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ label, url });
  }
  return out.slice(0, 12);
}

/** Turns anything into a safe Incident snapshot, or null if it is unusable.
 *  Every outbound link is re-validated against the trusted-host allowlist so a
 *  hand-edited or stale persisted value can never surface an unsafe URL. */
export function sanitiseIncident(raw: unknown): Incident | null {
  if (raw == null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id = cleanText(record.id, 120);
  if (!id) return null;
  const category = cleanText(record.category, 40);
  if (!CATEGORY_IDS.has(category)) return null;
  const region = cleanText(record.region, 40);
  const regionId: RegionId = REGION_IDS.has(region)
    ? (region as RegionId)
    : "unknown";
  const occurredAt = cleanIso(record.occurredAt) ?? new Date(0).toISOString();
  const updatedAt = cleanIso(record.updatedAt) ?? occurredAt;
  const magnitudeKind = cleanText(record.magnitudeKind, 20);
  const score = cleanNumber(record.score) ?? 0;
  return {
    id,
    category: category as IncidentCategoryId,
    title: cleanText(record.title, 160),
    place: cleanText(record.place, 160),
    region: regionId,
    magnitude: cleanNumber(record.magnitude),
    magnitudeKind:
      magnitudeKind === "magnitude" || magnitudeKind === "wind"
        ? magnitudeKind
        : null,
    affected: cleanNumber(record.affected),
    occurredAt,
    updatedAt,
    summary: cleanText(record.summary, 240),
    sources: cleanSources(record.sources),
    score: Math.max(0, Math.min(1, score)),
  };
}

/** Turns anything into a bounded, valid history map. Each entry's incident is
 *  sanitised (links re-validated) and its key is forced to match the snapshot
 *  id so persisted keys cannot drift from their content. */
function sanitiseHistory(value: unknown): Record<string, IncidentHistoryEntry> {
  if (value == null || typeof value !== "object") return {};
  const entries: Array<{ id: string; entry: IncidentHistoryEntry }> = [];
  for (const [rawId, entryRaw] of Object.entries(value as Record<string, unknown>)) {
    const id = cleanText(rawId, 120);
    if (!id) continue;
    if (entryRaw == null || typeof entryRaw !== "object") continue;
    const record = entryRaw as Record<string, unknown>;
    const incident = sanitiseIncident(record.incident);
    if (!incident || incident.id !== id) continue;
    const lastSeenAt = cleanIso(record.lastSeenAt);
    if (!lastSeenAt) continue;
    entries.push({ id, entry: { incident, lastSeenAt } });
  }
  entries.sort(
    (a, b) => Date.parse(b.entry.lastSeenAt) - Date.parse(a.entry.lastSeenAt),
  );
  const out: Record<string, IncidentHistoryEntry> = {};
  for (const { id, entry } of entries.slice(0, MAX_HISTORY_ENTRIES)) {
    out[id] = entry;
  }
  return out;
}

/** Adds live incidents to the local history, stamping each with `seenAt`, and
 *  keeps already-seen incidents that have since dropped off the feed. Returns
 *  a new map bounded to the most recently seen entries. */
export function mergeHistory(
  history: Record<string, IncidentHistoryEntry>,
  incidents: Incident[],
  seenAt: string,
): Record<string, IncidentHistoryEntry> {
  const next: Record<string, IncidentHistoryEntry> = { ...history };
  for (const incident of incidents) {
    next[incident.id] = { incident, lastSeenAt: seenAt };
  }
  const entries = Object.entries(next).sort(
    (a, b) => Date.parse(b[1].lastSeenAt) - Date.parse(a[1].lastSeenAt),
  );
  const out: Record<string, IncidentHistoryEntry> = {};
  for (const [id, entry] of entries.slice(0, MAX_HISTORY_ENTRIES)) {
    out[id] = entry;
  }
  return out;
}

/** Returns a copy of the state with its history wiped. */
export function clearHistory(state: IncidentUserState): IncidentUserState {
  return { ...state, history: {} };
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
    history: sanitiseHistory(record.history),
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
    history: {},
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
