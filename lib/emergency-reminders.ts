/*
 * Hearth — emergency plan maintenance reminders (ICS).
 *
 * Turns the plan's review / expiry dates into a standard .ics calendar file the
 * household can import into any calendar app. Kept deliberately privacy-safe:
 * every event uses a fixed generic title (no item names, no contact or medicine
 * notes, no people), and every UID is derived deterministically from the
 * reminder's kind and date — so re-downloading the same reminders never creates
 * duplicates in a calendar, and nothing here touches the network or the DOM.
 *
 * "Deterministic" matters: calendar apps match events by UID, so a stable UID
 * is what lets a refreshed file update (rather than duplicate) an event.
 */

import type { EmergencyPlan } from "@/lib/emergency-plan";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type MaintenanceReminder = {
  /** ISO date (yyyy-mm-dd). */
  date: string;
  /** Generic, privacy-safe title — never includes names or notes. */
  title: string;
  /** Stable UID derived from the reminder's kind + date. */
  uid: string;
};

/** FNV-1a (32-bit), small and deterministic — no crypto, no randomness. */
function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function reminderUid(kind: string, date: string): string {
  return `${fnv1a(`${kind}:${date}`)}@hearth.app`;
}

/**
 * Every useful maintenance reminder for the plan: the overall plan review date,
 * the kit review date, and a single reminder per distinct stored-supplies
 * review/expiry date (grouped so several items sharing a date don't spam the
 * calendar). Dates that are unset or malformed are skipped.
 */
export function buildMaintenanceReminders(
  plan: EmergencyPlan,
): MaintenanceReminder[] {
  const reminders: MaintenanceReminder[] = [];
  const seen = new Set<string>();

  const add = (kind: string, date: string, title: string) => {
    if (typeof date !== "string" || !ISO_DATE_RE.test(date)) return;
    const key = `${kind}:${date}`;
    if (seen.has(key)) return;
    seen.add(key);
    reminders.push({ date, title, uid: reminderUid(kind, date) });
  };

  add("plan-review", plan.reviewDate, "Review your emergency plan");
  add("kit-review", plan.preparedness.kitReviewDate, "Review your emergency kit");
  for (const item of plan.preparedness.inventory) {
    add("supplies-expiry", item.reviewDate, "Check expiry dates on stored supplies");
  }

  return reminders.sort((a, b) => a.date.localeCompare(b.date));
}

/** Escape a value for a single ICS text property. */
function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** ICS date-time (UTC) for DTSTAMP: YYYYMMDDTHHMMSSZ. */
function icsTimestamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/**
 * A standard, all-day-events .ics file for the plan's review and expiry dates.
 * Titles are generic (no names or notes) and UIDs deterministic, so importing
 * an updated file updates the same events instead of adding duplicates.
 */
export function buildMaintenanceIcs(
  plan: EmergencyPlan,
  now: Date = new Date(),
): string {
  const reminders = buildMaintenanceReminders(plan);
  const dtstamp = icsTimestamp(now);

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hearth//Emergency reminders//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const reminder of reminders) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${reminder.uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${reminder.date.replace(/-/g, "")}`,
      `SUMMARY:${escapeIcsText(reminder.title)}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
