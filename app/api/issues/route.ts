import { fail } from '@/lib/db';
import { loadIssues } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    return Response.json(await loadIssues(new URL(req.url).searchParams));
  } catch (e) {
    return fail(e, 'issues');
  }
}
