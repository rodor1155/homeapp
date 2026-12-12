import { Card } from "@/components/ui";
import {
  balanceSentence,
  formatPounds,
  loadLedger,
  loadPendingRequests,
  loadRecentDecisions,
} from "@/lib/ask-home";
import { formatEventTime } from "@/lib/dates";
import { requireOnboarded, type Locale } from "@/lib/household";
import { appTitle } from "@/lib/brand";
import {
  PendingRequestsList,
  RecentDecisionsList,
} from "./RequestsPanel";

export const metadata = { title: appTitle("Requests") };

export default async function RequestsPage() {
  const { supabase, household } = await requireOnboarded();
  const locale: Locale = household.locale ?? "UK";

  const [pendingLoad, recentLoad, ledger] = await Promise.all([
    loadPendingRequests(supabase, household.id),
    loadRecentDecisions(supabase, household.id),
    loadLedger(supabase, household.id),
  ]);

  const fault =
    pendingLoad.fault ?? recentLoad.fault ?? ledger.fault ?? null;

  const owesAnyone = ledger.balances.some((b) => b.balancePence !== 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <h1 className="text-2xl">Requests</h1>
        <p className="mt-0.5 text-sm text-ink-soft">
          Permission slips from the household — go out, lifts, and the odd tenner.
          No payment buttons here; the IOU line is just for keeping track.
        </p>
      </div>

      {fault ? (
        <p role="status" className="px-1 text-sm text-oxblood">
          {fault}
        </p>
      ) : null}

      <Card title="Waiting on you">
        <PendingRequestsList requests={pendingLoad.items} locale={locale} />
      </Card>

      <Card title="Recently decided">
        <RecentDecisionsList requests={recentLoad.items} locale={locale} />
      </Card>

      <Card title="IOU">
        {!owesAnyone && ledger.recentEntries.length === 0 ? (
          <p className="text-sm text-ink-faint">
            Nobody owes the jar anything yet. Approved money requests add a line
            here — settle up in the real world.
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <ul className="divide-y divide-rule">
              {ledger.balances.map((row) => (
                <li key={row.personId} className="py-3 first:pt-0 last:pb-0">
                  <p className="text-sm text-ink">
                    {balanceSentence(row.personName, row.balancePence, locale)}
                  </p>
                </li>
              ))}
            </ul>
            {ledger.recentEntries.length > 0 ? (
              <div className="border-t border-rule pt-3">
                <p className="mb-2 text-xs font-medium text-ink-faint">
                  Recent entries
                </p>
                <ul className="divide-y divide-rule">
                  {ledger.recentEntries.map((entry) => (
                    <li
                      key={entry.id}
                      className="py-2 first:pt-0 last:pb-0 text-sm text-ink-soft"
                    >
                      <span className="text-ink">{entry.personName}</span>
                      {" · "}
                      {formatPounds(entry.amountPence, locale)}
                      {entry.note ? ` · ${entry.note}` : ""}
                      <span className="block text-xs text-ink-faint">
                        {formatEventTime(entry.createdAt, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}