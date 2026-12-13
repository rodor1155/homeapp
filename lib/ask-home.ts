// Ask Home — pending requests, IOU ledger, and house facts. Client-safe shapes
// and loaders (pass any Supabase client).

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildAskHomeTimingByEventId,
  effectiveRequestBackBy,
  type AskHomeEventTiming,
  type AskHomeTimingRow,
} from "@/lib/ask-home-calendar-link";
import { formatDate, formatEventTime } from "@/lib/dates";
import { APP_CALENDAR_TZ } from "@/lib/family";
import type { Locale } from "@/lib/household";
import { todayIso } from "@/lib/whos-where";

export type HouseRequestKind = "go_out" | "lift" | "money";
export type HouseRequestStatus =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled";

export type HouseRequestPerson = {
  name: string;
  kind: string;
};

export type HouseRequest = {
  id: string;
  household_id: string;
  person_id: string;
  kind: HouseRequestKind;
  summary: string;
  where_to: string | null;
  starts_at: string;
  back_by: string | null;
  amount_pence: number | null;
  note: string | null;
  status: HouseRequestStatus;
  decided_at: string | null;
  decision_note: string | null;
  approved_back_by: string | null;
  calendar_event_id: string | null;
  created_at: string;
  household_people: HouseRequestPerson | HouseRequestPerson[] | null;
};

export type HouseLedgerEntry = {
  id: string;
  person_id: string;
  amount_pence: number;
  note: string | null;
  created_at: string;
  household_people: HouseRequestPerson | HouseRequestPerson[] | null;
};

export type HouseFact = {
  id: string;
  household_id: string | null;
  question: string;
  answer: string;
  keywords: string[];
  category: string | null;
};

export type AskHomeList<T> = {
  items: T[];
  fault: string | null;
};

export type LedgerBalances = {
  balances: { personId: string; personName: string; balancePence: number }[];
  recentEntries: {
    id: string;
    personName: string;
    amountPence: number;
    note: string | null;
    createdAt: string;
  }[];
  fault: string | null;
};

export type AskHomeHubStrip = {
  pendingCount: number;
  outNow: { name: string; detail: string }[];
  liftsTonight: { name: string; detail: string }[];
};

const REQUEST_SELECT = `
  id,
  household_id,
  person_id,
  kind,
  summary,
  where_to,
  starts_at,
  back_by,
  amount_pence,
  note,
  status,
  decided_at,
  decision_note,
  approved_back_by,
  calendar_event_id,
  created_at,
  household_people ( name, kind )
`;

const LINKED_TIMING_SELECT = `
  id,
  calendar_event_id,
  kind,
  starts_at,
  back_by,
  approved_back_by,
  status,
  where_to
`;

const LEDGER_SELECT = `
  id,
  person_id,
  amount_pence,
  note,
  created_at,
  household_people ( name )
`;

function listOk<T>(items: T[]): AskHomeList<T> {
  return { items, fault: null };
}

function listFault<T>(label: string, message: string): AskHomeList<T> {
  console.error(`[ask-home] ${label}`, message);
  return {
    items: [],
    fault: "We couldn’t load requests just now. Try refreshing the page.",
  };
}

function personFromEmbed(
  embed: HouseRequestPerson | HouseRequestPerson[] | null | undefined
): HouseRequestPerson | null {
  if (!embed) return null;
  return Array.isArray(embed) ? embed[0] ?? null : embed;
}

export function personNameFromRequest(row: HouseRequest): string {
  return personFromEmbed(row.household_people)?.name ?? "Someone";
}

export const REQUEST_KIND_LABEL: Record<HouseRequestKind, string> = {
  go_out: "Going out",
  lift: "Lift",
  money: "Money",
};

export function formatPounds(pence: number, locale: Locale = "UK"): string {
  const amount = pence / 100;
  return new Intl.NumberFormat(locale === "US" ? "en-US" : "en-GB", {
    style: "currency",
    currency: locale === "US" ? "USD" : "GBP",
  }).format(amount);
}

export function balanceSentence(
  personName: string,
  balancePence: number,
  locale: Locale = "UK"
): string {
  if (balancePence === 0) {
    return `${personName} is all square with the household.`;
  }
  if (balancePence > 0) {
    return `${personName} owes the household ${formatPounds(balancePence, locale)}.`;
  }
  return `The household owes ${personName} ${formatPounds(-balancePence, locale)}.`;
}

