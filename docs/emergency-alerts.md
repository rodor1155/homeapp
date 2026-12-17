# Emergency live alerts & 48-hour forecast

A signed-in dashboard at `/emergency/alerts` that shows live UK weather, flood
and emergency alerts plus a local 48-hour forecast, for emergency readiness —
not just a page of links.

## Where the data comes from

| Source | Provider | Endpoint / page | Status | Licence / terms |
| --- | --- | --- | --- | --- |
| Severe weather warnings | Met Office | `https://www.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/<code>` (RSS 2.0) | Live | © Crown copyright; RSS terms require attribution + direct link (both shown) |
| Flood warnings (England) | Environment Agency | `https://environment.data.gov.uk/flood-monitoring/id/floods` | Live | Open Government Licence v3 |
| Flood warnings near you (England) | Environment Agency | `…/id/floods?lat=…&long=…&dist=25` | Live | Open Government Licence v3 |
| Flood warnings (Wales) | Natural Resources Wales | `https://naturalresources.wales/flooding` | Official link only | n/a (no keyless machine feed) |
| Flood warnings (Scotland) | SEPA | `https://floodline.sepa.org.uk/live-flood-information/` | Official link only | n/a (data served via an authenticated admin endpoint, not a stable API) |
| Flood warnings (Northern Ireland) | nidirect | `https://www.nidirect.gov.uk/articles/check-risk-flooding-your-area` | Official link only | n/a (fallback by design) |
| Emergency alerts | GOV.UK | `https://www.gov.uk/alerts/feed.atom` (Atom) | Live | Open Government Licence v3 |
| Heat-health alerts | UK Health Security Agency | `https://www.gov.uk/guidance/heat-health-alerting-system` | Official link only | Open Government Licence v3 |
| Cold-health alerts | UK Health Security Agency | `https://www.gov.uk/government/collections/cold-weather-and-health` | Official link only | Open Government Licence v3 |
| National grid frequency | Elexon (BMRS) | `https://data.elexon.co.uk/bmrs/api/v1/system/frequency?from=…&to=…&format=json` (keyless) | Live | “Contains BMRS data © Elexon Limited copyright and database right \[year\].” (shown, with the licence link) |
| 48-hour forecast | Open-Meteo | `https://customer-api.open-meteo.com/v1/forecast` (commercial) | Optional key | Open-Meteo attribution (shown in the UI) |

Every source is timestamped, attributed, and separated into **active**
(warnings in force), **clear** (checked, nothing in force), **live** (purely
informational live data — the grid frequency), **unavailable**, **outdated** or
**unconfigured**. One source failing never disables the rest
(`Promise.allSettled` in `lib/emergency-alerts/sources.ts`).

## Grid frequency (Elexon BMRS)

The grid frequency is a **live, keyless** informational metric:

- `https://data.elexon.co.uk/bmrs/api/v1/system/frequency?from=…&to=…&format=json`
  (see `https://bmrs.elexon.co.uk/api-documentation/endpoint/system/frequency`).
- We fetch the **last 30 minutes (UTC)** and show the **newest valid
  observation**, its actual timestamp, and a short trend/range history.
- It is **never used to infer outages** — a local power cut does not move the
  national frequency, and the UI says so. A stale or failed feed shows an
  official fallback link, never a false “clear”.
- Commercial use requires the attribution line
  “Contains BMRS data © Elexon Limited copyright and database right [year].”
  (with the actual year) and a link to
  `https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/`.
  Both are rendered in the UI.

## Forecast (Open-Meteo)

The forecast uses the **commercial** Open-Meteo endpoint only:

- `https://customer-api.open-meteo.com/v1/forecast`
- Requests the **next 48 hours** (`forecast_hours=48`, not a midnight-aligned
  `forecast_days` window) and asks for hours in **UTC** (`timezone=UTC`). The
  client renders them in **Europe/London, including daylight saving**.
- Optional server secret `OPEN_METEO_API_KEY`. There is no free Open-Meteo
  endpoint anywhere in the codebase, and the key never reaches the client or
  the logs — the browser only sees the parsed, rounded forecast.
- At most ten hourly variables are requested (see
  `FORECAST_HOURLY_VARIABLES` in `lib/emergency-alerts/forecast.ts`).
- Coordinates are the coarse one-decimal-place areas from
  `lib/emergency-alerts/locations.ts` — never an address or precise location.
- The route caches each canonical area for at least one hour and rate-limits per
  user (`app/api/emergency/alerts/forecast/route.ts`).
- **No key set** → the UI shows the Met Office local forecast link instead
  (labelled, calm). No payment, key request or external setup is needed to use
  the rest of the dashboard.

To enable the live forecast, set the server-only secret `OPEN_METEO_API_KEY`
on the deployment (Vercel).

## Areas & flood scope

- Areas are coarse (one decimal place) and cover every Met Office warnings
  region: London, Surrey (Ashtead / Leatherhead), Bristol, Plymouth, Birmingham,
  East Midlands (Nottingham), Norwich, Manchester, Leeds, Newcastle, Cardiff,
  Edinburgh, Glasgow, Central, Tayside & Fife (Dundee), Grampian (Aberdeen),
  Highlands & Eilean Siar (Inverness), Orkney & Shetland, and Belfast.
- The **national** England flood list is kept, and a second **nearby** list is
  queried with the official `lat`/`long`/`dist` radius (`dist=25`, shown in the
  UI in km) for the chosen area.
- API routes **canonicalise the area before the cache key** and reject unknown
  areas with `400` — an unknown area is never silently served as London.

## Resilience rules

- A malformed feed, an HTML page where XML was expected, missing coverage, or a
  partial failure is **never** marked “clear” — it becomes “unavailable” with an
  official fallback link (and any valid items still read are shown as
  possibly-incomplete).
- Colour words are matched on **word boundaries** (so “hundred” never reads as a
  red warning).
- Warnings are de-duplicated by feed id (the region-labelled copy wins over the
  “UK” copy) and link straight to the official warning page.
- Met Office content is passed through intact (HTML stripped to text for the
  phone screen, never reworded).
- Server cache and per-user rate limits stay in place (`lib/rate-limit.ts`).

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
- **UKHSA heat/cold** alerts are published as GOV.UK guidance, not a machine
  feed, so both are official links.

## Files

- `app/(app)/emergency/alerts/page.tsx` — signed-in route (server component).
- `app/(app)/emergency/alerts/AlertsClient.tsx` — client dashboard.
- `lib/emergency-alerts/*` — types, hardened fetch, parsers, orchestrator.
- `app/api/emergency/alerts/route.ts` — live alerts API (auth, cache, rate limit).
- `app/api/emergency/alerts/forecast/route.ts` — forecast API (auth, 1 h cache).
- `tests/emergency-alerts/*` — offline fixture tests (parsing, timing,
  geography, stale, error, keys, render). No live network or paid key is
  needed to run them.

## Sources

- Met Office RSS feeds guide: `https://www.metoffice.gov.uk/guides/rss`
- Environment Agency flood-monitoring API: `https://environment.data.gov.uk/flood-monitoring/doc/reference`
- GOV.UK Emergency Alerts: `https://www.gov.uk/alerts`
- Elexon BMRS system frequency: `https://bmrs.elexon.co.uk/api-documentation/endpoint/system/frequency`
- Elexon BMRS licence: `https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/`
- Open-Meteo commercial API: `https://open-meteo.com/` (customer API)
