import { rows, S } from '@/lib/db';

export async function loadOverview() {
  const [k] = await rows<Record<string, number>>(`
    WITH tr AS (
      SELECT AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), CONGESTION_INDEX, NULL)) AS CONG,
             AVG(IFF(TS <  DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), CONGESTION_INDEX, NULL)) AS CONG_PREV,
             AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), AVG_SPEED_KMPH, NULL)) AS SPEED
      FROM ${S}.TRAFFIC_READINGS WHERE TS >= DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)),
    aq AS (
      SELECT AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), AQI, NULL)) AS AQI,
             AVG(IFF(TS <  DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), AQI, NULL)) AS AQI_PREV
      FROM ${S}.AIR_QUALITY_READINGS WHERE TS >= DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)),
    pt AS (
      SELECT AVG(IFF(DT > CURRENT_DATE()-7, ON_TIME_PCT, NULL)) AS PT,
             AVG(IFF(DT <= CURRENT_DATE()-7, ON_TIME_PCT, NULL)) AS PT_PREV,
             SUM(IFF(DT > CURRENT_DATE()-7, BOARDINGS, 0)) / 7 AS RIDERS
      FROM ${S}.TRANSIT_RIDERSHIP WHERE DT > CURRENT_DATE()-14),
    rs AS (
      SELECT
        -- 7-day resolution rate on mature cohorts (reports 14-44 vs 44-74 days old), so both windows have had equal time to close
        COUNT_IF(REPORTED_AT BETWEEN DATEADD(day,-44,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND RESOLVED_AT <= DATEADD(day,7,REPORTED_AT))
          / NULLIF(COUNT_IF(REPORTED_AT BETWEEN DATEADD(day,-44,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)),0) * 100 AS RES,
        COUNT_IF(REPORTED_AT BETWEEN DATEADD(day,-74,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND DATEADD(day,-44,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND RESOLVED_AT <= DATEADD(day,7,REPORTED_AT))
          / NULLIF(COUNT_IF(REPORTED_AT BETWEEN DATEADD(day,-74,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND DATEADD(day,-44,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ)),0) * 100 AS RES_PREV,
        SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN_ISSUES,
        SUM(IFF(STATUS <> 'Resolved' AND SEVERITY='Critical',1,0)) AS OPEN_CRITICAL
      FROM ${S}.CIVIC_ISSUES),
    st AS (SELECT AVG(INFRA_STRESS) AS STRESS FROM ${S}.V_AREA_SCORECARD),
    fr AS (SELECT MAX(TS) AS LATEST FROM ${S}.TRAFFIC_READINGS)
    SELECT * FROM tr, aq, pt, rs, st, fr`);

  const health = (c: number, a: number, s: number, p: number, r: number) =>
    100 - (0.25 * c + 0.25 * Math.min(100, a / 3) + 0.2 * s + 0.15 * (100 - p) + 0.15 * (100 - r));
  const kpis = {
    health: health(k.cong, k.aqi, k.stress, k.pt, k.res),
    healthPrev: health(k.cong_prev, k.aqi_prev, k.stress, k.pt_prev, k.res_prev),
    congestion: k.cong, congestionPrev: k.cong_prev, speed: k.speed,
    aqi: k.aqi, aqiPrev: k.aqi_prev,
    stress: k.stress,
    transit: k.pt, transitPrev: k.pt_prev, riders: k.riders,
    resolution: k.res, resolutionPrev: k.res_prev,
    openIssues: k.open_issues, openCritical: k.open_critical,
    latest: k.latest,
  };

  const daily = await rows(`SELECT TO_CHAR(DT,'YYYY-MM-DD') AS DT, CONGESTION, AQI, BOARDINGS, ON_TIME, REPORTED, RESOLVED
    FROM ${S}.V_CITY_DAILY WHERE DT >= CURRENT_DATE()-60 AND DT < CURRENT_DATE() ORDER BY DT`);

  const areas = await rows(`SELECT AREA_ID, AREA_NAME, ZONE, INFRA_STRESS, ROUND(CONG_7D,1) AS CONG, ROUND(AQI_7D) AS AQI,
      OPEN_ISSUES, OPEN_HIGH, TRANSIT_ACCESS, ROUND(PEAK_VC,2) AS PEAK_VC, DENSITY, ROUND(CONG_DELTA_30D,1) AS CONG_DELTA
    FROM ${S}.V_AREA_SCORECARD ORDER BY INFRA_STRESS DESC`);

  const alerts = await rows(`
    SELECT * FROM (
      SELECT 'traffic' AS KIND, IFF(MAX(t.CONGESTION_INDEX) >= 88,'critical','warning') AS LEVEL,
        c.CORRIDOR_NAME || ' congestion peaked at ' || ROUND(MAX(t.CONGESTION_INDEX)) || '/100' AS TITLE,
        a.AREA_NAME AS AREA, TO_CHAR(MAX_BY(t.TS, t.CONGESTION_INDEX),'YYYY-MM-DD HH24:MI') AS AT, MAX(t.CONGESTION_INDEX) AS SCORE
      FROM ${S}.TRAFFIC_READINGS t JOIN ${S}.CORRIDORS c USING (CORRIDOR_ID) JOIN ${S}.AREAS a ON a.AREA_ID = c.AREA_ID
      WHERE t.TS >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY c.CORRIDOR_NAME, a.AREA_NAME HAVING MAX(t.CONGESTION_INDEX) >= 80
      UNION ALL
      SELECT 'air', IFF(MAX(q.AQI) >= 300,'critical','warning'), s.STATION_NAME || ' AQI reached ' || ROUND(MAX(q.AQI)), a.AREA_NAME,
        TO_CHAR(MAX_BY(q.TS, q.AQI),'YYYY-MM-DD HH24:MI'), MAX(q.AQI) / 3
      FROM ${S}.AIR_QUALITY_READINGS q JOIN ${S}.AQ_STATIONS s USING (STATION_ID) JOIN ${S}.AREAS a ON a.AREA_ID = s.AREA_ID
      WHERE q.TS >= DATEADD(hour,-24,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY s.STATION_NAME, a.AREA_NAME HAVING MAX(q.AQI) >= 200
      UNION ALL
      SELECT 'civic', IFF(SEVERITY='Critical','critical','warning'), CATEGORY || ': ' || DESCRIPTION, AREA_NAME,
        TO_CHAR(REPORTED_AT,'YYYY-MM-DD HH24:MI'), PRIORITY_SCORE
      FROM ${S}.V_ISSUES WHERE STATUS IN ('Open','Escalated') AND SEVERITY IN ('Critical','High') AND PRIORITY_SCORE >= 80
    ) ORDER BY IFF(LEVEL='critical',0,1), SCORE DESC LIMIT 12`);

  return { kpis, daily, areas, alerts };
}


