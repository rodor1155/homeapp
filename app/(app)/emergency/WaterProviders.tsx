"use client";

import { ExternalLink, Phone } from "lucide-react";
import { Card } from "@/components/ui";
import {
  OFWAT_CONTACT_URL,
  WATER_PROVIDERS_BY_NATION,
  WATER_SUPPLIER_FINDER_URL,
} from "@/lib/emergency-contacts";

/**
 * A device-local directory of UK water providers. Numbers are shown to dial,
 * never called by the app. Only verified helplines carry a number; every other
 * provider links to its official site. Supply and sewerage can be different
 * companies, so the directory never guesses — it points at the official finder.
 */
export default function WaterProviders() {
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <p className="text-sm text-ink-soft">
          Your water <strong className="text-ink">supply</strong> and{" "}
          <strong className="text-ink">sewerage</strong> can be different
          companies, so this list doesn&rsquo;t guess which serves you. Check the
          official finder to confirm yours before calling.
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          <li>
            <a
              href={WATER_SUPPLIER_FINDER_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-action"
            >
              Find your supplier — water.org.uk
              <ExternalLink size={13} aria-hidden />
            </a>
          </li>
          <li>
            <a
              href={OFWAT_CONTACT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-action"
            >
              Ofwat water company contacts
              <ExternalLink size={13} aria-hidden />
            </a>
          </li>
        </ul>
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
                  {provider.phone ? (
                    <>
                      <a
                        href={`tel:${provider.phone.replace(/\s/g, "")}`}
                        className="tnum mt-0.5 block text-base font-semibold text-ink"
                      >
                        {provider.phone}
                      </a>
                      {provider.phoneLabel ? (
                        <span className="block text-xs text-ink-faint">
                          {provider.phoneLabel}
                        </span>
                      ) : null}
                    </>
                  ) : null}
                  <a
                    href={provider.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${provider.name} official website (opens in a new tab)`}
                    className="mt-0.5 inline-flex items-center gap-1 break-all text-xs text-action"
                  >
                    {provider.website}
                    <ExternalLink size={12} aria-hidden />
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      <p className="px-1 text-center text-xs text-ink-faint">
        Listed for reference only — Hearth never calls on your behalf. Numbers
        shown are the providers&rsquo; published helplines; confirm with the
        provider&rsquo;s own site before relying on one in an emergency.
      </p>
    </div>
  );
}
