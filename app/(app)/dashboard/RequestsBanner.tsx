import Link from "next/link";
import { loadPendingRequests } from "@/lib/ask-home";
import { createClient } from "@/lib/supabase-server";

export default async function RequestsBanner({
  householdId,
  variant = "paper",
}: {
  householdId: string;
  variant?: "paper" | "evening";
}) {
  const supabase = await createClient();
  const { items, fault } = await loadPendingRequests(supabase, householdId);
  if (fault || items.length === 0) return null;

  const label =
    items.length === 1
      ? "One request is waiting on you"
      : `${items.length} requests are waiting on you`;

  if (variant === "evening") {
    return (
      <div className="evening-glass rounded-[var(--radius-lg)] p-3.5 text-map-text">
        <h2 className="text-sm font-semibold">{label}</h2>
        <p className="mt-1 text-xs text-map-text-muted">
          Go out, a lift, or money — tap to approve or decline.
        </p>
        <Link
          href="/requests"
          className="evening-file-pill evening-glass mt-3 inline-flex bg-amber/15 text-amber"
        >
          Open requests
        </Link>
      </div>
    );
  }

  return (
    <div className="card card-accent p-4">
      <h2 className="text-base font-semibold text-ink">{label}</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Someone in the household asked permission — you can answer in a tap.
      </p>
      <Link href="/requests" className="btn mt-4">
        Open requests
      </Link>
    </div>
  );
}