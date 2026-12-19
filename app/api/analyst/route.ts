import { cached, complete, extractJson, fail, rows, S } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Row = Record<string, any>;

async function baseContext() {
  return cached('ctx', 120_000, async () => {
    const [areas, corridors, issues, cats, aq] = await Promise.all([
      rows(`SELECT AREA_ID, AREA_NAME, ZONE, POPULATION, DENSITY, INFRA_STRESS, TRANSIT_ACCESS, N_STATIONS, N_METRO,
          ROUND(CONG_7D,1) AS CONG_7D, ROUND(CONG_DELTA_30D,1) AS CONG_CHANGE_VS_30D_AGO, ROUND(AQI_7D) AS AQI_7D, ROUND(PEAK_VC,2) AS PEAK_VC,
          OPEN_ISSUES, OPEN_HIGH, OPEN_ROAD, ISSUES_30D, HAS_TRAFFIC_SENSOR, HAS_AQ_STATION
        FROM ${S}.V_AREA_SCORECARD ORDER BY INFRA_STRESS DESC`),
      rows(`WITH w AS (SELECT CORRIDOR_ID, AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), CONGESTION_INDEX, NULL)) AS C7,
            AVG(IFF(TS BETWEEN DATEADD(day,-67,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND DATEADD(day,-60,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), CONGESTION_INDEX, NULL)) AS C60,
            AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND HOUR(TS) IN (9,10,18,19,20), VC_RATIO, NULL)) AS PVC,
            AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND HOUR(TS) IN (9,10,18,19,20), AVG_SPEED_KMPH, NULL)) AS PSPD,
            AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND HOUR(TS) IN (9,10), CONGESTION_INDEX, NULL)) AS AM,
            AVG(IFF(TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) AND HOUR(TS) IN (18,19,20), CONGESTION_INDEX, NULL)) AS PM
          FROM ${S}.TRAFFIC_READINGS WHERE TS >= DATEADD(day,-67,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1)
        SELECT c.CORRIDOR_ID, c.CORRIDOR_NAME, a.AREA_NAME, c.LANES, c.CAPACITY_VPH, ROUND(w.C7,1) AS CONG_7D, ROUND(w.C60,1) AS CONG_60D_AGO,
          ROUND(w.PVC,2) AS PEAK_VC, ROUND(w.PSPD,1) AS PEAK_SPEED_KMPH, ROUND(w.AM,1) AS AM_PEAK_CONG, ROUND(w.PM,1) AS PM_PEAK_CONG
        FROM ${S}.CORRIDORS c JOIN ${S}.AREAS a USING (AREA_ID) JOIN w USING (CORRIDOR_ID) ORDER BY PEAK_VC DESC`),
      rows(`SELECT ISSUE_ID, CATEGORY, SEVERITY, STATUS, AREA_NAME, DESCRIPTION, EST_AFFECTED_CITIZENS, ROUND(AGE_DAYS,1) AS AGE_DAYS, PRIORITY_SCORE
        FROM ${S}.V_ISSUES WHERE STATUS <> 'Resolved' ORDER BY PRIORITY_SCORE DESC LIMIT 15`),
      rows(`SELECT CATEGORY, SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN, SUM(IFF(STATUS='Escalated',1,0)) AS ESCALATED,
          SUM(IFF(STATUS <> 'Resolved', EST_AFFECTED_CITIZENS,0)) AS AFFECTED_OPEN, ROUND(MEDIAN(IFF(STATUS='Resolved',AGE_DAYS,NULL)),1) AS MEDIAN_RESOLUTION_DAYS
        FROM ${S}.V_ISSUES GROUP BY 1 ORDER BY OPEN DESC`),
      rows(`SELECT s.STATION_NAME, a.AREA_NAME, ROUND(AVG(q.AQI)) AS AQI_7D, ROUND(AVG(q.PM25),1) AS PM25_7D
        FROM ${S}.AIR_QUALITY_READINGS q JOIN ${S}.AQ_STATIONS s USING (STATION_ID) JOIN ${S}.AREAS a ON a.AREA_ID = s.AREA_ID
        WHERE q.TS >= DATEADD(day,-7,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1,2 ORDER BY 3 DESC`),
    ]);
    return { areas, corridors, issues, cats, aq };
  });
}

