"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  submitKidHouseRequest,
  type KidAskState,
} from "@/app/actions/kid-ask-home";
import BottomSheet from "@/components/BottomSheet";
import { Button, Field } from "@/components/ui";
import { formatEventTime } from "@/lib/dates";
import {
  formatDateTimeLocalLondon,
  formatPounds,
  formatRequestWhen,
  kidFacingRequestStatus,
  KID_REQUEST_STATUS_LABEL,
  REQUEST_KIND_LABEL,
  type HouseRequest,
  type HouseRequestKind,
} from "@/lib/ask-home";
import type { KidViewAskHome } from "@/lib/kid-view";

function defaultLocalTodayEvening(): string {
  const now = new Date();
  const rounded = new Date(now);
  rounded.setMinutes(0, 0, 0);
  rounded.setHours(rounded.getHours() + 1);
  return formatDateTimeLocalLondon(rounded.toISOString());
}

function defaultBackBy(localStart: string): string {
  const iso = formatDateTimeLocalLondon(new Date().toISOString());
  if (!localStart) return iso;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(localStart);
  if (!m) return iso;
  const h = Number(m[2]);
  const nextH = Math.min(h + 3, 23);
  return `${m[1]}T${String(nextH).padStart(2, "0")}:${m[3]}`;
}

