# Emergency live alerts & 48-hour forecast

A signed-in dashboard at `/emergency/alerts` that shows live UK weather, flood
and emergency alerts plus a local 48-hour forecast, for emergency readiness —
not just a page of links.

## Where the data comes from

| Source | Provider | Endpoint / page | Status | Licence / terms |
| --- | --- | --- | --- | --- |
| Severe weather warnings | Met Office | `https://www.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/<code>` (RSS 2.0) | Live | © Crown copyright; RSS terms require attribution + direct link (both shown) |
| Flood warnings (England) | Environment Agency | `https://environment.data.gov.uk/flood-monitoring/id/floods` | Live | Open Government Licence v3 |
| Flood warnings (Wales) | Natural Resources Wales | `https://naturalresources.wales/flooding` | Official link only | n/a (no keyless machine feed) |
| Flood warnings (Scotland) | SEPA | `https://floodline.sepa.org.uk/live-flood-information/` | Official link only | n/a (data served via an authenticated admin endpoint, not a stable API) |
| Flood warnings (Northern Ireland) | nidirect | `https://www.nidirect.gov.uk/articles/check-risk-flooding-your-area` | Official link only | n/a (fallback by design) |
| Emergency alerts | GOV.UK | `https://www.gov.uk/alerts/feed.atom` (Atom) | Live | Open Government Licence v3 |
| Heat-health alerts | UK Health Security Agency | `https://www.gov.uk/guidance/heat-health-alerting-system` | Official link only | Open Government Licence v3 |
| Cold-health alerts | UK Health Security Agency | `https://www.gov.uk/government/collections/cold-weather-and-health` | Official link only | Open Government Licence v3 |
| National grid frequency | Elexon / National Grid ESO | `https://bmreports.com/` | Official link only | n/a (needs a data subscription) |
| 48-hour forecast | Open-Meteo | `https://customer-api.open-meteo.com/v1/forecast` (commercial) | Optional key | Open-Meteo attribution (shown in the UI) |

Every source is timestamped, attributed, and separated into **clear**,
**unavailable**, **outdated** or **unconfigured**. One source failing never
disables the rest (`Promise.allSettled` in `lib/emergency-alerts/sources.ts`).

## Forecast (Open-Meteo)

The forecast uses the **commercial** Open-Meteo endpoint only:

- `https://customer-api.open-meteo.com/v1/forecast`
- Optional server secret `OPEN_METEO_API_KEY`. There is no free Open-Meteo
  endpoint anywhere in the codebase, and the key never reaches the client or
  the logs — the browser only sees the parsed, rounded forecast.
- At most ten hourly variables are requested (see
  `FORECAST_HOURLY_VARIABLES` in `lib/emergency-alerts/forecast.ts`).
- Coordinates are the coarse one-decimal-place areas from
  `lib/emergency-alerts/locations.ts` — never an address or precise location.
- The route caches each rounded area for at least one hour and rate-limits per
  user (`app/api/emergency/alerts/forecast/route.ts`).
- **No key set** → the UI shows the Met Office local forecast link instead
  (labelled, calm). No payment, key request or external setup is needed to use
  the rest of the dashboard.

To enable the live forecast, set the server-only secret `OPEN_METEO_API_KEY`
on the deployment (Vercel).

## Known gaps & uncertainties

- **Met Office RSS** is currently empty whenever no warnings are in force, so
  an empty channel is read as "clear", not an error. The parser handles the
  documented RSS 2.0 shape; item fields were validated against the live feed
  (empty at build time) and the Met Office "RSS feeds" guide.
- **Wales (NRW)** was unreachable from the build environment and its historical
  `api.naturalresources.wales` endpoints now 404, so Wales is an official link
  rather than a live feed.
- **Scotland (SEPA)** serves flood data through an authenticated WordPress
  admin endpoint, not a stable public API, so it is an official link.
- **Grid frequency** needs an Elexon data subscription. It is an official link
  and is explicitly **never used to infer outages** — a local power cut does not
  move the national frequency, and the UI says so.
- **UKHSA heat/cold** alerts are published as GOV.UK guidance, not a machine
  feed, so both are official links.

## Files

- `app/(app)/emergency/alerts/page.tsx` — signed-in route (server component).
- `app/(app)/emergency/alerts/AlertsClient.tsx` — client dashboard.
- `lib/emergency-alerts/*` — types, hardened fetch, parsers, orchestrator.
- `app/api/emergency/alerts/route.ts` — live alerts API (auth, cache, rate limit).
- `app/api/emergency/alerts/forecast/route.ts` — forecast API (auth, 1 h cache).
- `tests/emergency-alerts/*` — offline fixture tests (parsing, timing,
  geography, stale, error, keys, render).

## Sources

- Met Office RSS feeds guide: `https://www.metoffice.gov.uk/guides/rss`
- Environment Agency flood-monitoring API: `https://environment.data.gov.uk/flood-monitoring/doc/reference`
- GOV.UK Emergency Alerts: `https://www.gov.uk/alerts`
- Open-Meteo commercial API: `https://open-meteo.com/` (customer API)