const NOW = `CURRENT_TIMESTAMP()::TIMESTAMP_NTZ`;

export async function loadMap() {
  const [areas, corridors, hourly, transit, aq, issues] = await Promise.all([
    rows(`SELECT AREA_ID, AREA_NAME, ZONE, LAT, LON, POPULATION, DENSITY, INFRA_STRESS, TRANSIT_ACCESS,
        ROUND(CONG_7D,1) AS CONG, ROUND(AQI_7D) AS AQI, OPEN_ISSUES, OPEN_HIGH FROM ${S}.V_AREA_SCORECARD`),
    rows(`SELECT c.CORRIDOR_ID, c.CORRIDOR_NAME, a.AREA_NAME, c.LAT, c.LON, c.LANES, c.CAPACITY_VPH,
        ROUND(AVG(t.CONGESTION_INDEX),1) AS CONG_7D,
        ROUND(AVG(IFF(HOUR(t.TS) IN (9,10,18,19,20), t.VC_RATIO, NULL)),2) AS PEAK_VC,
        ROUND(AVG(IFF(HOUR(t.TS) IN (9,10,18,19,20), t.AVG_SPEED_KMPH, NULL)),1) AS PEAK_SPEED,
        MAX_BY(t.CONGESTION_INDEX, t.TS) AS LATEST
      FROM ${S}.CORRIDORS c JOIN ${S}.AREAS a USING (AREA_ID) JOIN ${S}.TRAFFIC_READINGS t ON t.CORRIDOR_ID = c.CORRIDOR_ID
      WHERE t.TS >= DATEADD(day,-7,${NOW}) GROUP BY 1,2,3,4,5,6,7`),
    rows(`SELECT CORRIDOR_ID, HOUR(TS) AS HR, ROUND(AVG(CONGESTION_INDEX),1) AS CONG
      FROM ${S}.TRAFFIC_READINGS WHERE TS >= DATEADD(day,-7,${NOW}) GROUP BY 1,2`),
    rows(`SELECT s.STATION_ID, s.STATION_NAME, s.MODE, s.LINE, s.LAT, s.LON, a.AREA_NAME,
        ROUND(AVG(r.BOARDINGS)) AS BOARDINGS, ROUND(AVG(r.ON_TIME_PCT),1) AS ON_TIME
      FROM ${S}.TRANSIT_STATIONS s JOIN ${S}.AREAS a USING (AREA_ID) JOIN ${S}.TRANSIT_RIDERSHIP r ON r.STATION_ID = s.STATION_ID
      WHERE r.DT > CURRENT_DATE()-7 GROUP BY 1,2,3,4,5,6,7`),
    rows(`SELECT s.STATION_ID, s.STATION_NAME, s.LAT, s.LON, a.AREA_NAME, ROUND(AVG(q.AQI)) AS AQI, ROUND(AVG(q.PM25),1) AS PM25
      FROM ${S}.AQ_STATIONS s JOIN ${S}.AREAS a USING (AREA_ID) JOIN ${S}.AIR_QUALITY_READINGS q ON q.STATION_ID = s.STATION_ID
      WHERE q.TS >= DATEADD(hour,-24,${NOW}) GROUP BY 1,2,3,4,5`),
    rows(`SELECT ISSUE_ID, CATEGORY, SEVERITY, STATUS, AREA_NAME, LAT, LON, PRIORITY_SCORE, DESCRIPTION,
        TO_CHAR(REPORTED_AT,'YYYY-MM-DD HH24:MI') AS REPORTED_AT
      FROM ${S}.V_ISSUES WHERE STATUS <> 'Resolved'`),
  ]);
  const byCorr = new Map<string, number[]>();
  for (const h of hourly as { corridor_id: string; hr: number; cong: number }[]) {
    const arr = byCorr.get(h.corridor_id) ?? Array(24).fill(null);
    arr[h.hr] = h.cong;
    byCorr.set(h.corridor_id, arr);
  }
  return {
    areas, transit, aq, issues,
    corridors: (corridors as Record<string, unknown>[]).map((c) => ({ ...c, hourly: byCorr.get(c.corridor_id as string) ?? [] })),
  };
}

