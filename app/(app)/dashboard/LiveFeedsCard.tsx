import { CloudSun } from "lucide-react";
import LiveFeedsLinks from "@/components/LiveFeedsLinks";

/**
 * The Home-dashboard entry point to the weather and live feeds. Sits beside the
 * Emergency plan card on the map hero so the live features are one tap away
 * without burying them in Settings. It does not call the weather API itself —
 * the links land on /emergency/alerts and /emergency/incidents, which fetch
 * their own data, and the subscription status below is the boolean the server
 * already derived from the household's plan.
 */
export default function LiveFeedsCard() {
  return (
    <div className="evening-glass rounded-[var(--radius-lg)] p-3.5 text-map-text">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-sky/15 text-sky"
        >
          <CloudSun size={20} strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Weather &amp; live feeds</span>
          <span className="mt-0.5 block text-xs text-map-text-muted">
            Live weather forecast, flood warnings and major incidents.
          </span>
        </span>
      </div>

      <div className="mt-3">
        <LiveFeedsLinks variant="home" />
      </div>
    </div>
  );
}
