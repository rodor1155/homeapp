import type { Metadata } from "next";
import { appTitle } from "@/lib/brand";
import { requireOnboarded } from "@/lib/household";
import AlertsClient from "./AlertsClient";

export const metadata: Metadata = {
  title: appTitle("Live alerts"),
  description:
    "Live UK weather, flood and emergency alerts plus a 48-hour forecast for your area — to help you get ready, calmly.",
};

export default async function AlertsPage() {
  const { household } = await requireOnboarded();

  return <AlertsClient householdName={household.name} />;
}
