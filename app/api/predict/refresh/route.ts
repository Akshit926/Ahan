import { bust, fail, one, S } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const { retrain } = (await req.json().catch(() => ({}))) as { retrain?: boolean };
  try {
    const r = await one<{ r: string }>(`CALL ${S}.SP_REFRESH_FORECASTS(?)`, [Boolean(retrain)]);
    bust('predict');
    return Response.json({ ok: true, message: Object.values(r ?? {})[0] ?? 'Forecasts refreshed' });
  } catch (e) {
    return fail(e, 'predict/refresh');
  }
}
