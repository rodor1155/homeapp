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
| 48-hour forecast | Apple WeatherKit | `https://weatherkit.apple.com/api/v1/weather/en-GB/{lat}/{lon}` (REST v1) | Optional credentials | Apple Weather trademark + [data-source attribution](https://developer.apple.com/weatherkit/data-source-attribution/) (shown in the UI) |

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

## Forecast (Apple WeatherKit)

The forecast uses the **WeatherKit REST API v1** on the server only:

- `https://weatherkit.apple.com/api/v1/weather/en-GB/{latitude}/{longitude}`
- Query: `dataSets=forecastHourly`, `country=GB`, `timezone=Europe/London`,
  `hourlyStart` (start of the current UTC hour, ISO), `hourlyEnd` (`hourlyStart`
  + 48 hours). See `lib/emergency-alerts/forecast.ts`.
- Server-only env vars: `WEATHERKIT_PRIVATE_KEY` (PKCS#8 `.p8` PEM, `\n` escapes
  allowed), `WEATHERKIT_KEY_ID`, `WEATHERKIT_TEAM_ID`, `WEATHERKIT_SERVICE_ID`.
  The route mints a short-lived ES256 JWT per request; secrets never reach the
  client or logs.
- Coordinates are the coarse one-decimal-place areas from
  `lib/emergency-alerts/locations.ts` — never an address or precise location.
- WeatherKit `conditionCode` values are mapped to WMO-like codes for display only
  (an approximation for existing icons).
- **Quota**: Apple Developer Program membership includes WeatherKit REST usage
  (currently 500,000 calls/month on standard tiers — check Apple’s docs for your
  account).
- **Attribution**: UI shows Apple’s required Weather data line (including the
  Apple logo glyph before “Weather”) and links to
  `https://developer.apple.com/weatherkit/data-source-attribution/`.
- The route still caches each canonical area for at least one hour, rate-limits per
  user, and gates on paid household entitlements — unchanged
  (`app/api/emergency/alerts/forecast/route.ts`).
- **Credentials not set** → the UI shows the Met Office local forecast link instead
  (labelled, calm). No payment or external setup is needed to use the rest of the
  dashboard.

To enable the live forecast, set the four `WEATHERKIT_*` variables on the
deployment (Vercel). Create a WeatherKit key and Services ID in Apple Developer
→ Certificates, Identifiers & Profiles.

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
- Apple WeatherKit: `https://developer.apple.com/weatherkit/` (REST + attribution)