import { cached, fail } from '@/lib/db';
import { loadDatasets } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.get('fresh') === '1';
  try {
    return Response.json(await cached(fresh ? `data:${Date.now()}` : 'data', 120_000, loadDatasets));
  } catch (e) {
    return fail(e, 'data');
  }
}
