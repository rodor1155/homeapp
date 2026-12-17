"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BellOff,
  Bookmark,
  Download,
  ExternalLink,
  History,
  Info,
  NotebookPen,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Card, Field } from "@/components/ui";
import {
  buildIncidentsHtml,
  buildIncidentsExportJson,
} from "@/lib/emergency-incidents/export";
import {
  clearHistory,
  emptyState,
  loadState,
  MAX_HISTORY_ENTRIES,
  mergeHistory,
  sanitiseState,
  saveState,
} from "@/lib/emergency-incidents/store";
import {
  CATEGORY_LABEL,
  REGION_LABEL,
  type Incident,
  type IncidentCategoryId,
  type IncidentUserState,
  type IncidentsFeed,
  type RegionId,
  type SourceHealth,
} from "@/lib/emergency-incidents/types";

type Props = {
  householdId: string;
  userId: string;
  householdName: string;
};

/* Category → colour, kept in this component so Tailwind sees the classes. */
const CATEGORY_BADGE: Record<IncidentCategoryId, string> = {
  earthquake: "bg-ochre-tint text-ochre",
  volcano: "bg-oxblood-tint text-oxblood",
  wildfire: "bg-peach-tint text-peach",
  "severe-storm": "bg-lilac-tint text-lilac",
  flood: "bg-sky-tint text-sky",
  "power-outage": "bg-navy-tint text-ink",
  "other-hazard": "bg-navy-tint text-ink",
};

const SOURCE_STATUS_META: Record<
  SourceHealth["status"],
  { label: string; dot: string }
