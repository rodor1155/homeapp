import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildAskHomeTimingByEventId,
  effectiveRequestBackBy,
  formatAskHomeTimingNote,
} from "@/lib/ask-home-calendar-link";
import { eventEntries } from "@/lib/coming-up";
import { eventItems } from "@/lib/calendar-month";
import {
  formatRequestWhen,
  kidFacingRequestStatus,
  type HouseRequest,
} from "@/lib/ask-home";
import type { HouseholdEvent } from "@/lib/family";

const EVENT_ID = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
const REQUEST_ID = "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr";

const baseLiftRequest = {
  id: REQUEST_ID,
  calendar_event_id: EVENT_ID,
  kind: "lift" as const,
  starts_at: "2026-12-13T17:30:00.000Z",
  back_by: "2026-12-13T19:00:00.000Z",
  approved_back_by: null,
  status: "approved" as const,
  where_to: "Training ground",
};

describe("effectiveRequestBackBy", () => {
  it("uses approved_back_by when set on an approved request", () => {
    expect(
      effectiveRequestBackBy({
        back_by: "2026-12-13T19:00:00.000Z",
        approved_back_by: "2026-12-13T20:30:00.000Z",
        status: "approved",
      })
    ).toBe("2026-12-13T20:30:00.000Z");
  });

  it("falls back to back_by when approved_back_by is null", () => {
    expect(
      effectiveRequestBackBy({
        back_by: "2026-12-13T19:00:00.000Z",
        approved_back_by: null,
        status: "approved",
      })
    ).toBe("2026-12-13T19:00:00.000Z");
  });
});

describe("buildAskHomeTimingByEventId", () => {
  it("indexes approved linked requests by calendar_event_id", () => {
    const map = buildAskHomeTimingByEventId([baseLiftRequest]);
    expect(map[EVENT_ID]).toEqual({
      requestId: REQUEST_ID,
      kind: "lift",
      startsAt: baseLiftRequest.starts_at,
      backBy: baseLiftRequest.back_by,
      whereTo: "Training ground",
    });
  });

  it("skips pending or unlinked rows", () => {
    const map = buildAskHomeTimingByEventId([
      { ...baseLiftRequest, status: "pending" },
      { ...baseLiftRequest, calendar_event_id: null },
    ]);
    expect(Object.keys(map)).toHaveLength(0);
  });
});

describe("formatAskHomeTimingNote", () => {
  it("includes pickup and back-by for lifts", () => {
    const note = formatAskHomeTimingNote(
      {
        requestId: REQUEST_ID,
        kind: "lift",
        startsAt: baseLiftRequest.starts_at,
        backBy: baseLiftRequest.back_by,
        whereTo: null,
      },
      "UK"
    );
    expect(note).toMatch(/Pickup/i);
    expect(note).toMatch(/back by/i);
  });
});

describe("eventItems with Ask Home timings", () => {
  const event: HouseholdEvent = {
    id: EVENT_ID,
    title: "Lift: Football",
    event_date: "2026-12-13",
    event_type: "home",
    person_id: null,
    school_id: null,
    notes: "Where: School\nFrom: 17:30 · Back by 19:00",
  };

  it("surfaces timed fields instead of all-day when linked", () => {
    const map = buildAskHomeTimingByEventId([baseLiftRequest]);
    const [item] = eventItems([event], [], { year: 2026, month: 12 }, map, "UK");
    expect(item.allDay).toBe(false);
    expect(item.startsAt).toBe(baseLiftRequest.starts_at);
    expect(item.endsAt).toBe(baseLiftRequest.back_by);
    expect(item.location).toBe("Training ground");
    expect(item.note).toMatch(/Pickup/i);
  });

  it("stays all-day without a linked request", () => {
    const [item] = eventItems([event], [], { year: 2026, month: 12 }, {}, "UK");
    expect(item.allDay).toBe(true);
    expect(item.startsAt).toBeUndefined();
  });
});

describe("eventEntries with Ask Home timings", () => {
  const event: HouseholdEvent = {
    id: EVENT_ID,
    title: "Lift: Football",
    event_date: "2026-12-13",
    event_type: "home",
    person_id: null,
    school_id: null,
    notes: null,
  };

  it("includes timed metadata on coming-up rows", () => {
    const now = new Date("2026-12-12T12:00:00.000Z");
    const map = buildAskHomeTimingByEventId([baseLiftRequest]);
    const entries = eventEntries([event], [], now, map, "UK");
    expect(entries).toHaveLength(1);
    expect(entries[0].allDay).toBe(false);
    expect(entries[0].startsAt).toBe(baseLiftRequest.starts_at);
    expect(entries[0].endsAt).toBe(baseLiftRequest.back_by);
    expect(entries[0].note).toMatch(/back by/i);
  });
});

describe("formatRequestWhen for approved lifts", () => {
  const row: HouseRequest = {
    id: REQUEST_ID,
    household_id: "hh",
    person_id: "pp",
    kind: "lift",
    summary: "Football",
    where_to: null,
    starts_at: "2026-12-13T17:30:00.000Z",
    back_by: "2026-12-13T19:00:00.000Z",
    amount_pence: null,
    note: null,
    status: "approved",
    decided_at: "2026-12-12T10:00:00.000Z",
    decision_note: null,
    approved_back_by: "2026-12-13T20:00:00.000Z",
    calendar_event_id: EVENT_ID,
    created_at: "2026-12-12T09:00:00.000Z",
    household_people: null,
  };

  it("uses approved back-by in display copy", () => {
    const when = formatRequestWhen(row, "UK");
    expect(when).toMatch(/20:/);
    expect(when).not.toMatch(/19:00/);
  });
});

describe("kidFacingRequestStatus", () => {
  it("marks lift as changed when adult adjusts back-by", () => {
    expect(
      kidFacingRequestStatus({
        id: REQUEST_ID,
        household_id: "hh",
        person_id: "pp",
        kind: "lift",
        summary: "Lift",
        where_to: null,
        starts_at: "2026-12-13T17:30:00.000Z",
        back_by: "2026-12-13T19:00:00.000Z",
        amount_pence: null,
        note: null,
        status: "approved",
        decided_at: null,
        decision_note: null,
        approved_back_by: "2026-12-13T20:00:00.000Z",
        calendar_event_id: EVENT_ID,
        created_at: "2026-12-12T09:00:00.000Z",
        household_people: null,
      })
    ).toBe("changed");
  });
});

const DECIDE_SQL = readFileSync(
  fileURLToPath(
    new URL(
      "../../supabase/migrations/20261212000000_ask_home_core.sql",
      import.meta.url
    )
  ),
  "utf8"
).toLowerCase();

describe("decide_house_request SQL contract", () => {
  it("links approved go_out and lift rows to household_events", () => {
    expect(DECIDE_SQL).toContain("set calendar_event_id = _event_id");
    expect(DECIDE_SQL).toContain("when 'lift' then 'lift:");
    expect(DECIDE_SQL).toContain(
      "to_char(_req.starts_at at time zone 'europe/london', 'hh24:mi')"
    );
  });
});