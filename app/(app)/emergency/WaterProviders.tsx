"use client";

import { ExternalLink, Phone } from "lucide-react";
import { Card } from "@/components/ui";
import { WATER_PROVIDERS_BY_NATION } from "@/lib/emergency-contacts";

/**
 * A device-local directory of UK water providers. Numbers are shown to dial,
 * never called by the app. Northern Ireland is listed separately, matching how
 * the water industry is organised.
 */
export default function WaterProviders() {
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <p className="text-sm text-ink-soft">
          If the taps stop or you need to report a water problem, call your
          provider. These are their published helplines — confirm with the
          provider&rsquo;s own website before relying on one in an emergency.
        </p>
      </Card>

      {WATER_PROVIDERS_BY_NATION.map((nation) => (
        <Card key={nation.id} title={nation.label}>
          <ul className="flex flex-col">
            {nation.providers.map((provider) => (
              <li key={provider.id} className="flex items-start gap-3 py-2.5">
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-sky-tint text-sky"
                >
                  <Phone size={16} strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-ink">{provider.name}</span>
                  <span className="block text-xs text-ink-faint">{provider.region}</span>
                  <a
                    href={`tel:${provider.phone.replace(/\s/g, "")}`}
                    className="tnum mt-0.5 block text-base font-semibold text-ink"
                  >
                    {provider.phone}
                  </a>
                  <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-ink-faint">
                    <ExternalLink size={12} aria-hidden />
                    {provider.website}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      <p className="px-1 text-center text-xs text-ink-faint">
        Listed for reference only — Hearth never calls on your behalf.
      </p>
    </div>
  );
}
