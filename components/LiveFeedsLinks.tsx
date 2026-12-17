"use client";

import Link from "next/link";
import { CloudSun, Siren } from "lucide-react";
import { usePaywall, usePlan } from "@/components/PlanProvider";
import { liveFeedsStatus } from "@/lib/emergency-alerts/entitlement";

/**
 * The two live-feeds entry points plus their subscription status, shared by the
 * Home screen ("home") and the Emergency plan hub ("hub"). The status is read
 * from the same `liveFeeds` flag the server derived via `isFullServiceEntitled`,
 * and "See plans" opens the native Apple paywall (or Settings on the web) through
 * `usePaywall`.
 */
export default function LiveFeedsLinks({
  variant = "home",
}: {
  variant?: "home" | "hub";
}) {
  const entitled = usePlan()?.liveFeeds ?? false;
  const openPaywall = usePaywall();
  const status = liveFeedsStatus(entitled);

  const isHome = variant === "home";
  const weatherLinkClass = isHome
    ? "evening-file-pill evening-glass flex-1 gap-1.5 bg-sky/15 text-sky"
    : "btn flex-1";
  const incidentsLinkClass = isHome
    ? "evening-file-pill evening-glass flex-1 gap-1.5 bg-amber/15 text-amber"
    : "btn-quiet flex-1";
  const statusClass = isHome ? "text-xs text-map-text-muted" : "text-sm text-ink-soft";
  const detailClass = isHome ? "text-xs text-map-text-muted" : "text-xs text-ink-faint";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Link href="/emergency/alerts" className={weatherLinkClass}>
          <CloudSun size={15} strokeWidth={2} aria-hidden />
          {isHome ? "Weather & alerts" : "Open weather & live alerts"}
        </Link>
        <Link href="/emergency/incidents" className={incidentsLinkClass}>
          <Siren size={15} strokeWidth={2} aria-hidden />
          {isHome ? "Live incidents" : "Open live incidents"}
        </Link>
      </div>

      <p className={statusClass}>{status.label}</p>

      {!entitled ? (
        <>
          <p className={detailClass}>{status.detail}</p>
          <button
            type="button"
            onClick={() => void openPaywall()}
            className={
              isHome
                ? "evening-file-pill w-full bg-amber text-[var(--atlas-plate-ink)]"
                : "btn w-full"
            }
          >
            See plans
          </button>
        </>
      ) : null}
    </div>
  );
}
