import { cached, fail } from '@/lib/db';
import { loadMap } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(await cached('map', 60_000, loadMap));
  } catch (e) {
    return fail(e, 'map');
  }
}