/** Interpret HTML datetime-local as Europe/London wall time → ISO UTC. */
export function parseLondonDateTimeLocal(value: string): string | null {
  const trimmed = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const min = Number(m[5]);

  let utcMs = Date.UTC(y, mo - 1, d, h, min);
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: APP_CALENDAR_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(utcMs));
    const got: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== "literal") got[p.type] = p.value;
    }
    const gotY = Number(got.year);
    const gotMo = Number(got.month);
    const gotD = Number(got.day);
    const gotH = Number(got.hour);
    const gotMin = Number(got.minute);
    if (
      gotY === y &&
      gotMo === mo &&
      gotD === d &&
      gotH === h &&
      gotMin === min
    ) {
      return new Date(utcMs).toISOString();
    }
    const targetMin = h * 60 + min;
    const gotTotal = gotH * 60 + gotMin;
    utcMs += (targetMin - gotTotal) * 60_000;
  }
  return new Date(utcMs).toISOString();
}

export function formatDateTimeLocalLondon(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_CALENDAR_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const got: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") got[p.type] = p.value;
  }
  return `${got.year}-${got.month}-${got.day}T${got.hour}:${got.minute}`;
}

function escapeIlike(q: string): string {
  return q.replace(/[%_\\]/g, (ch) => `\\${ch}`);
}

function keywordsMatch(keywords: string[], query: string): boolean {
  const lower = query.toLowerCase();
  return keywords.some((k) => k.toLowerCase().includes(lower));
}

export async function loadPendingRequests(
  supabase: SupabaseClient,
  householdId: string
): Promise<AskHomeList<HouseRequest>> {
  const { data, error } = await supabase
    .from("house_requests")
    .select(REQUEST_SELECT)
    .eq("household_id", householdId)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) return listFault("loadPendingRequests", error.message);
  return listOk((data as HouseRequest[] | null) ?? []);
}

export async function loadRecentDecisions(
  supabase: SupabaseClient,
  householdId: string
): Promise<AskHomeList<HouseRequest>> {
  const { data, error } = await supabase
    .from("house_requests")
    .select(REQUEST_SELECT)
    .eq("household_id", householdId)
    .in("status", ["approved", "declined"])
    .order("decided_at", { ascending: false })
    .limit(10);
  if (error) return listFault("loadRecentDecisions", error.message);
  return listOk((data as HouseRequest[] | null) ?? []);
}

