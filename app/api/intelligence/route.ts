import { cached, fail } from '@/lib/db';
import { loadIntelligence } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const area = new URL(req.url).searchParams.get('area');
  const id = area && /^A\d{2}$/.test(area) ? area : null;
  try {
    return Response.json(await cached(`intel:${id ?? 'ALL'}`, 120_000, () => loadIntelligence(id)));
  } catch (e) {
    return fail(e, 'intelligence');
  }
}
