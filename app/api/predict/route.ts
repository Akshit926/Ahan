import { cached, fail, rows, S } from '@/lib/db';
import { loadPredict } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const data = await cached('predict', 120_000, loadPredict);
    const metrics = await cached('predict:metrics', 120_000, () =>
      rows(`SELECT MODEL, METRIC, AVG(VALUE) AS VALUE FROM ${S}.FORECAST_METRICS WHERE METRIC IN ('MAPE','MAE','COVERAGE_INTERVAL=0.95') GROUP BY 1,2`).catch(() => []),
    );
    return Response.json({ ...data, metrics });
  } catch (e) {
    return fail(e, 'predict');
  }
}
