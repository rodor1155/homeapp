import type { Metadata } from "next";
import { requireOnboarded } from "@/lib/household";
import { appTitle } from "@/lib/brand";
import EmergencyIncidentsClient from "./EmergencyIncidentsClient";

export const metadata: Metadata = {
  title: appTitle("Major incidents"),
  description:
    "A calm, source-backed look at significant worldwide hazards and disruptions, kept on this device.",
};

export default async function EmergencyIncidentsPage() {
  const { user, household } = await requireOnboarded();

  return (
    <EmergencyIncidentsClient
      householdId={household.id}
      userId={user.id}
      householdName={household.name}
    />
  );
}
