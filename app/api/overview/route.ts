import { cached, fail } from '@/lib/db';
import { loadOverview } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(await cached('overview', 60_000, loadOverview));
  } catch (e) {
    return fail(e, 'overview');
  }
}
