"use client";

import { Analytics } from "@vercel/analytics/next";
import { hearthAnalyticsBeforeSend } from "@/lib/analytics-before-send";

export default function HearthAnalytics() {
  return <Analytics beforeSend={hearthAnalyticsBeforeSend} />;
}