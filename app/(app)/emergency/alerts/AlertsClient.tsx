"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  MapPin,
  RefreshCw,
  Siren,
  Snowflake,
  Sun,
  Thermometer,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { Card, Field } from "@/components/ui";
import { usePaywall } from "@/components/PlanProvider";
import { changedSince, buildSnapshot, type SnapshotMap } from "@/lib/emergency-alerts/change-detection";
import { formatUkDayClock, forecastClock, forecastDayLabel } from "@/lib/emergency-alerts/format";
import {
  summariseForecast,
  weatherKind,
  weatherKindLabel,
  type WeatherKind,
} from "@/lib/emergency-alerts/forecast-display";
import { UK_LOCATIONS } from "@/lib/emergency-alerts/locations";
import type {
  AlertItem,
  AlertSeverity,
  AlertsPayload,
  ForecastResult,
  GridFrequencyMetric,
  SourceId,
  SourceResult,
  SourceStatus,
} from "@/lib/emergency-alerts/types";

type Props = {
  householdName: string;
};

const STORAGE_AREA_KEY = "hearth.emergency-alerts.area.v1";

const STATUS_LABEL: Record<SourceStatus, string> = {
  active: "Active",
  clear: "Clear",
  info: "Live",
  outdated: "Outdated",
  unconfigured: "Not set up",
  unavailable: "Couldn't check",
};

const STATUS_STYLE: Record<SourceStatus, string> = {
  active: "text-oxblood bg-oxblood-tint",
  clear: "text-sage bg-sage-tint",
  info: "text-sky bg-sky-tint",
  outdated: "text-ochre bg-ochre-tint",
  unconfigured: "text-ochre bg-ochre-tint",
  unavailable: "text-ink-soft bg-navy-tint",
};

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  severe: "Severe",
  warning: "Warning",
  alert: "Alert",
  info: "Info",
};

const SEVERITY_STYLE: Record<AlertSeverity, string> = {
  severe: "text-oxblood bg-oxblood-tint",
  warning: "text-ochre bg-ochre-tint",
  alert: "text-sky bg-sky-tint",
  info: "text-ink-soft bg-navy-tint",
};

const SOURCE_ICON: Record<SourceId, LucideIcon> = {
  "met-office": Wind,
  "flood-england": Waves,
  "flood-nearby": Waves,
  "flood-wales": Waves,
  "flood-scotland": Waves,
  "flood-ni": Waves,
  "govuk-alerts": Siren,
  "health-heat": Thermometer,
  "health-cold": Snowflake,
  "grid-frequency": Activity,
};

const WEATHER_ICON: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  thunder: CloudLightning,
  unknown: Cloud,
};

function readStoredArea(): string {
  try {
    const value = window.localStorage.getItem(STORAGE_AREA_KEY);
    if (value && UK_LOCATIONS.some((loc) => loc.id === value)) return value;
  } catch {
    // Storage unavailable — fall through to the default.
  }
  return UK_LOCATIONS[0].id;
}

function readSnapshot(areaId: string): SnapshotMap {
  try {
    const raw = window.localStorage.getItem(`hearth.emergency-alerts.snapshot.v1.${areaId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SnapshotMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeSnapshot(areaId: string, snapshot: SnapshotMap): void {
  try {
    window.localStorage.setItem(
      `hearth.emergency-alerts.snapshot.v1.${areaId}`,
      JSON.stringify(snapshot),
    );
  } catch {
    // Storage unavailable — the diff just won't persist.
  }
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

function SourceStatusBadge({ status }: { status: SourceStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[status]}`}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {STATUS_LABEL[status]}
    </span>
  );
}