async function focusContext(areaIds: string[], corridorIds: string[]) {
  if (!areaIds.length && !corridorIds.length) return null;
  const ids = [...new Set([...areaIds])];
  const cids = corridorIds;
  const aPh = ids.map(() => '?').join(',') || "''";
  const cPh = cids.map(() => '?').join(',') || "''";
  const [weekly, hourly, issueMix, transit] = await Promise.all([
    rows(`SELECT TO_CHAR(DATE_TRUNC('week', t.TS),'YYYY-MM-DD') AS WEEK, c.CORRIDOR_NAME, ROUND(AVG(t.CONGESTION_INDEX),1) AS CONG, ROUND(AVG(t.VC_RATIO),2) AS VC
      FROM ${S}.TRAFFIC_READINGS t JOIN ${S}.CORRIDORS c USING (CORRIDOR_ID)
      WHERE (c.AREA_ID IN (${aPh}) OR c.CORRIDOR_ID IN (${cPh})) AND DATE_TRUNC('week', t.TS) < DATE_TRUNC('week', CURRENT_DATE())
      GROUP BY 1,2 ORDER BY 1`, [...ids, ...cids]),
    rows(`SELECT HOUR(t.TS) AS HR, ROUND(AVG(t.CONGESTION_INDEX),1) AS CONG, ROUND(AVG(t.AVG_SPEED_KMPH),1) AS SPEED
      FROM ${S}.TRAFFIC_READINGS t JOIN ${S}.CORRIDORS c USING (CORRIDOR_ID)
      WHERE (c.AREA_ID IN (${aPh}) OR c.CORRIDOR_ID IN (${cPh})) AND t.TS >= DATEADD(day,-14,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1 ORDER BY 1`, [...ids, ...cids]),
    rows(`SELECT AREA_NAME, CATEGORY, COUNT(*) AS ISSUES_90D, SUM(IFF(STATUS <> 'Resolved',1,0)) AS OPEN,
        SUM(IFF(REPORTED_AT >= DATEADD(day,-30,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ),1,0)) AS LAST_30D
      FROM ${S}.V_ISSUES WHERE AREA_ID IN (${aPh}) AND REPORTED_AT >= DATEADD(day,-90,CURRENT_TIMESTAMP()::TIMESTAMP_NTZ) GROUP BY 1,2 ORDER BY 3 DESC`, ids),
    rows(`SELECT s.STATION_NAME, s.MODE, ROUND(AVG(IFF(r.DT > CURRENT_DATE()-7, r.BOARDINGS, NULL))) AS BOARDINGS_7D,
        ROUND(AVG(IFF(r.DT BETWEEN CURRENT_DATE()-67 AND CURRENT_DATE()-60, r.BOARDINGS, NULL))) AS BOARDINGS_60D_AGO, ROUND(AVG(r.ON_TIME_PCT),1) AS ON_TIME
      FROM ${S}.TRANSIT_STATIONS s JOIN ${S}.TRANSIT_RIDERSHIP r USING (STATION_ID) WHERE s.AREA_ID IN (${aPh}) GROUP BY 1,2`, ids),
  ]);
  return { weekly, hourly, issueMix, transit };
}

