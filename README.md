# AHAN — Urban Intelligence Platform
 
AHAN is an AI-powered urban-intelligence console that helps Indian cities make data-driven decisions. It gives commissioners, traffic planners, ward engineers and policymakers one place to see city health, find where stress is building, act on civic complaints, and look ahead with forecasts.
 
It is a Next.js / React app built for **Snowflake App Runtime**. All data lives in Snowflake, AI answers come from **Snowflake Cortex** (`AI_COMPLETE`), and forecasts come from **Snowflake ML** (`SNOWFLAKE.ML.FORECAST`).
 
> **Demonstration data.** The current build covers **Pune** using **synthetic** datasets generated in `AHAN_DB.URBAN`. Locality names and approximate coordinates are real; populations, sensor readings, ridership and grievances are simulated. Every table is labelled synthetic in Snowflake, and the UI shows a "Synthetic data" badge.
## Modules
| Module | What it does |
| --- | --- |
| **Overview** | City health score, congestion index, AQI, infrastructure stress, transit on-time and issue-resolution KPIs with trends; 60-day trend chart; area stress ranking; live alerts; AI-generated executive brief. |
| **Live City Map** | MapLibre GL map with toggleable layers: congestion heatmap, road bottlenecks, transit stations, civic complaints, pollution hotspots, infrastructure stress. Hour-of-day slider, search, click-through details. |
| **Urban Intelligence** | Hour × weekday congestion heat grid, peak-hour analysis, 90-day trends, bottleneck ranking (peak V/C), pollution and transit-demand patterns, complaints by category × zone, sortable area risk table. Focus on any area. |
| **Civic Issues** | Search, filter, sort and page through issues (road damage, water supply, waste, streetlights, drainage, traffic signals). Each issue has location, severity, status, estimated impact and a priority score. Status updates write back to Snowflake; AI triage recommends a department and next steps. |
| **AI City Analyst** | Conversational analyst. Each question is answered from live Snowflake queries, with supporting statistics, charts, recommended actions and a confidence / data-coverage panel. |
| **Predictive** | 14-day ML forecasts for congestion, AQI, civic-issue intake and transit demand, with cross-validation metrics and refresh / retrain buttons. Escalation risk and projected stress are clearly labelled rule-based baselines. |
| **Data & Admin** | Dataset catalog with sources, record counts, sizes, freshness, ingestion status, 12 live data-quality checks and a table inspector. |
## Architecture
```
Browser (React, Recharts, MapLibre)
   │  fetch /api/*   — no credentials in the browser
   ▼
Next.js route handlers (server)  ──►  @snowflake/sar-sdk
   ▼
Snowflake: AHAN_DB.URBAN
   ├─ tables + analytics views (SQL)
   ├─ AI_COMPLETE (Cortex) for brief, analyst, triage
   └─ SNOWFLAKE.ML.FORECAST models + SP_REFRESH_FORECASTS
```
- `app/` — pages (`/`, `/map`, `/intelligence`, `/issues`, `/analyst`, `/predict`, `/data`) and API routes under `app/api/`
- `lib/db.ts` — query helpers, Cortex call, caching, safe error mapping
- `lib/loaders.ts` — all analytics SQL
- `components/` — shell, UI kit, map, charts
- `sql/` — database setup, views, forecast models, refresh procedure
## Data model (`AHAN_DB.URBAN`)
 
| Object | Purpose |
| --- | --- |
| `AREAS`, `CORRIDORS`, `AQ_STATIONS`, `TRANSIT_STATIONS` | Reference data: 24 areas, 21 corridors, 16 AQ stations, 26 transit stations |
| `TRAFFIC_READINGS` | Hourly congestion, speed, volume, V/C ratio (90 days) |
| `AIR_QUALITY_READINGS` | Hourly PM2.5 / PM10 / NO2 and approximate PM2.5-based AQI (90 days) |
| `TRANSIT_RIDERSHIP` | Daily boardings and on-time % (120 days) |
| `CIVIC_ISSUES` | 2,400 grievances with severity, status, impact |
| `DATASET_REGISTRY` | Dataset metadata for the admin view |
| `V_ISSUES`, `V_AREA_SCORECARD`, `V_CITY_DAILY` | Priority score, infrastructure stress, transit access, daily KPIs |
| `FC_CONGESTION`, `FC_AQI`, `FC_ISSUES`, `FC_RIDERSHIP` | ML forecast models; outputs in `FORECAST_OUTPUT`, metrics in `FORECAST_METRICS` |
| `SP_REFRESH_FORECASTS(RETRAIN)` | Regenerates forecasts, optionally retraining the models |
 
### Score definitions
 
- **Infrastructure stress (0–100):** 35% peak-hour V/C, 25% open issues per 10k residents, 20% density, 20% congestion (min-max scaled across areas).
- **City health (0–100):** 100 minus a weighted blend of congestion (25%), AQI (25%), stress (20%), transit lateness (15%) and unresolved issues (15%).
- **Issue priority (0–100):** severity + log(impact) + age (capped) + escalation and essential-service boosts.
 
## Setup
 
### 1. Create the data in Snowflake
 
Requires a role that can create a database and use Cortex and Snowflake ML.
 
```bash
snow sql -f sql/01_setup.sql     # database, schema, synthetic tables
snow sql -f sql/02_views.sql     # analytics views
snow sql -f sql/03_forecast.sql  # train forecast models and generate forecasts
snow sql -f sql/04_procs.sql     # forecast refresh procedure
```
 
### 2. Run locally
 
Requires Node.js 20+ and a default Snowflake CLI connection (`~/.snowflake/connections.toml`).
 
```bash
npm install
npm run build
npm start          # http://localhost:3000
```
 
`npm run dev` also works for local development.
 
### 3. Deploy to Snowflake App Runtime
 
```bash
snow app setup --app-name ahan   # generates the deployment manifest
snow app deploy
```
 
## Notes
 
- Snowflake credentials never reach the browser; every query runs server-side.
- The map basemap uses CARTO dark tiles. Without internet access the data layers still render on a plain background.
- AI answers are constrained to the figures returned by the queries and report their confidence and data coverage.
- To use real data, load real feeds (PMC grievance portal, CPCB CAAQMS stations, PMPML / Maha-Metro ridership, ITMS traffic sensors) into the same table structure.