function SeverityTag({ severity }: { severity: AlertSeverity }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-pill px-2 py-0.5 text-[0.6875rem] font-semibold ${SEVERITY_STYLE[severity]}`}
    >
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

function AlertRow({ item }: { item: AlertItem }) {
  return (
    <li className="flex flex-col gap-1 border-t border-rule px-1 py-3 first:border-t-0">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-ink">{item.headline}</p>
        {item.isTest ? (
          <span className="inline-flex shrink-0 items-center rounded-pill bg-navy-tint px-2 py-0.5 text-[0.6875rem] font-semibold text-ink-soft">
            Test
          </span>
        ) : (
          <SeverityTag severity={item.severity} />
        )}
      </div>
      {item.area ? <p className="text-xs text-ink-soft">{item.area}</p> : null}
      {item.detail ? <p className="text-xs text-ink-faint">{item.detail}</p> : null}
      {item.issuedAt ? (
        <p className="text-xs text-ink-faint">Issued {formatUkDayClock(item.issuedAt)}</p>
      ) : null}
      {item.link ? (
        <a
          href={item.link}
          target="_blank"
          rel="noopener noreferrer"
          className="text-action text-xs"
        >
          Read the full alert
        </a>
      ) : null}
    </li>
  );
}

function GridFrequencyMetricCard({ metric }: { metric: GridFrequencyMetric }) {
  const bars = metric.history.slice(-18);
  const span = metric.maxHz - metric.minHz || 0.001;

  return (
    <div
      className="mt-3 rounded-lg bg-paper-sunk px-3 py-2.5"
      role="group"
      aria-label="National grid frequency"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-ink-soft">National grid frequency</span>
        <span className="text-base font-semibold tnum text-ink">
          {metric.currentHz.toFixed(3)} Hz
        </span>
      </div>
      <p className="mt-0.5 text-xs text-ink-faint">
        at {formatUkDayClock(metric.observedAt)} · last 30 minutes range{" "}
        <span className="tnum">
          {metric.minHz.toFixed(3)}–{metric.maxHz.toFixed(3)} Hz
        </span>
      </p>
      <div
        className="mt-2 flex h-8 items-end gap-[2px]"
        aria-hidden
        title="Grid frequency trend over the last 30 minutes"
      >
        {bars.map((reading) => {
          const heightPct = 8 + ((reading.frequencyHz - metric.minHz) / span) * 92;
          return (
            <span
              key={reading.time}
              className="flex-1 rounded-sm bg-sky-tint"
              style={{ height: `${heightPct.toFixed(1)}%` }}
            />
          );
        })}
      </div>
    </div>
  );
}

function SourceCard({
  source,
  changedAt,
}: {
  source: SourceResult;
  changedAt?: string;
}) {
  const Icon = SOURCE_ICON[source.id];
  const showFallback =
    source.status === "unavailable" ||
    source.status === "unconfigured" ||
    source.status === "outdated";

  return (
    <Card>
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-navy text-paper-raised"
        >
          <Icon size={20} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base">{source.label}</h2>
            <SourceStatusBadge status={source.status} />
          </div>
          <p className="text-xs text-ink-faint">
            {source.provider} · checked {formatUkDayClock(source.fetchedAt)}
            {changedAt ? ` · changed (was ${formatUkDayClock(changedAt)})` : ""}
          </p>
        </div>
      </div>

      {source.message ? (
        <p className="mt-3 rounded-lg bg-paper-sunk px-3 py-2 text-sm text-ink-soft" role="status">
          {source.message}
        </p>
      ) : null}

      {source.metric ? <GridFrequencyMetricCard metric={source.metric} /> : null}

      {source.items.length > 0 ? (
        <ul className="mt-2 flex flex-col">
          {source.items.map((item) => (
            <AlertRow key={item.id} item={item} />
          ))}
        </ul>
      ) : null}

      {showFallback && source.fallbackUrl ? (
        <a
          href={source.fallbackUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-quiet mt-3 w-full"
        >
          Open the official service
        </a>
      ) : null}

      {source.attributionNote ? (
        <p className="mt-3 text-xs text-ink-faint">
          {source.attributionNote}{" "}
          <a
            href={source.attributionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-action"
          >
            Licence
          </a>
        </p>
      ) : null}
    </Card>
  );
}

function ForecastCard({ forecast }: { forecast: ForecastResult | null }) {
  if (!forecast) return null;

  const Icon = forecast.status === "ok" ? CloudSun : Cloud;

  if (forecast.status !== "ok") {
    return (
      <Card title="48-hour forecast">
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-pill bg-navy-tint text-ink-soft">
            <Icon size={20} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink-soft" role="status">
              {forecast.note}
            </p>
            {forecast.fallbackUrl ? (
              <a
                href={forecast.fallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-quiet mt-3 w-full"
              >
                Open the Met Office forecast
              </a>
            ) : null}
          </div>
        </div>
      </Card>
    );
  }

  const days = summariseForecast(forecast.hours);

  return (
    <Card title={`48-hour forecast · ${forecast.locationLabel}`}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:grid sm:grid-cols-2">
          {days.map((day) => {
            const DayIcon = WEATHER_ICON[day.kind];
            return (
              <div key={day.day} className="rounded-lg bg-paper-sunk px-3 py-2.5">
                <p className="text-sm font-semibold text-ink">{forecastDayLabel(day.day)}</p>
                <div className="mt-1 flex items-center gap-2 text-sm text-ink-soft">
                  <DayIcon size={18} strokeWidth={2} aria-hidden />
                  <span>{weatherKindLabel(day.kind)}</span>
                </div>
                <p className="mt-1 text-xs text-ink-faint">
                  {day.minC !== null && day.maxC !== null
                    ? `${Math.round(day.minC)}° to ${Math.round(day.maxC)}°C`
                    : ""}
                  {day.maxRainProbability !== null && day.maxRainProbability > 0
                    ? ` · rain up to ${day.maxRainProbability}%`
                    : ""}
                  {day.maxWindGustKmh !== null && day.maxWindGustKmh > 0
                    ? ` · gusts up to ${Math.round(day.maxWindGustKmh)} km/h`
                    : ""}
                </p>
              </div>
            );
          })}
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1" role="list" aria-label="Hourly forecast">
          {forecast.hours.map((hour) => {
            const Icon = WEATHER_ICON[weatherKind(hour.weatherCode)];
            return (
              <div
                key={hour.time}
                role="listitem"
                className="flex w-[3.25rem] shrink-0 flex-col items-center gap-0.5 rounded-lg border border-rule px-1 py-2"
              >
                <span className="text-[0.6875rem] text-ink-faint tnum">{forecastClock(hour.time)}</span>
                <Icon size={17} strokeWidth={1.8} aria-hidden />
                <span className="text-xs font-semibold text-ink tnum">
                  {hour.temperatureC !== null ? `${Math.round(hour.temperatureC)}°` : "—"}
                </span>
                <span className="text-[0.625rem] text-ink-faint tnum">
                  {hour.precipitationProbability !== null && hour.precipitationProbability > 0
                    ? `${hour.precipitationProbability}%`
                    : "·"}
                </span>
              </div>
            );
          })}
        </div>

        <p className="text-xs text-ink-faint">
          {forecast.note} Checked {formatUkDayClock(forecast.fetchedAt)}.{" "}
          <a
            href={forecast.attributionUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-action"
          >
            Attribution
          </a>
          .
        </p>
      </div>
    </Card>
  );
}

/* Immediate safety guidance and official links are kept in every state —
   including when the paid tools are locked — so no one is ever left without
   the emergency services. */
function OfficialServicesCard() {
  return (
    <Card title="Official services" tone="accent">
      <p className="text-sm text-ink-soft">
        If someone is in danger, call <strong className="text-ink">999</strong> now.
        This page is for getting ready, not a substitute for the emergency services.
      </p>
      <ul className="mt-2 flex flex-col gap-1 text-sm text-ink-soft">
        <li>Power cut — call <strong className="tnum text-ink">105</strong>.</li>
        <li>Health advice — call <strong className="tnum text-ink">111</strong>.</li>
        <li>
          Flooding —{" "}
          <a
            href="https://check-for-flooding.service.gov.uk/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-action"
          >
            check-for-flooding.service.gov.uk
          </a>
          .
        </li>
      </ul>
    </Card>
  );
}

function UpgradeCard({ onSeePlans }: { onSeePlans: () => void }) {
  return (
    <Card>
      <div className="empty-state">
        <Siren size={22} strokeWidth={1.8} className="text-ink-soft" aria-hidden />
        <p className="empty-state-title">Live alerts are part of Hearth Household</p>
        <p className="empty-state-body">
          Live weather, flood and emergency alerts plus the 48-hour forecast
          need a Hearth Household subscription.
        </p>
        <button type="button" className="btn mt-2" onClick={onSeePlans}>
          See plans
        </button>
        <p className="margin-note mt-2">
          You can also manage or restore your subscription in Settings.
        </p>
      </div>
    </Card>
  );
}

export default function AlertsClient({ householdName }: Props) {
  const [areaId, setAreaId] = useState<string>("london");
  const [payload, setPayload] = useState<AlertsPayload | null>(null);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [changed, setChanged] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const areaReady = useRef(false);
  const openPaywall = usePaywall();

  const areaLabel = useMemo(
    () => UK_LOCATIONS.find((loc) => loc.id === areaId)?.label ?? "",
    [areaId],
  );

  const load = useCallback(async (id: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setBlocked(false);

    try {
      const [alerts, nextForecast] = await Promise.all([
        fetchJson<AlertsPayload>(`/api/emergency/alerts?area=${encodeURIComponent(id)}`, controller.signal),
        fetchJson<ForecastResult>(`/api/emergency/alerts/forecast?area=${encodeURIComponent(id)}`, controller.signal),
      ]);

      if (controller.signal.aborted) return;

      const next = buildSnapshot(alerts, nextForecast);
      const previous = readSnapshot(id);
      setChanged(changedSince(previous, next));
      writeSnapshot(id, next);

      setPayload(alerts);
      setForecast(nextForecast);
      setLoading(false);
    } catch (err) {
      if (controller.signal.aborted) return;
      // The paid gate: neither feed is fetched for a household without an
      // active paid/trial subscription, so both endpoints answer 402 together.
      if ((err as Error)?.message === "HTTP 402") {
        setPayload(null);
        setForecast(null);
        setBlocked(true);
        setLoading(false);
        return;
      }
      setError(
        (err as Error)?.message === "HTTP 429"
          ? "We've hit the refresh limit — give it a minute and try again."
          : "We couldn't load alerts just now. Check your connection and try again.",
      );
      setLoading(false);
    }
  }, []);

  // Choose the saved area once, after hydration, then load it.
  useEffect(() => {
    if (areaReady.current) return;
    areaReady.current = true;
    const saved = readStoredArea();
    setAreaId(saved);
    void load(saved);
  }, [load]);

  function changeArea(id: string) {
    setAreaId(id);
    try {
      window.localStorage.setItem(STORAGE_AREA_KEY, id);
    } catch {
      // Storage unavailable — the choice just won't persist.
    }
    // The paid tools are locked — don't fetch just to be answered 402 again.
    if (!blocked) void load(id);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="px-1">
        <h1 className="text-2xl">Live alerts</h1>
        <p className="mt-0.5 text-sm text-ink-soft">
          UK weather, flood and emergency alerts, plus a 48-hour forecast — to
          help {householdName} get ready, calmly.
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 px-1">
        <Link href="/emergency" className="btn-quiet">
          <ArrowLeft size={16} strokeWidth={2} aria-hidden />
          Emergency plan
        </Link>
        <Link href="/emergency/incidents" className="btn-quiet">
          Incidents
          <ArrowRight size={16} strokeWidth={2} aria-hidden />
        </Link>
      </div>

      <Card>
        <Field label="Your area" hint="a rough area, never your address">
          <div className="flex items-center gap-2">
            <MapPin size={18} strokeWidth={2} className="shrink-0 text-ink-soft" aria-hidden />
            <select
              className="field-input"
              value={areaId}
              onChange={(event) => changeArea(event.target.value)}
              aria-label="Choose your area"
            >
              {UK_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.label}
                </option>
              ))}
            </select>
          </div>
        </Field>
        <p className="margin-note mt-2">
          Your area decides which Met Office region and flood service we show.
          We only send this rounded area to official sources — never your address.
        </p>
      </Card>

      {blocked ? (
        <UpgradeCard onSeePlans={() => void openPaywall()} />
      ) : (
        <>
          {loading && !payload ? (
            <div className="empty-state" role="status">
              <RefreshCw size={22} strokeWidth={1.8} className="animate-spin text-ink-soft" aria-hidden />
              <p className="empty-state-body">Checking live sources for {areaLabel}…</p>
            </div>
          ) : null}

          {error && !payload ? (
            <Card>
              <div className="empty-state">
                <p className="empty-state-title">We couldn&rsquo;t load alerts</p>
                <p className="empty-state-body">{error}</p>
                <button type="button" className="btn mt-2" onClick={() => void load(areaId)}>
                  <RefreshCw size={17} strokeWidth={2} aria-hidden />
                  Try again
                </button>
                <p className="margin-note mt-2">
                  The emergency services are still reachable on 999. For a power cut
                  call 105, for health advice 111.
                </p>
              </div>
            </Card>
          ) : null}

          {payload ? (
            <>
              <ForecastCard forecast={forecast} />

              <div className="flex flex-col gap-4">
                {payload.sources.map((source) => (
                  <SourceCard key={source.id} source={source} changedAt={changed[source.id]} />
                ))}
              </div>

              <p className="px-1 text-center text-xs text-ink-faint">
                Data from the Met Office, the Environment Agency, SEPA, Natural
                Resources Wales, nidirect, UKHSA, GOV.UK and Elexon — each source is
                timestamped and attributed. A &ldquo;changed&rdquo; note means a source
                differs from your last look. The grid frequency is informational and
                is not a signal for local power cuts.
              </p>
            </>
          ) : null}
        </>
      )}

      <OfficialServicesCard />
    </div>
  );
}
