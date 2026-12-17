/*
 * Hearth — global major incidents: client-safe barrel.
 *
 * Only modules safe to import in the browser are re-exported here. The
 * server-only fetch/aggregate path is imported directly from
 * lib/emergency-incidents/aggregate.ts by the API route.
 */

export * from "@/lib/emergency-incidents/types";
export * from "@/lib/emergency-incidents/normalise";
export * from "@/lib/emergency-incidents/store";
export * from "@/lib/emergency-incidents/export";