export async function loadIntelligence(area: string | null) {
  const f = area ? `AND AREA_ID = ?` : '';
  const b = area ? [area] : [];
  const [heat, trend, areas, bottlenecks, transitWeekly, issueMix, aqHourly, peakHours] = await Promise.all([
    rows(`SELECT DAYOFWEEKISO(TS) AS DOW, HOUR(TS) AS HR, ROUND(AVG(CONGESTION_INDEX),1) AS CONG
      FROM ${S}.TRAFFIC_READINGS WHERE TS >= DATEADD(day,-28,${NOW}) ${f} GROUP BY 1,2 ORDER BY 1,2`, b),
    rows(`WITH t AS (SELECT TS::DATE AS DT, AVG(CONGESTION_INDEX) AS CONG, AVG(AVG_SPEED_KMPH) AS SPEED FROM ${S}.TRAFFIC_READINGS WHERE TS::DATE < CURRENT_DATE() AND TS::DATE > CURRENT_DATE() - 89 ${f} GROUP BY 1),
      q AS (SELECT TS::DATE AS DT, AVG(AQI) AS AQI FROM ${S}.AIR_QUALITY_READINGS WHERE TS::DATE < CURRENT_DATE() AND TS::DATE > CURRENT_DATE() - 89 ${f} GROUP BY 1),
      i AS (SELECT REPORTED_AT::DATE AS DT, COUNT(*) AS ISSUES FROM ${S}.CIVIC_ISSUES WHERE REPORTED_AT >= CURRENT_DATE()-90 ${f} GROUP BY 1)
      SELECT TO_CHAR(t.DT,'YYYY-MM-DD') AS DT, ROUND(t.CONG,1) AS CONG, ROUND(t.SPEED,1) AS SPEED, ROUND(q.AQI) AS AQI, COALESCE(i.ISSUES,0) AS ISSUES
      FROM t LEFT JOIN q USING (DT) LEFT JOIN i USING (DT) ORDER BY t.DT`, [...b, ...b, ...b]),
    rows(`SELECT AREA_ID, AREA_NAME, ZONE, POPULATION, DENSITY, INFRA_STRESS, TRANSIT_ACCESS, ROUND(CONG_7D,1) AS CONG,
        ROUND(CONG_DELTA_30D,1) AS CONG_DELTA, ROUND(AQI_7D) AS AQI, ROUND(PEAK_VC,2) AS PEAK_VC, OPEN_ISSUES, OPEN_HIGH, ISSUES_30D,
        ROUND(DAILY_BOARDINGS) AS BOARDINGS, N_STATIONS, HAS_TRAFFIC_SENSOR, HAS_AQ_STATION
      FROM ${S}.V_AREA_SCORECARD ORDER BY INFRA_STRESS DESC`),
    rows(`SELECT c.CORRIDOR_ID, c.CORRIDOR_NAME, a.AREA_NAME, c.LANES, c.CAPACITY_VPH,
        ROUND(AVG(IFF(HOUR(t.TS) IN (9,10,18,19,20), t.VC_RATIO, NULL)),2) AS PEAK_VC,
        ROUND(AVG(IFF(HOUR(t.TS) IN (9,10,18,19,20), t.AVG_SPEED_KMPH, NULL)),1) AS PEAK_SPEED,
        ROUND(SUM(IFF(t.VC_RATIO >= 0.9,1,0)) / 14.0, 1) AS HOURS_OVER_90_PER_DAY,
        ROUND(AVG(t.CONGESTION_INDEX),1) AS CONG,
        MODE(IFF(t.CONGESTION_INDEX >= 60, HOUR(t.TS), NULL)) AS WORST_HOUR
      FROM ${S}.CORRIDORS c JOIN ${S}.AREAS a USING (AREA_ID) JOIN ${S}.TRAFFIC_READINGS t ON t.CORRIDOR_ID = c.CORRIDOR_ID
      WHERE t.TS >= DATEADD(day,-14,${NOW}) ${area ? 'AND c.AREA_ID = ?' : ''} GROUP BY 1,2,3,4,5 ORDER BY PEAK_VC DESC`, b),
    rows(`SELECT TO_CHAR(DATE_TRUNC('week', r.DT),'YYYY-MM-DD') AS WK, s.MODE, SUM(r.BOARDINGS) / COUNT(DISTINCT r.DT) AS DAILY
      FROM ${S}.TRANSIT_RIDERSHIP r JOIN ${S}.TRANSIT_STATIONS s USING (STATION_ID)
      WHERE DATE_TRUNC('week', r.DT) < DATE_TRUNC('week', CURRENT_DATE()) AND DATE_TRUNC('week', r.DT) > DATEADD(day,-112,CURRENT_DATE()) ${area ? 'AND s.AREA_ID = ?' : ''}
      GROUP BY 1,2 ORDER BY 1`, b),
    rows(`SELECT CATEGORY, ZONE, COUNT(*) AS N, SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN
      FROM ${S}.V_ISSUES WHERE REPORTED_AT >= DATEADD(day,-90,${NOW}) ${f} GROUP BY 1,2`, b),
    rows(`SELECT HOUR(TS) AS HR, ROUND(AVG(AQI)) AS AQI, ROUND(AVG(PM25),1) AS PM25 FROM ${S}.AIR_QUALITY_READINGS
      WHERE TS >= DATEADD(day,-14,${NOW}) ${f} GROUP BY 1 ORDER BY 1`, b),
    rows(`SELECT HOUR(TS) AS HR, ROUND(AVG(CONGESTION_INDEX),1) AS CONG, ROUND(AVG(AVG_SPEED_KMPH),1) AS SPEED, ROUND(SUM(VEHICLE_VOLUME)/14) AS VOLUME
      FROM ${S}.TRAFFIC_READINGS WHERE TS >= DATEADD(day,-14,${NOW}) ${f} GROUP BY 1 ORDER BY 1`, b),
  ]);
  return { heat, trend, areas, bottlenecks, transitWeekly, issueMix, aqHourly, peakHours };
}

