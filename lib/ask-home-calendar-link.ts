// Approved Ask Home requests linked to household_events — client-safe timing helpers.

import { formatEventTime } from "@/lib/dates";
import type { Locale } from "@/lib/household";
import type { HouseRequestKind, HouseRequestStatus } from "@/lib/ask-home";

/** Serializable timing attached to a household_events row via house_requests.calendar_event_id. */
export type AskHomeEventTiming = {
  requestId: string;
  kind: HouseRequestKind;
  startsAt: string;
  backBy: string | null;
  whereTo: string | null;
};

export type AskHomeTimingRow = {
  id: string;
  calendar_event_id: string | null;
  kind: HouseRequestKind;
  starts_at: string;
  back_by: string | null;
  approved_back_by: string | null;
  status: HouseRequestStatus;
  where_to: string | null;
};

export function effectiveRequestBackBy(row: {
  back_by: string | null;
  approved_back_by: string | null;
  status?: HouseRequestStatus;
}): string | null {
  if (row.status === "approved") {
    return row.approved_back_by ?? row.back_by;
  }
  return row.back_by;
}

export function buildAskHomeTimingByEventId(
  rows: readonly AskHomeTimingRow[]
): Record<string, AskHomeEventTiming> {
  const out: Record<string, AskHomeEventTiming> = {};
  for (const row of rows) {
    if (row.status !== "approved" || !row.calendar_event_id) continue;
    out[row.calendar_event_id] = {
      requestId: row.id,
      kind: row.kind,
      startsAt: row.starts_at,
      backBy: effectiveRequestBackBy(row),
      whereTo: row.where_to,
    };
  }
  return out;
}

/** Short second-line copy for calendar / coming-up lists. */
export function formatAskHomeTimingNote(
  timing: AskHomeEventTiming,
  locale: Locale
): string {
  const start = formatEventTime(timing.startsAt, locale);
  if (timing.kind === "lift") {
    if (timing.backBy) {
      return `Pickup ${start} · back by ${formatEventTime(timing.backBy, locale)}`;
    }
    return `Pickup ${start}`;
  }
  if (timing.backBy) {
    return `${start} · back by ${formatEventTime(timing.backBy, locale)}`;
  }
  return start;
}