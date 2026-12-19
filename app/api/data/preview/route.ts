import { fail, rows, S } from '@/lib/db';

export const dynamic = 'force-dynamic';

const TABLES = ['AREAS', 'CORRIDORS', 'TRAFFIC_READINGS', 'AQ_STATIONS', 'AIR_QUALITY_READINGS', 'TRANSIT_STATIONS', 'TRANSIT_RIDERSHIP', 'CIVIC_ISSUES'];
const ORDER: Record<string, string> = { TRAFFIC_READINGS: 'TS DESC', AIR_QUALITY_READINGS: 'TS DESC', TRANSIT_RIDERSHIP: 'DT DESC', CIVIC_ISSUES: 'REPORTED_AT DESC' };

export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get('table') ?? '';
  if (!TABLES.includes(t)) return Response.json({ error: 'Unknown dataset' }, { status: 400 });
  try {
    const [cols, sample] = await Promise.all([
      rows(`SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE FROM AHAN_DB.INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA='URBAN' AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`, [t]),
      rows(`SELECT * FROM ${S}.${t} ${ORDER[t] ? `ORDER BY ${ORDER[t]}` : ''} LIMIT 50`),
    ]);
    return Response.json({ table: t, columns: cols, rows: sample });
  } catch (e) {
    return fail(e, 'data/preview');
  }
}