export const ISSUE_SORTS: Record<string, string> = {
  priority: 'PRIORITY_SCORE', reported: 'REPORTED_AT', impact: 'EST_AFFECTED_CITIZENS', age: 'AGE_DAYS', area: 'AREA_NAME',
  severity: `CASE SEVERITY WHEN 'Critical' THEN 4 WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END`,
};

export async function loadIssues(p: URLSearchParams) {
  const where: string[] = ['1=1'];
  const binds: unknown[] = [];
  const q = p.get('q')?.trim();
  if (q) {
    where.push(`(ISSUE_ID ILIKE ? OR DESCRIPTION ILIKE ? OR AREA_NAME ILIKE ? OR CATEGORY ILIKE ?)`);
    binds.push(...Array(4).fill(`%${q}%`));
  }
  for (const [param, col] of [['category', 'CATEGORY'], ['severity', 'SEVERITY'], ['status', 'STATUS'], ['area', 'AREA_NAME']] as const) {
    const vals = p.getAll(param).filter(Boolean);
    if (vals.length) {
      where.push(`${col} IN (${vals.map(() => '?').join(',')})`);
      binds.push(...vals);
    }
  }
  if (p.get('openOnly') === '1') where.push(`STATUS <> 'Resolved'`);
  const sort = ISSUE_SORTS[p.get('sort') ?? 'priority'] ?? ISSUE_SORTS.priority;
  const dir = p.get('dir') === 'asc' ? 'ASC' : 'DESC';
  const page = Math.max(0, Number(p.get('page') ?? 0) || 0);
  const size = 25;
  const w = where.join(' AND ');
  const [list, total, facets] = await Promise.all([
    rows(`SELECT ISSUE_ID, CATEGORY, SEVERITY, STATUS, AREA_NAME, ZONE, LAT, LON, DESCRIPTION, CHANNEL, EST_AFFECTED_CITIZENS,
        PRIORITY_SCORE, AGE_DAYS, TO_CHAR(REPORTED_AT,'YYYY-MM-DD HH24:MI') AS REPORTED_AT, TO_CHAR(RESOLVED_AT,'YYYY-MM-DD HH24:MI') AS RESOLVED_AT
      FROM ${S}.V_ISSUES WHERE ${w} ORDER BY ${sort} ${dir}, ISSUE_ID LIMIT ${size} OFFSET ${page * size}`, binds),
    rows(`SELECT COUNT(*) AS N, SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN, SUM(IFF(STATUS='Escalated',1,0)) AS ESC,
        SUM(IFF(STATUS <> 'Resolved' AND SEVERITY='Critical',1,0)) AS CRIT, SUM(IFF(STATUS <> 'Resolved', EST_AFFECTED_CITIZENS, 0)) AS AFFECTED
      FROM ${S}.V_ISSUES WHERE ${w}`, binds),
    rows(`SELECT CATEGORY, COUNT(*) AS N, SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN,
        ROUND(MEDIAN(IFF(STATUS='Resolved', AGE_DAYS, NULL)),1) AS MEDIAN_DAYS
      FROM ${S}.V_ISSUES GROUP BY 1 ORDER BY 2 DESC`),
  ]);
  return { list, total: total[0], facets, page, size };
}