function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { question?: string; history?: { q: string; a: string }[] };
  const question = (body.question ?? '').trim().slice(0, 600);
  if (!question) return Response.json({ error: 'Ask a question' }, { status: 400 });
  try {
    const ctx = await baseContext();
    const qn = norm(question);
    const areaHits = (ctx.areas as Row[]).filter((a) => qn.includes(norm(a.area_name).trim()));
    const corrHits = (ctx.corridors as Row[]).filter((c) => {
      const name = norm(c.corridor_name).replace(/\(.*\)/, '').trim();
      const short = name.split(' ').slice(0, 2).join(' ');
      return qn.includes(name) || (short.length > 6 && qn.includes(short));
    });
    const areaIds = areaHits.map((a) => a.area_id as string);
    const corrIds = corrHits.map((c) => c.corridor_id as string);
    const focus = await focusContext(areaIds, corrIds);

    const charts: Record<string, { title: string; kind: 'bar' | 'line'; x: string; series: { key: string; label: string }[]; data: Row[] }> = {
      stress_by_area: { title: 'Infrastructure stress by area', kind: 'bar', x: 'area_name', series: [{ key: 'infra_stress', label: 'Stress' }],
        data: (ctx.areas as Row[]).slice(0, 10).map((a) => ({ area_name: a.area_name, infra_stress: a.infra_stress })) },
      corridor_peak_vc: { title: 'Peak-hour volume / capacity by corridor', kind: 'bar', x: 'corridor_name', series: [{ key: 'peak_vc', label: 'Peak V/C' }],
        data: (ctx.corridors as Row[]).slice(0, 10).map((c) => ({ corridor_name: c.corridor_name, peak_vc: c.peak_vc })) },
      open_issues_by_category: { title: 'Open issues by category', kind: 'bar', x: 'category', series: [{ key: 'open', label: 'Open' }, { key: 'escalated', label: 'Escalated' }],
        data: ctx.cats as Row[] },
      aqi_vs_transit: { title: 'AQI vs transit access (areas with AQ stations)', kind: 'bar', x: 'area_name',
        series: [{ key: 'aqi_7d', label: 'AQI (7d)' }, { key: 'transit_access', label: 'Transit access' }],
        data: (ctx.areas as Row[]).filter((a) => a.aqi_7d != null).sort((a, b) => b.aqi_7d - a.aqi_7d).slice(0, 10)
          .map((a) => ({ area_name: a.area_name, aqi_7d: a.aqi_7d, transit_access: a.transit_access })) },
    };
    if (focus?.weekly.length) {
      const names = [...new Set((focus.weekly as Row[]).map((w) => w.corridor_name as string))].slice(0, 3);
      const byWeek = new Map<string, Row>();
      for (const w of focus.weekly as Row[]) {
        if (!names.includes(w.corridor_name)) continue;
        const r = byWeek.get(w.week) ?? { week: w.week };
        r[w.corridor_name] = w.cong;
        byWeek.set(w.week, r);
      }
      charts.focus_weekly_congestion = { title: `Weekly congestion — ${names.join(', ')}`, kind: 'line', x: 'week',
        series: names.map((n) => ({ key: n, label: n })), data: [...byWeek.values()] };
    }
    if (focus?.hourly.length) {
      charts.focus_hourly_profile = { title: 'Congestion by hour of day (last 14 days)', kind: 'bar', x: 'hr',
        series: [{ key: 'cong', label: 'Congestion' }], data: focus.hourly as Row[] };
    }

    const coverage = {
      synthetic: true,
      datasets: ['V_AREA_SCORECARD', 'TRAFFIC_READINGS', 'CIVIC_ISSUES', 'AIR_QUALITY_READINGS', 'TRANSIT_RIDERSHIP'],
      matched_areas: areaHits.map((a) => ({ name: a.area_name, traffic_sensor: a.has_traffic_sensor, aq_station: a.has_aq_station })),
      matched_corridors: corrHits.map((c) => c.corridor_name),
    };

    const history = (body.history ?? []).slice(-3).map((h) => `Q: ${h.q}\nA: ${h.a.slice(0, 600)}`).join('\n\n');
    const prompt = `You are AHAN, an urban-intelligence analyst for the Pune Municipal Corporation.
STRICT RULES:
- The datasets are SYNTHETIC demonstration data generated in Snowflake (AHAN_DB.URBAN). Never present them as real-world measurements.
- Use ONLY numbers that appear in the DATA below. Never invent statistics, causes, projects or events not supported by the data. If the data cannot answer something, say so plainly.
- Explanations of "why" must be framed as what the data shows (e.g. V/C ratios, trend changes, issue counts), and clearly mark any reasoning beyond the data as a hypothesis.
- Congestion index is 0-100 (higher = worse). Peak V/C is volume/capacity in peak hours (>0.9 = saturated). Infra stress is a 0-100 composite (35% peak V/C, 25% open issues per 10k residents, 20% density, 20% congestion). Transit access is 0-100 based on stations per 100k residents.

DATA:
area_scorecard = ${JSON.stringify(ctx.areas)}
corridors = ${JSON.stringify(ctx.corridors)}
top_priority_open_issues = ${JSON.stringify(ctx.issues)}
issue_categories = ${JSON.stringify(ctx.cats)}
air_quality_stations = ${JSON.stringify(ctx.aq)}
${focus ? `focus_detail (for places named in the question) = ${JSON.stringify(focus)}` : 'focus_detail = none (no specific area or corridor named)'}
data_coverage = ${JSON.stringify(coverage)}

${history ? `Earlier in this conversation:\n${history}\n` : ''}
QUESTION: ${question}

Available chart ids: ${Object.keys(charts).join(', ')}

Respond with ONLY a JSON object, no prose before or after:
{"headline": "one sentence answer",
 "answer": "2-4 short paragraphs separated by \\n\\n, citing specific numbers from DATA",
 "stats": [{"label": "short label", "value": "number with unit, copied from DATA", "context": "what it is compared to"}] (3-5 items),
 "actions": [{"title": "imperative action", "detail": "one sentence", "owner": "department", "horizon": "Today|This week|This quarter"}] (2-4 items),
 "charts": ["up to 2 chart ids from the list"],
 "confidence": "high|medium|low",
 "confidence_reason": "one sentence on data coverage and limits"}`;

    const t0 = Date.now();
    const text = await complete(prompt, 1600);
    const parsed = extractJson<Row>(text);
    const chosen = ((parsed?.charts as string[]) ?? []).filter((c) => charts[c]).slice(0, 2);
    return Response.json({
      ...(parsed ?? { headline: 'Analysis', answer: text, stats: [], actions: [], confidence: 'low', confidence_reason: 'The model response could not be structured.' }),
      charts: chosen.map((c) => ({ id: c, ...charts[c] })),
      coverage,
      model: 'claude-sonnet-4-5 · Snowflake Cortex AI_COMPLETE',
      elapsedMs: Date.now() - t0,
    });
  } catch (e) {
    return fail(e, 'analyst');
  }
}
