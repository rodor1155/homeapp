import type { Metadata } from "next";
import { requireOnboarded, type Locale } from "@/lib/household";
import { appTitle } from "@/lib/brand";
import EmergencyPlanClient from "./EmergencyPlanClient";

export const metadata: Metadata = {
  title: appTitle("Emergency plan"),
  description:
    "A household preparedness hub for power cuts and outages — supplies, a food plan, an outage simulator and a power-cut checklist, kept on your device.",
};

function first(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export default async function EmergencyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { user, household } = await requireOnboarded();
  const locale: Locale = household.locale ?? "UK";

  return (
    <EmergencyPlanClient
      householdId={household.id}
      userId={user.id}
      householdName={household.name}
      locale={locale}
      openPowerCutNow={first(params.now) === "1"}
    />
  );
}