export async function loadPredict() {
  const [fc, hist, stations, corridors] = await Promise.all([
    rows(`SELECT MODEL, SERIES, TO_CHAR(TS,'YYYY-MM-DD') AS DT, FORECAST, LOWER_BOUND, UPPER_BOUND, TO_CHAR(GENERATED_AT,'YYYY-MM-DD HH24:MI') AS GENERATED_AT
      FROM ${S}.FORECAST_OUTPUT ORDER BY TS`),
    rows(`SELECT 'CONGESTION' AS MODEL, SERIES, TO_CHAR(TS,'YYYY-MM-DD') AS DT, Y FROM ${S}.V_TRAIN_CONGESTION WHERE TS >= CURRENT_DATE()-45
      UNION ALL SELECT 'AQI', SERIES, TO_CHAR(TS,'YYYY-MM-DD'), Y FROM ${S}.V_TRAIN_AQI WHERE TS >= CURRENT_DATE()-45
      UNION ALL SELECT 'ISSUES', SERIES, TO_CHAR(TS,'YYYY-MM-DD'), Y FROM ${S}.V_TRAIN_ISSUES WHERE TS >= CURRENT_DATE()-45
      UNION ALL SELECT 'RIDERSHIP', SERIES, TO_CHAR(TS,'YYYY-MM-DD'), Y FROM ${S}.V_TRAIN_RIDERSHIP WHERE TS >= CURRENT_DATE()-45`),
    rows(`SELECT STATION_ID AS ID, STATION_NAME AS NAME FROM ${S}.AQ_STATIONS ORDER BY 2`),
    rows(`SELECT CORRIDOR_ID AS ID, CORRIDOR_NAME AS NAME, AREA_ID FROM ${S}.CORRIDORS ORDER BY 2`),
  ]);
  // Baseline (not ML): open issues at risk of escalation — age relative to the category's median resolution time.
  const escalation = await rows(`
    WITH med AS (SELECT CATEGORY, MEDIAN(AGE_DAYS) AS MED FROM ${S}.V_ISSUES WHERE STATUS='Resolved' GROUP BY 1)
    SELECT i.ISSUE_ID, i.CATEGORY, i.SEVERITY, i.STATUS, i.AREA_NAME, i.AGE_DAYS, ROUND(m.MED,1) AS MEDIAN_DAYS, i.PRIORITY_SCORE,
      ROUND(LEAST(99, 100 * (1 - EXP(-i.AGE_DAYS / GREATEST(m.MED,0.5) * 0.7))
        * CASE i.SEVERITY WHEN 'Critical' THEN 1 WHEN 'High' THEN 0.85 WHEN 'Medium' THEN 0.65 ELSE 0.45 END
        + IFF(i.STATUS='Escalated', 15, 0))) AS ESCALATION_RISK
    FROM ${S}.V_ISSUES i JOIN med m USING (CATEGORY) WHERE i.STATUS IN ('Open','In Progress','Escalated')
    ORDER BY ESCALATION_RISK DESC, PRIORITY_SCORE DESC LIMIT 15`);
  // Baseline projection (not ML): area stress in 14 days, shifting the congestion and civic-load drivers by their forecast change.
  const stress = await rows(`
    WITH fc AS (
      SELECT c.AREA_ID, AVG(f.FORECAST) AS CONG_FC FROM ${S}.FORECAST_OUTPUT f JOIN ${S}.CORRIDORS c ON c.CORRIDOR_ID = f.SERIES
      WHERE f.MODEL='CONGESTION' GROUP BY 1),
    iss AS (SELECT SUM(FORECAST) / NULLIF((SELECT COUNT(*) FROM ${S}.CIVIC_ISSUES WHERE REPORTED_AT >= DATEADD(day,-14,${NOW})),0) AS ISSUE_RATIO
      FROM ${S}.FORECAST_OUTPUT WHERE MODEL='ISSUES')
    SELECT s.AREA_NAME, s.INFRA_STRESS AS CURRENT_STRESS, ROUND(s.CONG_7D,1) AS CONG_NOW, ROUND(fc.CONG_FC,1) AS CONG_FC,
      ROUND(LEAST(100, GREATEST(0, s.INFRA_STRESS + 0.2 * 85 * COALESCE((fc.CONG_FC - s.CONG_7D) / NULLIF(MAX(s.CONG_7D) OVER () - MIN(s.CONG_7D) OVER (),0),0)
        + 0.25 * 85 * 0.25 * (iss.ISSUE_RATIO - 1))),1) AS PROJECTED_STRESS
    FROM ${S}.V_AREA_SCORECARD s LEFT JOIN fc USING (AREA_ID) CROSS JOIN iss ORDER BY PROJECTED_STRESS DESC`);
  return { fc, hist, stations, corridors, escalation, stress };
}