function KindPicker({
  onPick,
}: {
  onPick: (kind: HouseRequestKind) => void;
}) {
  const kinds: HouseRequestKind[] = ["go_out", "lift", "money"];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg text-ink-soft">What do you need to ask?</p>
      <ul className="flex flex-col gap-2">
        {kinds.map((kind) => (
          <li key={kind}>
            <button
              type="button"
              onClick={() => onPick(kind)}
              className="w-full rounded-lg border border-rule bg-paper-sunk px-4 py-4 text-left text-xl font-medium text-ink transition-colors hover:bg-paper-raised"
            >
              {REQUEST_KIND_LABEL[kind]}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AskForm({
  kind,
  token,
  onBack,
}: {
  kind: HouseRequestKind;
  token: string;
  onBack: () => void;
}) {
  const router = useRouter();
  const startDefault = useMemo(() => defaultLocalTodayEvening(), []);
  const [state, submit, pending] = useActionState<KidAskState, FormData>(
    submitKidHouseRequest,
    undefined
  );

  useEffect(() => {
    if (!state?.ok) return;
    router.refresh();
  }, [state?.ok, router]);

  if (state?.ok) {
    return (
      <p className="text-xl leading-relaxed text-ink">
        Asked. You&apos;ll see the answer here.
      </p>
    );
  }

  return (
    <form action={submit} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="kind" value={kind} />

      <button
        type="button"
        onClick={onBack}
        className="text-action self-start text-sm font-medium"
      >
        ← Choose something else
      </button>

      {kind === "go_out" ? (
        <>
          <Field label="Where or what are you doing?">
            <input
              name="summary"
              required
              className="field-input text-lg"
              placeholder="Cinema with friends"
              autoComplete="off"
            />
          </Field>
          <Field label="Heading out at">
            <input
              name="starts_at_local"
              type="datetime-local"
              required
              defaultValue={startDefault}
              className="field-input tnum text-lg"
            />
          </Field>
          <Field label="Back by">
            <input
              name="back_by_local"
              type="datetime-local"
              required
              defaultValue={defaultBackBy(startDefault)}
              className="field-input tnum text-lg"
            />
          </Field>
        </>
      ) : null}

      {kind === "lift" ? (
        <>
          <Field label="Where are you going?">
            <input
              name="summary"
              required
              className="field-input text-lg"
              placeholder="Football practice"
              autoComplete="off"
            />
          </Field>
          <Field label="Pickup time">
            <input
              name="starts_at_local"
              type="datetime-local"
              required
              defaultValue={startDefault}
              className="field-input tnum text-lg"
            />
          </Field>
          <Field label="Pickup from" hint="optional">
            <input
              name="where_to"
              className="field-input text-lg"
              placeholder="School gate"
              autoComplete="off"
            />
          </Field>
        </>
      ) : null}

      {kind === "money" ? (
        <>
          <input
            type="hidden"
            name="starts_at_local"
            value={formatDateTimeLocalLondon(new Date().toISOString())}
          />
          <input type="hidden" name="summary" value="Money" />
          <Field label="Amount">
            <input
              name="amount_pounds"
              inputMode="decimal"
              required
              className="field-input tnum text-lg"
              placeholder="10"
              autoComplete="off"
            />
          </Field>
          <Field label="What it’s for" hint="optional">
            <textarea
              name="note"
              rows={2}
              className="field-input min-h-[2.5rem] text-lg"
              placeholder="Cinema ticket"
            />
          </Field>
        </>
      ) : null}

      {state?.error ? (
        <p role="alert" className="text-base text-oxblood">
          {state.error}
        </p>
      ) : null}

      <Button type="submit" variant="accent" disabled={pending} className="text-lg">
        {pending ? "Sending…" : "Ask"}
      </Button>
    </form>
  );
}

function RequestStatusRow({
  row,
  locale,
}: {
  row: HouseRequest;
  locale: KidViewAskHome["locale"];
}) {
  const status = kidFacingRequestStatus(row);
  const statusLabel = KID_REQUEST_STATUS_LABEL[status];
  const when = formatRequestWhen(row, locale);

  return (
    <li className="rounded-lg bg-paper-sunk px-4 py-4">
      <p className="text-lg font-medium text-ink">
        {REQUEST_KIND_LABEL[row.kind]}
        <span className="font-normal text-ink-soft"> · {statusLabel}</span>
      </p>
      <p className="mt-1 text-base text-ink">{row.summary}</p>
      {row.kind !== "money" ? (
        <p className="mt-1 text-base text-ink-soft">{when}</p>
      ) : (
        row.amount_pence != null && (
          <p className="mt-1 text-base text-ink-soft">
            {formatPounds(row.amount_pence, locale)}
          </p>
        )
      )}
      {row.where_to ? (
        <p className="mt-1 text-base text-ink-soft">From {row.where_to}</p>
      ) : null}
      {row.note ? (
        <p className="mt-1 text-base text-ink-faint">{row.note}</p>
      ) : null}
      {status === "changed" && row.approved_back_by ? (
        <p className="mt-2 text-base text-ink">
          Back by {formatEventTime(row.approved_back_by, locale)}
        </p>
      ) : null}
      {row.decision_note ? (
        <p className="mt-2 text-base text-ink-soft">{row.decision_note}</p>
      ) : null}
    </li>
  );
}

export default function KidAskSection({
  token,
  askHome,
}: {
  token: string;
  askHome: KidViewAskHome;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pickedKind, setPickedKind] = useState<HouseRequestKind | null>(null);

  const closeSheet = () => {
    setSheetOpen(false);
    setPickedKind(null);
  };

  const balanceLine =
    askHome.balancePence != null
      ? formatPounds(askHome.balancePence, askHome.locale)
      : null;

  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-[2rem] font-semibold leading-tight text-ink">Ask</h2>
        <p className="text-lg text-ink-soft">
          Permission for going out, a lift, or money — they&apos;ll answer here.
        </p>
      </div>

      {balanceLine != null ? (
        <p className="text-base text-ink-faint">
          IOU balance:{" "}
          <span className="tnum font-medium text-ink">{balanceLine}</span>
        </p>
      ) : null}

      <Button
        type="button"
        variant="accent"
        className="text-lg"
        onClick={() => setSheetOpen(true)}
      >
        Ask
      </Button>

      {askHome.requestsFault ? (
        <p role="status" className="text-base text-oxblood">
          {askHome.requestsFault}
        </p>
      ) : askHome.requests.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {askHome.requests.map((row) => (
            <RequestStatusRow
              key={row.id}
              row={row}
              locale={askHome.locale}
            />
          ))}
        </ul>
      ) : (
        <p className="text-lg text-ink-soft">
          No asks yet — tap Ask when you need something.
        </p>
      )}

      <BottomSheet
        open={sheetOpen}
        onClose={closeSheet}
        title="Ask"
        subtitle="Your grown-ups will see this on their phone."
      >
        {pickedKind ? (
          <AskForm
            kind={pickedKind}
            token={token}
            onBack={() => setPickedKind(null)}
          />
        ) : (
          <KindPicker onPick={setPickedKind} />
        )}
      </BottomSheet>
    </section>
  );
}