export async function loadLedger(
  supabase: SupabaseClient,
  householdId: string
): Promise<LedgerBalances> {
  const [peopleRes, entriesRes] = await Promise.all([
    supabase
      .from("household_people")
      .select("id, name")
      .eq("household_id", householdId)
      .order("sort_order", { ascending: true }),
    supabase
      .from("house_ledger_entries")
      .select(LEDGER_SELECT)
      .eq("household_id", householdId)
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  if (peopleRes.error) {
    console.error("[ask-home] loadLedger people", peopleRes.error.message);
    return { balances: [], recentEntries: [], fault: "We couldn’t load the IOU ledger just now." };
  }
  if (entriesRes.error) {
    console.error("[ask-home] loadLedger entries", entriesRes.error.message);
    return { balances: [], recentEntries: [], fault: "We couldn’t load the IOU ledger just now." };
  }

  const people = (peopleRes.data ?? []) as { id: string; name: string }[];
  const entries = (entriesRes.data as HouseLedgerEntry[] | null) ?? [];

  const sumByPerson = new Map<string, number>();
  for (const person of people) {
    sumByPerson.set(person.id, 0);
  }

  const { data: allAmounts, error: sumError } = await supabase
    .from("house_ledger_entries")
    .select("person_id, amount_pence")
    .eq("household_id", householdId);

  if (!sumError && allAmounts) {
    for (const row of allAmounts as { person_id: string; amount_pence: number }[]) {
      const prev = sumByPerson.get(row.person_id) ?? 0;
      sumByPerson.set(row.person_id, prev + row.amount_pence);
    }
  } else {
    await Promise.all(
      people.map(async (person) => {
        const { data, error } = await supabase.rpc("person_ledger_balance", {
          p_household_id: householdId,
          p_person_id: person.id,
        });
        if (!error && typeof data === "number") {
          sumByPerson.set(person.id, data);
        }
      })
    );
  }

  const balances = people.map((person) => ({
    personId: person.id,
    personName: person.name,
    balancePence: sumByPerson.get(person.id) ?? 0,
  }));

  const recentEntries = entries.map((entry) => ({
    id: entry.id,
    personName: personFromEmbed(entry.household_people)?.name ?? "Someone",
    amountPence: entry.amount_pence,
    note: entry.note,
    createdAt: entry.created_at,
  }));

  return { balances, recentEntries, fault: null };
}

export async function searchHouseFacts(
  supabase: SupabaseClient,
  householdId: string,
  query: string
): Promise<AskHomeList<HouseFact>> {
  const trimmed = query.trim();
  if (!trimmed) return listOk([]);

  const pattern = `%${escapeIlike(trimmed)}%`;
  const { data, error } = await supabase
    .from("house_facts")
    .select("id, household_id, question, answer, keywords, category")
    .or(`household_id.is.null,household_id.eq.${householdId}`)
    .or(`question.ilike.${pattern},answer.ilike.${pattern}`)
    .limit(40);

  if (error) {
    console.error("[ask-home] searchHouseFacts", error.message);
    return {
      items: [],
      fault: "We couldn’t search house facts just now.",
    };
  }

  const rows = (data as HouseFact[] | null) ?? [];
  const lower = trimmed.toLowerCase();
  const filtered = rows.filter(
    (row) =>
      row.question.toLowerCase().includes(lower) ||
      row.answer.toLowerCase().includes(lower) ||
      keywordsMatch(row.keywords, trimmed)
  );

  return listOk(filtered.slice(0, 20));
}

export async function householdHasAnyRequests(
  supabase: SupabaseClient,
  householdId: string
): Promise<boolean> {
  const { count, error } = await supabase
    .from("house_requests")
    .select("id", { count: "exact", head: true })
    .eq("household_id", householdId);
  if (error) {
    console.error("[ask-home] householdHasAnyRequests", error.message);
    return false;
  }
  return (count ?? 0) > 0;
}

function londonDateIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_CALENDAR_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Hub strip: who is out, lifts tonight, and pending count. */
export async function loadAskHomeHubStrip(
  supabase: SupabaseClient,
  householdId: string,
  locale: Locale,
  now: Date = new Date()
): Promise<AskHomeHubStrip> {
  const today = todayIso(now);
  const { data, error } = await supabase
    .from("house_requests")
    .select(REQUEST_SELECT)
    .eq("household_id", householdId)
    .in("status", ["pending", "approved"]);

  if (error) {
    console.error("[ask-home] loadAskHomeHubStrip", error.message);
    return { pendingCount: 0, outNow: [], liftsTonight: [] };
  }

  const rows = (data as HouseRequest[] | null) ?? [];
  let pendingCount = 0;
  const outNow: AskHomeHubStrip["outNow"] = [];
  const liftsTonight: AskHomeHubStrip["liftsTonight"] = [];
  const seenOut = new Set<string>();

  for (const row of rows) {
    if (row.status === "pending") {
      pendingCount += 1;
      continue;
    }
    if (row.kind === "go_out" && londonDateIso(row.starts_at) === today) {
      const back = row.approved_back_by ?? row.back_by;
      const starts = new Date(row.starts_at);
      const backDate = back ? new Date(back) : null;
      if (starts <= now && backDate && backDate > now) {
        const name = personNameFromRequest(row);
        if (!seenOut.has(row.person_id)) {
          seenOut.add(row.person_id);
          outNow.push({
            name,
            detail: `Back by ${formatEventTime(back!, locale)}`,
          });
        }
      }
    }
    if (row.kind === "lift" && londonDateIso(row.starts_at) === today) {
      const starts = new Date(row.starts_at);
      if (starts > now) {
        const back = effectiveRequestBackBy(row);
        const timeLine = back
          ? `${formatEventTime(row.starts_at, locale)} · back by ${formatEventTime(back, locale)}`
          : formatEventTime(row.starts_at, locale);
        liftsTonight.push({
          name: personNameFromRequest(row),
          detail: `${timeLine} · ${row.summary}`,
        });
      }
    }
  }

  const statusRes = await supabase
    .from("person_day_status")
    .select("person_id, status_text, household_people ( name )")
    .eq("household_id", householdId)
    .eq("status_date", today);

  const statuses =
    (statusRes.data as
      | {
          person_id: string;
          status_text: string;
          household_people: HouseRequestPerson | HouseRequestPerson[] | null;
        }[]
      | null) ?? [];

  for (const row of statuses) {
    const text = row.status_text?.trim() ?? "";
    if (!/^out\b/i.test(text)) continue;
    const name =
      personFromEmbed(
        row.household_people as HouseRequestPerson | HouseRequestPerson[] | null
      )?.name ?? "Someone";
    if (seenOut.has(row.person_id)) continue;
    seenOut.add(row.person_id);
    outNow.push({ name, detail: text });
  }

  return { pendingCount, outNow, liftsTonight };
}

export const KID_REQUEST_SUMMARY_MAX = 120;
export const KID_REQUEST_NOTE_MAX = 300;
export const KID_REQUEST_WHERE_TO_MAX = 120;
export const KID_REQUEST_AMOUNT_PENCE_MAX = 100_000;
/** Adult decision note on approve/decline — matches `house_requests_decision_note_len`. */
export const REQUEST_DECISION_NOTE_MAX = 300;

export type KidFacingRequestStatus =
  | "waiting"
  | "approved"
  | "declined"
  | "changed"
  | "cancelled";

export const KID_REQUEST_STATUS_LABEL: Record<KidFacingRequestStatus, string> =
  {
    waiting: "Waiting",
    approved: "Approved",
    declined: "Declined",
    changed: "Changed",
    cancelled: "Cancelled",
  };

export function kidFacingRequestStatus(row: HouseRequest): KidFacingRequestStatus {
  if (row.status === "pending") return "waiting";
  if (row.status === "cancelled") return "cancelled";
  if (row.status === "declined") return "declined";
  if (row.status === "approved") {
    if (
      (row.kind === "go_out" || row.kind === "lift") &&
      row.approved_back_by &&
      row.approved_back_by !== row.back_by
    ) {
      return "changed";
    }
    return "approved";
  }
  return "waiting";
}

export type { AskHomeEventTiming };

/** Approved Ask Home outings/lifts indexed by linked household_events.id. */
export async function loadAskHomeTimingByEventId(
  supabase: SupabaseClient,
  householdId: string
): Promise<Record<string, AskHomeEventTiming>> {
  const { data, error } = await supabase
    .from("house_requests")
    .select(LINKED_TIMING_SELECT)
    .eq("household_id", householdId)
    .eq("status", "approved")
    .not("calendar_event_id", "is", null);

  if (error) {
    console.error("[ask-home] loadAskHomeTimingByEventId", error.message);
    return {};
  }
  return buildAskHomeTimingByEventId((data as AskHomeTimingRow[] | null) ?? []);
}

export { effectiveRequestBackBy };

export type KidHouseRequestInput = {
  kind: string;
  summary: string;
  startsAtLocal: string;
  backByLocal?: string;
  whereTo?: string;
  amountPounds?: string;
  note?: string;
};

export type KidHouseRequestValidation =
  | {
      ok: true;
      kind: HouseRequestKind;
      summary: string;
      starts_at: string;
      back_by: string | null;
      where_to: string | null;
      amount_pence: number | null;
      note: string | null;
    }
  | { ok: false; error: string };

export type HouseRequestDecisionNoteValidation =
  | { ok: true; note: string | null }
  | { ok: false; error: string };

export function validateHouseRequestDecisionNote(
  note: string | null | undefined
): HouseRequestDecisionNoteValidation {
  const trimmed = note?.trim() ?? "";
  if (trimmed.length > REQUEST_DECISION_NOTE_MAX) {
    return { ok: false, error: "That note is too long." };
  }
  return { ok: true, note: trimmed || null };
}

export function validateKidHouseRequestInput(
  input: KidHouseRequestInput
): KidHouseRequestValidation {
  const kind = input.kind.trim();
  if (kind !== "go_out" && kind !== "lift" && kind !== "money") {
    return { ok: false, error: "Pick going out, a lift, or money." };
  }

  const summary = input.summary.trim();
  if (!summary) {
    return { ok: false, error: "Add a short line about what you’re asking for." };
  }
  if (summary.length > KID_REQUEST_SUMMARY_MAX) {
    return { ok: false, error: "That summary is too long — shorten it a bit." };
  }

  const startsAt = parseLondonDateTimeLocal(input.startsAtLocal.trim());
  if (!startsAt) {
    return { ok: false, error: "Pick a valid date and time." };
  }

  let backBy: string | null = null;
  if (kind === "go_out") {
    const backLocal = input.backByLocal?.trim() ?? "";
    if (!backLocal) {
      return { ok: false, error: "Going out needs a back-by time." };
    }
    backBy = parseLondonDateTimeLocal(backLocal);
    if (!backBy) {
      return { ok: false, error: "Pick a valid back-by time." };
    }
    if (new Date(backBy) <= new Date(startsAt)) {
      return { ok: false, error: "Back-by should be after you head out." };
    }
  }

  const whereTo = input.whereTo?.trim() ?? "";
  if (whereTo.length > KID_REQUEST_WHERE_TO_MAX) {
    return { ok: false, error: "That place name is too long." };
  }

  const note = input.note?.trim() ?? "";
  if (note.length > KID_REQUEST_NOTE_MAX) {
    return { ok: false, error: "That note is too long." };
  }

  let amountPence: number | null = null;
  if (kind === "money") {
    const raw = input.amountPounds?.trim() ?? "";
    if (!raw) {
      return { ok: false, error: "Money requests need an amount." };
    }
    const normalized = raw.replace(/,/g, "").replace(/^£/, "");
    const pounds = Number(normalized);
    if (!Number.isFinite(pounds) || pounds <= 0) {
      return { ok: false, error: "Enter a positive amount." };
    }
    if (pounds > KID_REQUEST_AMOUNT_PENCE_MAX / 100) {
      return { ok: false, error: "That amount is too large." };
    }
    amountPence = Math.round(pounds * 100);
    if (amountPence <= 0 || amountPence > KID_REQUEST_AMOUNT_PENCE_MAX) {
      return { ok: false, error: "That amount isn’t allowed." };
    }
  }

  return {
    ok: true,
    kind,
    summary,
    starts_at: startsAt,
    back_by: backBy,
    where_to: whereTo || null,
    amount_pence: amountPence,
    note: note || null,
  };
}

const KID_REQUEST_SELECT = `
  id,
  household_id,
  person_id,
  kind,
  summary,
  where_to,
  starts_at,
  back_by,
  amount_pence,
  note,
  status,
  decided_at,
  decision_note,
  approved_back_by,
  created_at
`;

/** Last few Ask Home requests for one child (kid link / token page). */
export async function loadKidPersonRequests(
  supabase: SupabaseClient,
  householdId: string,
  personId: string,
  limit = 10
): Promise<AskHomeList<HouseRequest>> {
  const { data, error } = await supabase
    .from("house_requests")
    .select(KID_REQUEST_SELECT)
    .eq("household_id", householdId)
    .eq("person_id", personId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return listFault("loadKidPersonRequests", error.message);
  return listOk((data as HouseRequest[] | null) ?? []);
}

/** IOU balance for one person (positive = they owe the household). */
export async function loadKidPersonLedgerBalance(
  supabase: SupabaseClient,
  householdId: string,
  personId: string
): Promise<number | null> {
  const { data, error } = await supabase
    .from("house_ledger_entries")
    .select("amount_pence")
    .eq("household_id", householdId)
    .eq("person_id", personId);

  if (error) {
    console.error("[ask-home] loadKidPersonLedgerBalance", error.message);
    return null;
  }

  const rows = (data as { amount_pence: number }[] | null) ?? [];
  return rows.reduce((sum, row) => sum + row.amount_pence, 0);
}

export function formatRequestWhen(
  row: HouseRequest,
  locale: Locale
): string {
  const start = formatEventTime(row.starts_at, locale);
  const day = londonDateIso(row.starts_at);
  const today = todayIso();
  const backIso = effectiveRequestBackBy(row);
  const back = backIso ? formatEventTime(backIso, locale) : null;
  if (day === today) {
    return back ? `${start} · back by ${back}` : start;
  }
  const dateLabel = formatDate(day, locale);
  return back ? `${dateLabel} · ${start} · back by ${back}` : `${dateLabel} · ${start}`;
}