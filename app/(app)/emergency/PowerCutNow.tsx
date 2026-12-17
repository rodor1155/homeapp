"use client";

import { useEffect, useRef } from "react";
import { PlugZap, X } from "lucide-react";
import { powerCutStages, type LocaleLabel } from "@/lib/emergency-plan-export";
import { ENERGY_EMERGENCY_CONTACTS, telDigits } from "@/lib/emergency-heat";

/**
 * The "Power cut now" view — a deliberate, high-contrast, low-distraction
 * full-screen sheet. One tap from the plan or Home, three grouped stages
 * (first hour / first day / three days), nothing else to look at.
 */
export default function PowerCutNow({
  locale,
  onClose,
}: {
  locale: LocaleLabel;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const stages = powerCutStages(locale);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Power cut now"
      className="fixed inset-0 z-50 overflow-y-auto bg-pcnow-bg text-pcnow-text"
    >
      <div
        className="mx-auto w-full max-w-[32rem] px-5"
        style={{
          paddingTop: "calc(env(safe-area-inset-top) + 1.5rem)",
          paddingBottom: "calc(env(safe-area-inset-bottom) + 3rem)",
        }}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-pill border border-pcnow-border bg-pcnow-bg-raised"
            >
              <PlugZap size={22} strokeWidth={2} />
            </span>
            <div>
              <h1 className="text-2xl text-pcnow-text">Power cut now</h1>
              <p className="text-sm text-pcnow-text-muted">
                Take it slow — you have time.
              </p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Back to your plan"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-pill border border-pcnow-border bg-pcnow-bg-raised text-pcnow-text transition-colors hover:bg-pcnow-bg"
          >
            <X size={22} strokeWidth={2} aria-hidden />
          </button>
        </header>

        <div className="mt-6 flex flex-col gap-4">
          {stages.map((stage, index) => (
            <section
              key={stage.key}
              className="rounded-[14px] border border-pcnow-border bg-pcnow-bg-raised p-4"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-pcnow-accent">
                {index + 1} · {stage.title}
              </p>
              <p className="mt-0.5 text-sm text-pcnow-text-muted">
                {stage.subtitle}
              </p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {stage.items.map((item) => (
                  <li key={item} className="flex gap-2.5 text-[0.9375rem] leading-snug">
                    <span
                      aria-hidden
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-pcnow-accent"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {locale === "UK" ? (
          <section className="mt-4 rounded-[14px] border border-pcnow-border bg-pcnow-bg-raised p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-pcnow-accent">
              Emergency numbers
            </p>
            <ul className="mt-3 flex flex-col gap-3">
              {ENERGY_EMERGENCY_CONTACTS.map((contact) => (
                <li
                  key={contact.id}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="min-w-0 flex-1 text-sm text-pcnow-text-muted">
                    {contact.label}
                  </span>
                  <a
                    href={`tel:${telDigits(contact.phone)}`}
                    className="tnum shrink-0 text-lg font-semibold text-pcnow-text underline decoration-pcnow-accent underline-offset-4"
                  >
                    {contact.phone}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <button
          type="button"
          onClick={onClose}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-pill bg-pcnow-accent px-5 py-3 text-base font-semibold text-pcnow-accent-ink"
        >
          Back to my plan
        </button>

        <p className="mt-5 text-center text-xs leading-relaxed text-pcnow-text-muted">
          In an emergency, {locale === "UK" ? "call 999" : "call your local emergency number"}.
          This is guidance to help you prepare, not a substitute for the emergency services.
        </p>
      </div>
    </div>
  );
}
