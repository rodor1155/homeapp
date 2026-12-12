import type { ReactNode } from "react";
import Link from "next/link";
import {
  Backpack,
  CalendarDays,
  FileText,
  MapPin,
  MessageCircleQuestion,
  Repeat,
  UtensilsCrossed,
} from "lucide-react";
import { requireOnboarded } from "@/lib/household";
import { loadHubData } from "@/lib/hub-data";
import { appTitle } from "@/lib/brand";
import { WHOS_WHERE_ENABLED } from "@/lib/whos-where";

export const metadata = {
  title: appTitle("Hub"),
  description: "Kitchen display — today, meals, and what's coming up.",
};

export default async function HubPage() {
  const { household } = await requireOnboarded();
  const locale = household.locale ?? "UK";
  const data = await loadHubData(household.id, locale);

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-5 lg:gap-6">
      {data.showAskHomeStrip && data.askHome ? (
        <HubAskHomeStrip askHome={data.askHome} />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3 lg:gap-6">
      <HubColumn title="Today" icon={CalendarDays} href="/calendar">
        {data.loadFault ? <HubFault message={data.loadFault} /> : null}
        {data.today.length === 0 && !data.loadFault ? (
          <HubEmpty
            message="A quiet day — add a routine on Family and today's beats will show here."
          />
        ) : (
          <ul className="divide-y divide-dashed divide-rule">
            {data.today.map((row) => (
              <HubTodayRow key={row.key} row={row} />
            ))}
          </ul>
        )}
      </HubColumn>

      <div className="flex flex-col gap-5 lg:gap-6">
        {WHOS_WHERE_ENABLED ? (
          <HubColumn
            title="Who's where"
            icon={MapPin}
            href="/dashboard"
            compact
          >
            {data.whosWhere.length === 0 ? (
              <HubEmpty
                message="Add the family on Family and you'll see who's home, at school, or out."
              />
            ) : (
              <ul className="divide-y divide-rule">
                {data.whosWhere.map((row) => (
                  <li
                    key={row.personId}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <span className="text-xl font-medium text-ink">{row.name}</span>
                    <span className="truncate text-xl text-sage">{row.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </HubColumn>
        ) : null}

        <HubColumn title="Meals" icon={UtensilsCrossed} href="/family" compact>
          <ul className="divide-y divide-rule">
            {data.meals.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <span className="flex items-center gap-2 text-xl font-medium text-ink">
                  <CalendarDays
                    size={18}
                    strokeWidth={1.8}
                    className="shrink-0 text-sage"
                    aria-hidden
                  />
                  {row.label}
                </span>
                <span className="truncate text-xl text-sage">{row.title}</span>
              </li>
            ))}
          </ul>
        </HubColumn>
      </div>

      <HubColumn title="Coming up" icon={CalendarDays} href="/calendar">
        {data.comingUp.length === 0 ? (
          <HubEmpty
            message="Birthdays and term dates land here once you've added people and schools."
          />
        ) : (
          <ul className="divide-y divide-dashed divide-rule">
            {data.comingUp.map((row) => (
              <HubComingUpRow key={row.key} row={row} />
            ))}
          </ul>
        )}
      </HubColumn>
      </div>
    </div>
  );
}

function HubAskHomeStrip({
  askHome,
}: {
  askHome: {
    pendingCount: number;
    outNow: { name: string; detail: string }[];
    liftsTonight: { name: string; detail: string }[];
  };
}) {
  return (
    <section className="card p-4 sm:p-5">
      <Link
        href="/requests"
        className="mb-3 flex items-center gap-2 text-sage transition-opacity hover:opacity-80"
      >
        <MessageCircleQuestion size={22} strokeWidth={1.8} aria-hidden />
        <h2 className="text-2xl font-semibold text-ink">Ask Home</h2>
        {askHome.pendingCount > 0 ? (
          <span className="tnum ml-auto rounded-full bg-amber/20 px-2.5 py-0.5 text-sm font-medium text-accent-text">
            {askHome.pendingCount} waiting
          </span>
        ) : null}
      </Link>
      <div className="grid gap-4 sm:grid-cols-3">
        <HubAskHomeBlock title="Out now">
          {askHome.outNow.length === 0 ? (
            <HubEmpty message="Nobody marked out just now." />
          ) : (
            <ul className="divide-y divide-rule">
              {askHome.outNow.map((row) => (
                <li
                  key={`${row.name}-${row.detail}`}
                  className="py-2 first:pt-0 last:pb-0 text-lg"
                >
                  <span className="font-medium text-ink">{row.name}</span>
                  <span className="block truncate text-sage">{row.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </HubAskHomeBlock>
        <HubAskHomeBlock title="Lifts tonight">
          {askHome.liftsTonight.length === 0 ? (
            <HubEmpty message="No lifts left on the board for tonight." />
          ) : (
            <ul className="divide-y divide-rule">
              {askHome.liftsTonight.map((row) => (
                <li
                  key={`${row.name}-${row.detail}`}
                  className="py-2 first:pt-0 last:pb-0 text-lg"
                >
                  <span className="font-medium text-ink">{row.name}</span>
                  <span className="block truncate text-sage">{row.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </HubAskHomeBlock>
        <HubAskHomeBlock title="Your desk">
          <p className="text-lg text-ink">
            {askHome.pendingCount === 0
              ? "No requests need a decision right now."
              : askHome.pendingCount === 1
                ? "One request needs an adult."
                : `${askHome.pendingCount} requests need an adult.`}
          </p>
          <Link href="/requests" className="text-action mt-2 inline-block text-sm">
            Open requests
          </Link>
        </HubAskHomeBlock>
      </div>
    </section>
  );
}

function HubAskHomeBlock({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium text-ink-faint">{title}</h3>
      {children}
    </div>
  );
}

function HubColumn({
  title,
  icon: Icon,
  href,
  children,
  compact = false,
}: {
  title: string;
  icon: typeof CalendarDays;
  href: string;
  children: ReactNode;
  compact?: boolean;
}) {
  return (
    <section className={`card flex flex-col ${compact ? "p-4 sm:p-5" : "p-5 sm:p-6"}`}>
      <Link
        href={href}
        className="mb-4 flex items-center gap-2 text-sage transition-opacity hover:opacity-80"
      >
        <Icon size={22} strokeWidth={1.8} aria-hidden />
        <h2 className="text-2xl font-semibold text-ink">{title}</h2>
      </Link>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function HubTodayRow({
  row,
}: {
  row: { key: string; title: string; note: string; href: string };
}) {
  const isKit = /kit|ingredients|pe/i.test(row.title);
  const Icon = isKit ? Backpack : row.title === "Dinner" ? UtensilsCrossed : Repeat;

  return (
    <li>
      <Link
        href={row.href}
        className="flex items-center gap-4 py-4 transition-opacity hover:opacity-80"
      >
        <span
          aria-hidden
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy-tint text-ink"
        >
          <Icon size={22} strokeWidth={1.8} />
        </span>
        <span className="min-w-0">
          <span className="block text-xl font-semibold text-ink">{row.title}</span>
          <span className="block truncate text-xl text-sage">{row.note}</span>
        </span>
      </Link>
    </li>
  );
}

function HubComingUpRow({
  row,
}: {
  row: { key: string; title: string; note: string; href: string };
}) {
  const isDoc = row.href === "/documents";
  const Icon = isDoc ? FileText : CalendarDays;

  return (
    <li>
      <Link
        href={row.href}
        className="flex items-center gap-4 py-4 transition-opacity hover:opacity-80"
      >
        <span
          aria-hidden
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-navy-tint text-ink"
        >
          <Icon size={22} strokeWidth={1.8} />
        </span>
        <span className="min-w-0">
          <span className="block text-xl font-semibold text-ink">{row.title}</span>
          <span className="block truncate text-xl text-sage">{row.note}</span>
        </span>
      </Link>
    </li>
  );
}

function HubEmpty({ message }: { message: string }) {
  return (
    <p className="text-base leading-relaxed text-ink-soft sm:text-lg">
      {message}
    </p>
  );
}

function HubFault({ message }: { message: string }) {
  return (
    <p role="status" className="mb-3 text-lg text-oxblood">
      {message}
    </p>
  );
}
