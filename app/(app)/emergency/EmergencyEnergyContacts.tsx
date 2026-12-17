"use client";

import { ExternalLink, Flame, PlugZap } from "lucide-react";
import { Card } from "@/components/ui";
import {
  ENERGY_EMERGENCY_CONTACTS,
  POWER_CUT_GUIDANCE_URL,
  telDigits,
  type EnergyKind,
} from "@/lib/emergency-heat";

const KIND_LABEL: Record<EnergyKind, string> = {
  electricity: "Electricity",
  gas: "Gas",
};

/**
 * The verified GB vs NI emergency numbers for reporting a power cut or a gas
 * emergency, shown plainly and dialled with a single tap. The numbers are
 * always shown as text (so they survive a lost signal) and the app never calls
 * on the user's behalf. Source pages are linked only for verification.
 */
export default function EmergencyEnergyContacts({
  locale,
}: {
  locale: "UK" | "US";
}) {
  if (locale !== "UK") {
    return (
      <Card title="Emergency numbers">
        <p className="text-sm text-ink-soft">
          In an emergency, call your local utility&rsquo;s outage or emergency
          line. Keep the number written down where you can reach it.
        </p>
      </Card>
    );
  }

  return (
    <Card title="Emergency numbers">
      <p className="mb-3 text-sm text-ink-soft">
        Report a power cut or a gas emergency — tap to dial. These are free to
        call and shown here so they still work with no signal.
      </p>

      <div className="flex flex-col gap-4">
        {(["electricity", "gas"] as const).map((kind) => {
          const contacts = ENERGY_EMERGENCY_CONTACTS.filter(
            (c) => c.kind === kind,
          );
          return (
            <div key={kind}>
              <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-faint">
                <span aria-hidden>
                  {kind === "electricity" ? (
                    <PlugZap size={14} strokeWidth={2} />
                  ) : (
                    <Flame size={14} strokeWidth={2} />
                  )}
                </span>
                {KIND_LABEL[kind]}
              </p>
              <ul className="flex flex-col">
                {contacts.map((contact) => (
                  <li
                    key={contact.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0 flex-1 text-sm text-ink">
                      {contact.nation === "NI"
                        ? "Northern Ireland"
                        : "Great Britain"}
                    </span>
                    <a
                      href={`tel:${telDigits(contact.phone)}`}
                      className="tnum text-lg font-semibold text-ink underline decoration-ink-soft underline-offset-4"
                    >
                      {contact.phone}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="mt-3 border-t border-rule pt-3">
        <p className="text-xs text-ink-faint">
          Verified 17 December 2026. In a gas emergency, call, then leave the
          building and don&rsquo;t use switches or flames.
        </p>
        <ul className="mt-2 flex flex-col gap-1">
          {ENERGY_EMERGENCY_CONTACTS.map((contact) => (
            <li key={contact.id}>
              <a
                href={contact.source}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Source for ${contact.label} (opens in a new tab)`}
                className="inline-flex items-center gap-1 break-all text-xs text-action"
              >
                {contact.source}
                <ExternalLink size={12} aria-hidden />
              </a>
            </li>
          ))}
          <li>
            <a
              href={POWER_CUT_GUIDANCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Power cut guidance (opens in a new tab)"
              className="inline-flex items-center gap-1 break-all text-xs text-action"
            >
              {POWER_CUT_GUIDANCE_URL}
              <ExternalLink size={12} aria-hidden />
            </a>
          </li>
        </ul>
      </div>
    </Card>
  );
}
