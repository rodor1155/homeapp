/*
 * Hearth — emergency plan backup / import.
 *
 * Builds a versioned backup of the whole plan (including the new preparedness,
 * outage, food and fuel sections) and validates an imported file before it is
 * ever merged. Importing replaces the current plan, so the UI asks for explicit
 * confirmation first — nothing here writes state on its own.
 */

import {
  SCHEMA_VERSION,
  sanitisePlan,
  type EmergencyPlan,
} from "@/lib/emergency-plan";

export const BACKUP_KIND = "hearth-emergency-plan";
/** A generous ceiling to reject accidentally-pasted huge or non-plan files. */
export const MAX_BACKUP_BYTES = 2_000_000;

export type BackupEnvelope = {
  app: "hearth";
  kind: typeof BACKUP_KIND;
  schemaVersion: number;
  exportedAt: string;
  plan: EmergencyPlan;
};

export function buildBackup(plan: EmergencyPlan, now: Date = new Date()): string {
  const envelope: BackupEnvelope = {
    app: "hearth",
    kind: BACKUP_KIND,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    plan: sanitisePlan(plan, now),
  };
  return JSON.stringify(envelope, null, 2);
}

export type ImportResult =
  | { ok: true; plan: EmergencyPlan; fromVersion: number }
  | { ok: false; reason: string };

/**
 * Validates an imported backup. Accepts both the wrapped envelope and a bare
 * plan object (so hand-edited v1 exports still import). Never throws and never
 * writes anywhere — it returns a sanitised plan the caller confirms before use.
 */
export function validateImport(text: unknown, now: Date = new Date()): ImportResult {
  if (typeof text !== "string") return { ok: false, reason: "Not a backup file." };
  if (text.length === 0) return { ok: false, reason: "The file is empty." };
  if (text.length > MAX_BACKUP_BYTES) {
    return { ok: false, reason: "That file is too large to be a plan backup." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "That file is not valid JSON." };
  }

  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "That file does not look like a plan." };
  }

  const record = parsed as Record<string, unknown>;
  const fromVersion =
    typeof record.schemaVersion === "number" ? record.schemaVersion : 1;

  // Unwrap the envelope if present; otherwise treat the object as a bare plan.
  const candidate =
    record.kind === BACKUP_KIND && record.plan != null && typeof record.plan === "object"
      ? (record.plan as Record<string, unknown>)
      : record;

  const plan = sanitisePlan(candidate, now);
  return { ok: true, plan, fromVersion };
}
