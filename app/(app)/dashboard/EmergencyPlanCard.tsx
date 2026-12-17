import Link from "next/link";
import { ChevronRight, PlugZap } from "lucide-react";

/**
 * The Home-dashboard entry point to the household emergency plan. Sits on the
 * map hero between the greeting and the card deck, so "be ready" is one tap
 * away without burying it in Settings.
 */
export default function EmergencyPlanCard() {
  return (
    <div className="evening-glass rounded-[var(--radius-lg)] p-3.5 text-map-text">
      <Link href="/emergency" className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-amber/15 text-amber"
        >
          <PlugZap size={20} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Emergency plan</span>
          <span className="mt-0.5 block text-xs text-map-text-muted">
            Readiness, supplies, food plan and a power-cut simulator.
          </span>
        </span>
        <ChevronRight
          size={16}
          strokeWidth={1.9}
          aria-hidden
          className="shrink-0 text-map-text-muted"
        />
      </Link>

      <div className="mt-3 flex gap-2">
        <Link
          href="/emergency"
          className="evening-file-pill evening-glass flex-1 bg-amber/15 text-amber"
        >
          Set up my plan
        </Link>
        <Link
          href="/emergency?now=1"
          className="evening-file-pill flex-1 bg-amber text-[var(--atlas-plate-ink)]"
        >
          Power cut now
        </Link>
      </div>
    </div>
  );
}