export async function loadDatasets() {
  const [reg, fresh, quality] = await Promise.all([
    rows(`SELECT r.TABLE_NAME, r.DISPLAY_NAME, r.DOMAIN, r.SOURCE, r.IS_SYNTHETIC, r.REFRESH_CADENCE, r.TIME_COLUMN, r.DESCRIPTION,
        t.ROW_COUNT, t.BYTES, TO_CHAR(t.LAST_ALTERED,'YYYY-MM-DD HH24:MI') AS LAST_ALTERED, TO_CHAR(t.CREATED,'YYYY-MM-DD HH24:MI') AS CREATED, t.COMMENT
      FROM ${S}.DATASET_REGISTRY r LEFT JOIN AHAN_DB.INFORMATION_SCHEMA.TABLES t
        ON t.TABLE_SCHEMA = 'URBAN' AND t.TABLE_NAME = r.TABLE_NAME ORDER BY r.DOMAIN, r.TABLE_NAME`),
    rows(`SELECT 'TRAFFIC_READINGS' AS T, TO_CHAR(MAX(TS),'YYYY-MM-DD HH24:MI') AS LATEST, DATEDIFF(minute, MAX(TS), ${NOW}) AS LAG_MIN FROM ${S}.TRAFFIC_READINGS
      UNION ALL SELECT 'AIR_QUALITY_READINGS', TO_CHAR(MAX(TS),'YYYY-MM-DD HH24:MI'), DATEDIFF(minute, MAX(TS), ${NOW}) FROM ${S}.AIR_QUALITY_READINGS
      UNION ALL SELECT 'TRANSIT_RIDERSHIP', TO_CHAR(MAX(DT),'YYYY-MM-DD'), DATEDIFF(minute, MAX(DT)::TIMESTAMP_NTZ, ${NOW}) FROM ${S}.TRANSIT_RIDERSHIP
      UNION ALL SELECT 'CIVIC_ISSUES', TO_CHAR(MAX(REPORTED_AT),'YYYY-MM-DD HH24:MI'), DATEDIFF(minute, MAX(REPORTED_AT), ${NOW}) FROM ${S}.CIVIC_ISSUES`),
    rows(`SELECT 'TRAFFIC_READINGS' AS T, 'Congestion index within 0–100' AS CHECK_NAME, COUNT_IF(CONGESTION_INDEX NOT BETWEEN 0 AND 100) AS FAILED, COUNT(*) AS TOTAL FROM ${S}.TRAFFIC_READINGS
      UNION ALL SELECT 'TRAFFIC_READINGS', 'No missing speed or volume', COUNT_IF(AVG_SPEED_KMPH IS NULL OR VEHICLE_VOLUME IS NULL), COUNT(*) FROM ${S}.TRAFFIC_READINGS
      UNION ALL SELECT 'TRAFFIC_READINGS', 'One reading per corridor-hour', COUNT(*) - COUNT(DISTINCT CORRIDOR_ID || TS::STRING), COUNT(*) FROM ${S}.TRAFFIC_READINGS
      UNION ALL SELECT 'AIR_QUALITY_READINGS', 'PM2.5 non-negative', COUNT_IF(PM25 < 0), COUNT(*) FROM ${S}.AIR_QUALITY_READINGS
      UNION ALL SELECT 'AIR_QUALITY_READINGS', 'NO2 non-negative', COUNT_IF(NO2 < 0), COUNT(*) FROM ${S}.AIR_QUALITY_READINGS
      UNION ALL SELECT 'TRANSIT_RIDERSHIP', 'On-time % within 0–100', COUNT_IF(ON_TIME_PCT NOT BETWEEN 0 AND 100), COUNT(*) FROM ${S}.TRANSIT_RIDERSHIP
      UNION ALL SELECT 'CIVIC_ISSUES', 'Unique issue ID', COUNT(*) - COUNT(DISTINCT ISSUE_ID), COUNT(*) FROM ${S}.CIVIC_ISSUES
      UNION ALL SELECT 'CIVIC_ISSUES', 'Resolved issues have resolution time', COUNT_IF(STATUS='Resolved' AND RESOLVED_AT IS NULL), COUNT(*) FROM ${S}.CIVIC_ISSUES
      UNION ALL SELECT 'CIVIC_ISSUES', 'Resolution after report', COUNT_IF(RESOLVED_AT < REPORTED_AT), COUNT(*) FROM ${S}.CIVIC_ISSUES
      UNION ALL SELECT 'CIVIC_ISSUES', 'Coordinates inside Pune bounds', COUNT_IF(LAT NOT BETWEEN 18.35 AND 18.75 OR LON NOT BETWEEN 73.65 AND 74.10), COUNT(*) FROM ${S}.CIVIC_ISSUES
      UNION ALL SELECT 'AREAS', 'Area has a traffic sensor', COUNT_IF(AREA_ID NOT IN (SELECT AREA_ID FROM ${S}.CORRIDORS)), COUNT(*) FROM ${S}.AREAS
      UNION ALL SELECT 'AREAS', 'Area has an air-quality station', COUNT_IF(AREA_ID NOT IN (SELECT AREA_ID FROM ${S}.AQ_STATIONS)), COUNT(*) FROM ${S}.AREAS`),
  ]);
  return { reg, fresh, quality };
}
