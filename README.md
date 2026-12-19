# AHAN — Urban Intelligence Platform

AHAN is an urban-intelligence console for Indian city administrators, built as a Snowflake App Runtime (Next.js) app over Snowflake data. The current deployment covers **Pune** using **synthetic demonstration datasets** in `AHAN_DB.URBAN` (every table is labelled `SYNTHETIC` in its comment, and the UI says so).

## Design brief

- **Who and when:** Municipal commissioners, traffic police planners and ward engineers at a morning review, deciding where to send crews and what to escalate today.
- **The one question:** Which parts of the city are under the most stress right now, and why?
- **Focal element:** The City Health score and the live map: a large score numeral beside a ward stress ranking on the overview; a full-bleed dark map on the Map view.
- **Direction:** "Night operations room": near-black charcoal, muted emerald accent (#34d399 family, desaturated), amber/rose only for risk, Inter Variable for text, JetBrains Mono for IDs and timestamps; thin 1px hairlines, square-ish 6px radius, subtle glass on floating map panels only. Deliberately not: bright gradients, rounded card grids, emoji icons.
- **Signature detail:** A 24×7 heat strip for congestion by hour and day, plus a ranked "stress bar" with a split composition of the score drivers.
- **Next step:** Open an issue and change its status, filter the map layers, ask the AI analyst a follow-up, or refresh forecasts.
- **Trust:** Every number comes from a Snowflake query on `AHAN_DB.URBAN` (synthetic). Timestamps are simulated city-local time (TIMESTAMP_NTZ). Each screen shows data freshness; AI answers list the exact statistics they were given and a data-coverage indicator.

## Data model (`AHAN_DB.URBAN`, synthetic)

| Object | Purpose |
| --- | --- |
| `AREAS`, `CORRIDORS`, `AQ_STATIONS`, `TRANSIT_STATIONS` | Reference data (real locality names, approximate coordinates, simulated attributes) |
| `TRAFFIC_READINGS` | Hourly corridor congestion, speed, volume, V/C ratio (90 days) |
| `AIR_QUALITY_READINGS` | Hourly PM2.5/PM10/NO2 and approximate PM2.5 sub-index AQI (90 days) |
| `TRANSIT_RIDERSHIP` | Daily boardings and on-time % (120 days) |
| `CIVIC_ISSUES` | Grievances with severity, status, impact |
| `V_ISSUES`, `V_AREA_SCORECARD`, `V_CITY_DAILY` | Analytics views (priority score, infra stress, transit access, daily KPIs) |
| `FC_CONGESTION`, `FC_AQI`, `FC_ISSUES`, `FC_RIDERSHIP` | `SNOWFLAKE.ML.FORECAST` models; output in `FORECAST_OUTPUT` |

Rebuild with `snow sql -f sql/01_setup.sql`, `sql/02_views.sql`, `sql/03_forecast.sql`.

AI features use Snowflake Cortex `AI_COMPLETE` server-side. No credentials reach the browser: all queries run in Next.js route handlers through `@snowflake/sar-sdk`.

## Run locally

```bash
npm install
npm run dev
```

## Deploy

`snow app deploy` from this directory (see `app.yml`).