> = {
  ok: { label: "Up to date", dot: "bg-sage" },
  stale: { label: "May be out of date", dot: "bg-ochre" },
  empty: { label: "Nothing reported", dot: "bg-ochre" },
  error: { label: "Unavailable", dot: "bg-oxblood" },
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function relativeLabel(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Date.now() - then;
  if (diff < 0) return "just now";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/** True when the feed has not been refreshed in over half an hour. */
function isFeedStale(feed: IncidentsFeed | null): boolean {
  if (!feed) return false;
  return Date.now() - new Date(feed.generatedAt).getTime() > 30 * 60_000;
}

function matchesWatchlist(
  incident: Incident,
  watchlist: string[],
): boolean {
  if (watchlist.length === 0) return false;
  const haystack = `${incident.title} ${incident.place} ${incident.summary}`.toLowerCase();
  return watchlist.some((word) => haystack.includes(word));
}

function downloadText(filename: string, content: string, mime: string): boolean {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export default function EmergencyIncidentsClient({
  householdId,
  userId,
  householdName,
}: Props) {
  const [feed, setFeed] = useState<IncidentsFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [userState, setUserState] = useState<IncidentUserState>(() => emptyState());
  const [storageOk, setStorageOk] = useState(true);
  const [stateReady, setStateReady] = useState(false);
  const userStateRef = useRef<IncidentUserState>(emptyState());

  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<RegionId | "all">("all");
  const [showFollowingOnly, setShowFollowingOnly] = useState(false);
  const [showWatchlistOnly, setShowWatchlistOnly] = useState(false);
  const [showHistoryOnly, setShowHistoryOnly] = useState(false);
  const [showMuted, setShowMuted] = useState(false);
  const [watchlistInput, setWatchlistInput] = useState("");
  const [noteOpenId, setNoteOpenId] = useState<string | null>(null);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const noticeTimer = useRef<number | null>(null);

  // Keep a ref in sync so the feed-merge effect below always sees the latest
  // user state, even when it runs in the same commit as a state change.
  useEffect(() => {
    userStateRef.current = userState;
  }, [userState]);

  // Load the device-local view once, after hydration, to avoid an SSR mismatch.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const { state, storageOk: ok } = loadState(householdId, userId);
      setUserState(state);
      setStorageOk(ok);
      setStateReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [householdId, userId]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await fetch("/api/emergency/incidents", {
          cache: "no-store",
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as
            | { error?: string }
            | null;
          if (!cancelled) {
            setLoadError(body?.error ?? "Something went wrong. Please try again.");
          }
          return;
        }
        const data = (await response.json()) as IncidentsFeed;
        if (cancelled) return;
        setFeed(data);
      } catch {
        if (!cancelled) {
          setLoadError(
            "Could not reach Hearth. Check your connection and try again.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Snapshot what we've seen into device-local history once the feed arrives,
  // so follows, bookmarks and notes keep their context after an incident drops
  // off the live feed. Runs only after the saved view has loaded (stateReady).
  useEffect(() => {
    if (!stateReady || !feed || !feed.ok) return;
    const next = {
      ...userStateRef.current,
      history: mergeHistory(
        userStateRef.current.history,
        feed.incidents,
        feed.generatedAt,
      ),
    };
    userStateRef.current = next;
    setUserState(next);
    setStorageOk(saveState(householdId, userId, next));
  }, [stateReady, feed, householdId, userId]);

  function flash(message: string) {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 6000);
  }

  function commit(next: IncidentUserState) {
    const clean = sanitiseState(next);
    setUserState(clean);
    setStorageOk(saveState(householdId, userId, clean));
  }

  function toggleIn(
    key: "bookmarked" | "following" | "muted" | "read",
    id: string,
  ) {
    const list = userState[key];
    const next = list.includes(id)
      ? list.filter((item) => item !== id)
      : [...list, id];
    commit({ ...userState, [key]: next });
  }

  function setNote(id: string, text: string) {
    const notes = { ...userState.notes };
    const clean = text.trim().slice(0, 2_000);
    if (clean) notes[id] = clean;
    else delete notes[id];
    commit({ ...userState, notes });
  }

  function addWatchlistWord() {
    const word = watchlistInput.trim().toLowerCase();
    if (!word) return;
    if (userState.watchlist.includes(word)) {
      setWatchlistInput("");
      return;
    }
    commit({
      ...userState,
      watchlist: [...userState.watchlist, word].slice(0, 12),
    });
    setWatchlistInput("");
  }

  function removeWatchlistWord(word: string) {
    commit({
      ...userState,
      watchlist: userState.watchlist.filter((item) => item !== word),
    });
  }

  function markAllRead() {
    const ids = (feed?.incidents ?? []).map((incident) => incident.id);
    const next = Array.from(new Set([...userState.read, ...ids]));
    commit({ ...userState, read: next });
  }

  function handleClearHistory() {
    if (!confirmClearHistory) {
      setConfirmClearHistory(true);
      return;
    }
    setConfirmClearHistory(false);
    commit(clearHistory(userState));
    flash("History cleared on this device.");
  }

  const liveIds = useMemo(
    () => new Set((feed?.incidents ?? []).map((incident) => incident.id)),
    [feed],
  );

  const historyOnly = useMemo(() => {
    const out: Array<{ incident: Incident; lastSeenAt: string }> = [];
    for (const [id, entry] of Object.entries(userState.history)) {
      if (!liveIds.has(id)) {
        out.push({ incident: entry.incident, lastSeenAt: entry.lastSeenAt });
      }
    }
    return out.sort(
      (a, b) =>
        Date.parse(b.incident.occurredAt) - Date.parse(a.incident.occurredAt),
    );
  }, [userState.history, liveIds]);

  const filtered = useMemo(() => {
    type Row = {
      incident: Incident;
      fromHistory: boolean;
      lastSeenAt: string | null;
    };
    const live: Row[] = (feed?.incidents ?? []).map((incident) => ({
      incident,
      fromHistory: false,
      lastSeenAt: null,
    }));
    const history: Row[] = historyOnly.map(({ incident, lastSeenAt }) => ({
      incident,
      fromHistory: true,
      lastSeenAt,
    }));
    let list: Row[] = [...live, ...history];
    if (region !== "all") {
      list = list.filter((row) => row.incident.region === region);
    }
    if (showFollowingOnly) {
      list = list.filter((row) => userState.following.includes(row.incident.id));
    }
    if (showWatchlistOnly) {
      list = list.filter((row) =>
        matchesWatchlist(row.incident, userState.watchlist),
      );
    }
    if (showHistoryOnly) {
      list = list.filter((row) => row.fromHistory);
    }
    if (!showMuted) {
      list = list.filter((row) => !userState.muted.includes(row.incident.id));
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((row) =>
        `${row.incident.title} ${row.incident.place} ${row.incident.summary}`
          .toLowerCase()
          .includes(q),
      );
    }
    return [...list].sort(
      (a, b) =>
        Date.parse(b.incident.occurredAt) - Date.parse(a.incident.occurredAt),
    );
  }, [
    feed,
    historyOnly,
    region,
    showFollowingOnly,
    showWatchlistOnly,
    showHistoryOnly,
    showMuted,
    query,
    userState,
  ]);

  const stale = isFeedStale(feed);

  function handleExportJson() {
    if (!feed) return;
    const data = buildIncidentsExportJson(feed, userState, { includeNotes });
    const ok = downloadText(
      `hearth-incidents-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(data, null, 2),
      "application/json",
    );
    flash(
      ok
        ? "Saved the data to this device."
        : "Sorry — this device would not let us save the file.",
    );
  }

  function handleExportHtml() {
    if (!feed) return;
    const html = buildIncidentsHtml(feed, userState, { includeNotes });
    const ok = downloadText(
      `hearth-incidents-${new Date().toISOString().slice(0, 10)}.html`,
      html,
      "text/html;charset=utf-8",
    );
    flash(
      ok
        ? "Saved a readable page to this device."
        : "Sorry — this device would not let us save the file.",
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <div className="flex items-center gap-2 text-sm text-ink-soft">
          <Link href="/emergency" className="btn-ghost -ml-2 inline-flex items-center gap-1">
            <ArrowLeft size={16} strokeWidth={2} aria-hidden />
            Emergency
          </Link>
        </div>
        <h1 className="mt-2 text-2xl">Major incidents</h1>
        <p className="mt-0.5 text-sm text-ink-soft">
          A calm look at significant worldwide hazards and disruptions, near{" "}
          {householdName} and beyond.
        </p>
      </div>

      <section className="card card-accent overflow-hidden p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-navy text-paper-raised"
          >
            <Info size={20} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-ink">For awareness, not alarms</p>
            <p className="mt-0.5 text-ink-soft">
              This is a summary of public agency data (USGS, NASA EONET and UK
              Power Networks). It is not a warning and never tells you to act.
              For real-time local warnings, see{" "}
              <Link href="/emergency/alerts" className="text-action">
                live alerts
              </Link>
              , and always follow official local guidance.
            </p>
          </div>
        </div>
      </section>

      {/* Power outages — UK Power Networks (regional coverage only) */}
      <section className="card overflow-hidden p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-navy text-paper-raised"
          >
            <Info size={20} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-ink">
              Power outages — UK Power Networks
            </p>
            <p className="mt-0.5 text-ink-soft">
              Live unplanned outages currently being worked on, across
              UKPN&rsquo;s licence areas (London, the East of England and the
              South East of England). This is regional data, not a statement
              about your home.
            </p>
            <p className="mt-1.5 text-xs text-ink-faint">
              Filtered to unplanned faults in progress with customers off
              supply. Data: UK Power Networks, under{" "}
              <a
                href={UKPN_LICENCE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-action"
              >
                CC&nbsp;BY&nbsp;4.0
              </a>
              .{" "}
              <a
                href={UKPN_SOURCE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-action"
              >
                <ExternalLink size={12} strokeWidth={2} aria-hidden />
                Source
              </a>
            </p>
          </div>
        </div>
      </section>

      {/* Source health + freshness */}
      <section className="flex flex-col gap-2 px-1">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-ink-faint" role="status">
            {loading && !feed
              ? "Checking sources…"
              : feed
                ? `Updated ${relativeLabel(feed.generatedAt)}.`
                : ""}
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="btn-quiet inline-flex items-center gap-1 text-sm"
            disabled={loading && !feed}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden />
            Refresh
          </button>
        </div>
        {feed ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Source status">
            {feed.sources.map((source) => (
              <li
                key={source.id}
                className="inline-flex items-center gap-1.5 rounded-pill border border-rule bg-paper-raised px-2.5 py-1 text-xs text-ink-soft"
              >
                <span
                  aria-hidden
                  className={`h-1.5 w-1.5 rounded-full ${SOURCE_STATUS_META[source.status].dot}`}
                />
                {source.label}: {SOURCE_STATUS_META[source.status].label}
              </li>
            ))}
          </ul>
        ) : null}
        {stale ? (
          <p className="text-xs text-ochre" role="status">
            This data is more than half an hour old — tap refresh to update it.
          </p>
        ) : null}
      </section>

      {loadError ? (
        <Card tone="accent">
          <p className="text-sm text-ink-soft">{loadError}</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="btn mt-3 w-full"
          >
            Try again
          </button>
        </Card>
      ) : feed && !feed.ok ? (
        <Card tone="accent">
          <p className="text-sm text-ink-soft">{feed.error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((key) => key + 1)}
            className="btn mt-3 w-full"
          >
            Try again
          </button>
        </Card>
      ) : feed && feed.incidents.length === 0 ? (
        <Card tone="accent">
          <p className="text-sm text-ink-soft">
            Nothing significant is being reported by our sources right now.
            Check back later, or see{" "}
            <Link href="/emergency/alerts" className="text-action">
              live alerts
            </Link>{" "}
            for anything closer to home.
          </p>
        </Card>
      ) : feed ? (
        <>
          {/* Top issues */}
          <section>
            <div className="ruled-row">
              <h2>Top issues</h2>
            </div>
            <div className="flex flex-col gap-3">
              {feed.topIssues.map((issue) => (
                <div key={issue.id} className="card overflow-hidden p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-pill px-2 py-0.5 text-xs font-medium ${CATEGORY_BADGE[issue.category]}`}
                        >
                          {CATEGORY_LABEL[issue.category]}
                        </span>
                        <span className="rounded-pill border border-rule px-2 py-0.5 text-xs text-ink-faint">
                          {REGION_LABEL[issue.region]}
                        </span>
                      </div>
                      <h3 className="mt-2 text-base font-semibold text-ink">
                        {issue.title}
                      </h3>
                    </div>
                    <span className="tnum shrink-0 text-xs text-ink-faint">
                      {relativeLabel(issue.latestAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-ink">
                    {issue.reason}
                  </p>
                  <p className="mt-1 text-sm text-ink-soft">{issue.summary}</p>
                  {issue.sources.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-rule pt-3">
                      {issue.sources.map((source) => (
                        <a
                          key={source.url}
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-action"
                        >
                          <ExternalLink size={13} strokeWidth={2} aria-hidden />
                          {source.label}
                        </a>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          {/* Controls */}
          <Card title="Find and filter">
            <div className="flex flex-col gap-3">
              <Field label="Search" hint="title, place or summary">
                <div className="relative">
                  <Search
                    size={16}
                    strokeWidth={2}
                    aria-hidden
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                  />
                  <input
                    className="field-input pl-9"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="e.g. earthquake, wildfire, Tokyo"
                    aria-label="Search incidents"
                  />
                </div>
              </Field>

              <Field label="Region">
                <select
                  className="field-input"
                  value={region}
                  onChange={(event) =>
                    setRegion(event.target.value as RegionId | "all")
                  }
                >
                  <option value="all">All regions</option>
                  {(Object.keys(REGION_LABEL) as RegionId[]).map((id) => (
                    <option key={id} value={id}>
                      {REGION_LABEL[id]}
                    </option>
                  ))}
                </select>
              </Field>

              <div className="flex flex-wrap gap-2" role="group" aria-label="Filters">
                <button
                  type="button"
                  aria-pressed={showFollowingOnly}
                  onClick={() => setShowFollowingOnly((value) => !value)}
                  className={showFollowingOnly ? "btn" : "btn-quiet"}
                >
                  <Star size={15} strokeWidth={2} aria-hidden />
                  Following
                </button>
                <button
                  type="button"
                  aria-pressed={showWatchlistOnly}
                  onClick={() => setShowWatchlistOnly((value) => !value)}
                  className={showWatchlistOnly ? "btn" : "btn-quiet"}
                >
                  Watchlist
                </button>
                <button
                  type="button"
                  aria-pressed={showHistoryOnly}
                  onClick={() => setShowHistoryOnly((value) => !value)}
                  className={showHistoryOnly ? "btn" : "btn-quiet"}
                >
                  <History size={15} strokeWidth={2} aria-hidden />
                  History
                </button>
                <button
                  type="button"
                  aria-pressed={showMuted}
                  onClick={() => setShowMuted((value) => !value)}
                  className={showMuted ? "btn" : "btn-quiet"}
                >
                  <BellOff size={15} strokeWidth={2} aria-hidden />
                  Muted
                </button>
              </div>

              <Field
                label="Your watchlist"
                hint="words you want surfaced"
                note="Personal keywords, kept on this device. Matching incidents are highlighted."
              >
                <div className="flex gap-2">
                  <input
                    className="field-input"
                    value={watchlistInput}
                    onChange={(event) => setWatchlistInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") addWatchlistWord();
                    }}
                    placeholder="e.g. power, floods, Manchester"
                    aria-label="Add a watchlist word"
                  />
                  <button
                    type="button"
                    onClick={addWatchlistWord}
                    className="btn-quiet shrink-0 px-3"
                    aria-label="Add watchlist word"
                  >
                    <Plus size={17} strokeWidth={2} aria-hidden />
                  </button>
                </div>
              </Field>
              {userState.watchlist.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5" aria-label="Watchlist words">
                  {userState.watchlist.map((word) => (
                    <li
                      key={word}
                      className="inline-flex items-center gap-1.5 rounded-pill bg-sage-tint px-2.5 py-1 text-xs text-sage"
                    >
                      {word}
                      <button
                        type="button"
                        onClick={() => removeWatchlistWord(word)}
                        aria-label={`Remove ${word} from watchlist`}
                        className="text-sage"
                      >
                        <X size={13} strokeWidth={2.5} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex items-center justify-between border-t border-rule pt-3">
                <p className="text-xs text-ink-faint">
                  {filtered.length} of {feed.incidents.length + historyOnly.length} shown
                </p>
                <button
                  type="button"
                  onClick={markAllRead}
                  className="text-action text-xs"
                >
                  Mark all read
                </button>
              </div>
            </div>
          </Card>

          {/* Timeline */}
          <section>
            <div className="ruled-row">
              <h2>Latest activity</h2>
            </div>
            {filtered.length === 0 ? (
              <Card tone="accent">
                <p className="text-sm text-ink-soft">
                  Nothing matches those filters. Try clearing the search or
                  choosing “All regions”.
                </p>
              </Card>
            ) : (
              <ul className="flex flex-col gap-2">
                {filtered.map((row) => (
                  <IncidentRow
                    key={row.incident.id}
                    incident={row.incident}
                    fromHistory={row.fromHistory}
                    lastSeenAt={row.lastSeenAt}
                    userState={userState}
                    noteOpen={noteOpenId === row.incident.id}
                    onToggleNote={() =>
                      setNoteOpenId((id) =>
                        id === row.incident.id ? null : row.incident.id,
                      )
                    }
                    onToggle={toggleIn}
                    onNote={setNote}
                  />
                ))}
              </ul>
            )}
          </section>

          {/* Export */}
          <Card title="Save or share a copy">
            <div className="flex flex-col gap-3">
              <label className="flex items-start gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={includeNotes}
                  onChange={(event) => setIncludeNotes(event.target.checked)}
                />
                <span>Include my private notes (off by default)</span>
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="btn flex-1"
                >
                  <Download size={17} strokeWidth={2} aria-hidden />
                  Download data
                </button>
                <button
                  type="button"
                  onClick={handleExportHtml}
                  className="btn-quiet flex-1"
                >
                  <Download size={17} strokeWidth={2} aria-hidden />
                  Save as page
                </button>
              </div>
              <p className="text-xs text-ink-faint">
                Notes and watchlist are personal and stay on this device unless
                you opt in above.
              </p>
              {notice ? (
                <p className="text-sm text-sage" role="status">
                  {notice}
                </p>
              ) : null}
            </div>
          </Card>

          {/* History on this device */}
          <Card title="History on this device">
            <div className="flex flex-col gap-3">
              <p className="text-sm text-ink-soft">
                Hearth keeps a small, private snapshot of incidents
                you&rsquo;ve seen (up to {MAX_HISTORY_ENTRIES}, most recent
                first) so your follows, bookmarks and notes keep their context
                after an incident drops off the live feed. It never leaves this
                device.
              </p>
              <button
                type="button"
                onClick={handleClearHistory}
                className={`inline-flex w-fit items-center gap-1.5 text-sm ${
                  confirmClearHistory ? "text-oxblood" : "text-action"
                }`}
              >
                <Trash2 size={15} strokeWidth={2} aria-hidden />
                {confirmClearHistory ? "Tap again to confirm" : "Clear history"}
              </button>
            </div>
          </Card>
        </>
      ) : (
        <Card tone="accent">
          <p className="text-sm text-ink-soft">Loading major incidents…</p>
        </Card>
      )}

      {/* Manually linked references — not ingested */}
      <section className="card overflow-hidden p-4 sm:p-5">
        <h2 className="text-base font-semibold text-ink">Official references</h2>
        <p className="mt-0.5 text-xs text-ink-faint">
          Manually curated links, not live data from this dashboard. For power,
          water, transport and cyber advice in the UK, start here.
        </p>
        <ul className="mt-3 flex flex-col gap-1">
          {REFERENCE_LINKS.map((link) => (
            <li key={link.url}>
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-action"
              >
                <ExternalLink size={14} strokeWidth={2} aria-hidden />
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <p className="px-1 text-center text-xs text-ink-faint">
        <span className="mr-1 inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-sage" aria-hidden />
          Your view is stored on this device only
        </span>
        <span className="mx-1">·</span>
        Data: earthquake.usgs.gov, eonet.gsfc.nasa.gov and UK Power Networks
        (CC&nbsp;BY&nbsp;4.0)
      </p>

      {!storageOk ? (
        <p className="rounded-lg bg-oxblood-tint px-3 py-2 text-sm text-oxblood" role="status">
          This device won&rsquo;t remember your follows, notes or watchlist —
          they will last only for this session.
        </p>
      ) : null}
    </div>
  );
}

const UKPN_SOURCE_URL =
  "https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-national-energy-outage/";
const UKPN_LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/";

const REFERENCE_LINKS = [
  { label: "Report a power cut or get updates (UK)", url: "https://www.powercut105.com" },
  { label: "UK rail service disruptions", url: "https://www.nationalrail.co.uk/service-disruptions/" },
  { label: "UK water regulator (Ofwat)", url: "https://www.ofwat.gov.uk" },
  { label: "UK National Cyber Security Centre", url: "https://www.ncsc.gov.uk" },
  { label: "Global Disaster Alert and Coordination System", url: "https://www.gdacs.org" },
] as const;

function IncidentRow({
  incident,
  fromHistory,
  lastSeenAt,
  userState,
  noteOpen,
  onToggleNote,
  onToggle,
  onNote,
}: {
  incident: Incident;
  fromHistory: boolean;
  lastSeenAt: string | null;
  userState: IncidentUserState;
  noteOpen: boolean;
  onToggleNote: () => void;
  onToggle: (key: "bookmarked" | "following" | "muted" | "read", id: string) => void;
  onNote: (id: string, text: string) => void;
}) {
  const muted = userState.muted.includes(incident.id);
  const followed = userState.following.includes(incident.id);
  const bookmarked = userState.bookmarked.includes(incident.id);
  const read = userState.read.includes(incident.id);
  const onWatchlist = matchesWatchlist(incident, userState.watchlist);

  return (
    <li
      className={`card overflow-hidden p-4 ${
        muted ? "opacity-50" : fromHistory ? "bg-paper-raised opacity-80" : ""
      }`}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => onToggle("read", incident.id)}
          aria-label={read ? "Mark as unread" : "Mark as read"}
          className="mt-0.5 shrink-0 text-ink-faint"
        >
          <span
            aria-hidden
            className={`block h-2.5 w-2.5 rounded-full ${
              read ? "border border-rule-strong bg-transparent" : "bg-ochre"
            }`}
          />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-pill px-2 py-0.5 text-xs font-medium ${CATEGORY_BADGE[incident.category]}`}
            >
              {CATEGORY_LABEL[incident.category]}
            </span>
            {onWatchlist ? (
              <span className="rounded-pill bg-sage-tint px-2 py-0.5 text-xs text-sage">
                Watchlist
              </span>
            ) : null}
            {followed ? (
              <span className="rounded-pill bg-navy-tint px-2 py-0.5 text-xs text-ink">
                Following
              </span>
            ) : null}
            {fromHistory ? (
              <span className="rounded-pill border border-rule bg-paper-raised px-2 py-0.5 text-xs text-ink-faint">
                Previously seen
              </span>
            ) : null}
          </div>
          <h3 className="mt-1.5 text-sm font-semibold text-ink">
            {incident.title}
          </h3>
          <p className="mt-0.5 text-xs text-ink-faint">
            {REGION_LABEL[incident.region]} · {formatWhen(incident.occurredAt)}
            {incident.magnitude != null
              ? incident.magnitudeKind === "wind"
                ? ` · ${Math.round(incident.magnitude)} kt winds`
                : ` · magnitude ${incident.magnitude.toFixed(1)}`
              : ""}
            {incident.affected != null
              ? ` · ${incident.affected} properties off`
              : ""}
            {fromHistory && lastSeenAt
              ? ` · last seen ${relativeLabel(lastSeenAt)}`
              : ""}
          </p>
          <p className="mt-1 text-sm text-ink-soft">{incident.summary}</p>

          {incident.sources.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {incident.sources.map((source) => (
                <a
                  key={source.url}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-action"
                >
                  <ExternalLink size={12} strokeWidth={2} aria-hidden />
                  {source.label}
                </a>
              ))}
            </div>
          ) : null}

          <div className="mt-3 flex items-center gap-1 border-t border-rule pt-2.5">
            <IconToggle
              active={followed}
              activeLabel="Stop following"
              label="Follow"
              onClick={() => onToggle("following", incident.id)}
            >
              <Star size={16} strokeWidth={2} aria-hidden />
            </IconToggle>
            <IconToggle
              active={bookmarked}
              activeLabel="Remove bookmark"
              label="Bookmark"
              onClick={() => onToggle("bookmarked", incident.id)}
            >
              <Bookmark size={16} strokeWidth={2} aria-hidden />
            </IconToggle>
            <IconToggle
              active={muted}
              activeLabel="Unmute"
              label="Mute"
              onClick={() => onToggle("muted", incident.id)}
            >
              <BellOff size={16} strokeWidth={2} aria-hidden />
            </IconToggle>
            <IconToggle
              active={Boolean(userState.notes[incident.id])}
              activeLabel="Edit note"
              label="Add a note"
              onClick={onToggleNote}
            >
              <NotebookPen size={16} strokeWidth={2} aria-hidden />
            </IconToggle>
          </div>

          {noteOpen ? (
            <div className="mt-2">
              <textarea
                className="field-input min-h-[4.5rem] w-full"
                value={userState.notes[incident.id] ?? ""}
                onChange={(event) => onNote(incident.id, event.target.value)}
                placeholder="Private note — stays on this device."
                aria-label={`Note for ${incident.title}`}
              />
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function IconToggle({
  active,
  label,
  activeLabel,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  activeLabel: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={active ? activeLabel : label}
      aria-pressed={active}
      className={`inline-flex h-8 items-center gap-1 rounded-pill px-2.5 text-xs ${
        active ? "bg-navy-tint text-ink" : "text-ink-faint hover:bg-paper-raised"
      }`}
    >
      {children}
      <span className="hidden sm:inline">{active ? activeLabel : label}</span>
    </button>
  );
}
