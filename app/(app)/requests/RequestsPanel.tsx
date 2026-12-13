"use client";

import { useActionState } from "react";
import {
  approveHouseRequest,
  approveHouseRequestWithTerms,
  declineHouseRequest,
  type AskHomeState,
} from "@/app/actions/ask-home";
import { Button, Field } from "@/components/ui";
import { formatEventTime } from "@/lib/dates";
import {
  formatDateTimeLocalLondon,
  formatPounds,
  formatRequestWhen,
  personNameFromRequest,
  REQUEST_KIND_LABEL,
  type HouseRequest,
} from "@/lib/ask-home";
import type { Locale } from "@/lib/household";

function PendingRow({
  row,
  locale,
}: {
  row: HouseRequest;
  locale: Locale;
}) {
  const name = personNameFromRequest(row);
  const kindLabel = REQUEST_KIND_LABEL[row.kind];
  const when = formatRequestWhen(row, locale);
  const backBy =
    row.back_by != null ? formatEventTime(row.back_by, locale) : null;

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-base font-semibold text-ink">
          {name}
          <span className="font-normal text-ink-soft"> · {kindLabel}</span>
        </p>
        <p className="mt-0.5 text-sm text-ink">{row.summary}</p>
        <p className="mt-1 text-sm text-ink-soft">{when}</p>
        {backBy ? (
          <p className="text-sm text-ink-soft">Back by {backBy}</p>
        ) : null}
        {row.kind === "money" && row.amount_pence != null ? (
          <p className="mt-1 text-sm font-medium text-ink">
            {formatPounds(row.amount_pence, locale)}
          </p>
        ) : null}
        {row.note ? (
          <p className="mt-1 text-sm text-ink-faint">{row.note}</p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <ApproveForm requestId={row.id} />
        <DeclineForm requestId={row.id} />
        <ChangeTermsForm row={row} locale={locale} />
      </div>
    </li>
  );
}

function ApproveForm({ requestId }: { requestId: string }) {
  const [state, submit, pending] = useActionState<AskHomeState, FormData>(
    approveHouseRequest,
    undefined
  );
  return (
    <form action={submit} className="inline">
      <input type="hidden" name="request_id" value={requestId} />
      <Button type="submit" variant="accent" disabled={pending}>
        Approve
      </Button>
      {state?.error ? (
        <p className="mt-1 w-full text-sm text-oxblood">{state.error}</p>
      ) : null}
    </form>
  );
}

function DeclineForm({ requestId }: { requestId: string }) {
  const [state, submit, pending] = useActionState<AskHomeState, FormData>(
    declineHouseRequest,
    undefined
  );
  return (
    <form action={submit} className="inline">
      <input type="hidden" name="request_id" value={requestId} />
      <Button type="submit" variant="quiet" disabled={pending}>
        Decline
      </Button>
      {state?.error ? (
        <p className="mt-1 w-full text-sm text-oxblood">{state.error}</p>
      ) : null}
    </form>
  );
}

function ChangeTermsForm({
  row,
  locale,
}: {
  row: HouseRequest;
  locale: Locale;
}) {
  const defaultBack =
    row.back_by != null
      ? formatDateTimeLocalLondon(row.back_by)
      : formatDateTimeLocalLondon(row.starts_at);

  const [state, submit, pending] = useActionState<AskHomeState, FormData>(
    approveHouseRequestWithTerms,
    undefined
  );

  return (
    <details className="w-full min-w-[12rem]">
      <summary className="text-action cursor-pointer text-sm font-medium">
        Change
      </summary>
      <form action={submit} className="mt-3 flex flex-col gap-3 rounded-md border border-rule bg-paper-sunk p-3">
        <input type="hidden" name="request_id" value={row.id} />
        <Field label="Back by" note="Approves with this back-by time.">
          <input
            name="approved_back_by"
            type="datetime-local"
            required
            defaultValue={defaultBack}
            className="field-input tnum"
          />
        </Field>
        <Field label="Note for them" hint="optional">
          <textarea
            name="decision_note"
            rows={2}
            className="field-input min-h-[2.5rem]"
            placeholder="Be home by then — text if you’re running late."
          />
        </Field>
        <Button type="submit" variant="solid" disabled={pending}>
          Approve with these terms
        </Button>
        {state?.error ? (
          <p className="text-sm text-oxblood">{state.error}</p>
        ) : null}
      </form>
    </details>
  );
}

export function PendingRequestsList({
  requests,
  locale,
}: {
  requests: HouseRequest[];
  locale: Locale;
}) {
  if (requests.length === 0) {
    return (
      <p className="text-sm text-ink-faint">
        Nothing waiting on you. When someone asks to go out, get a lift, or
        borrow money, it lands here.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-rule">
      {requests.map((row) => (
        <PendingRow key={row.id} row={row} locale={locale} />
      ))}
    </ul>
  );
}

export function RecentDecisionsList({
  requests,
  locale,
}: {
  requests: HouseRequest[];
  locale: Locale;
}) {
  if (requests.length === 0) {
    return (
      <p className="text-sm text-ink-faint">
        No decisions yet — approve or decline above and the last few will show
        here.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-rule">
      {requests.map((row) => {
        const decided =
          row.decided_at != null
            ? formatEventTime(row.decided_at, locale)
            : "";
        const statusLabel =
          row.status === "approved" ? "Approved" : "Declined";
        return (
          <li
            key={row.id}
            className="flex flex-col gap-0.5 py-3 first:pt-0 last:pb-0"
          >
            <p className="text-sm font-medium text-ink">
              {personNameFromRequest(row)} ·{" "}
              {REQUEST_KIND_LABEL[row.kind]} · {statusLabel}
            </p>
            <p className="text-sm text-ink-soft">{row.summary}</p>
            {row.status === "approved" &&
            (row.kind === "lift" || row.kind === "go_out") ? (
              <p className="text-sm text-ink-soft">
                {formatRequestWhen(row, locale)}
              </p>
            ) : null}
            {decided ? (
              <p className="text-xs text-ink-faint">{decided}</p>
            ) : null}
            {row.decision_note ? (
              <p className="text-xs text-ink-faint">{row.decision_note}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}