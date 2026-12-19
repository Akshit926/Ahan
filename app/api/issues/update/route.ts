import { bust, fail, one, rows, S } from '@/lib/db';

export const dynamic = 'force-dynamic';

const STATUSES = ['Open', 'In Progress', 'Escalated', 'Resolved'];

export async function POST(req: Request) {
  let body: { id?: string; status?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const { id, status } = body;
  if (!id || !/^PMC-\d{4}-\d{5}$/.test(id) || !status || !STATUSES.includes(status)) {
    return Response.json({ error: 'Provide a valid issue ID and status' }, { status: 400 });
  }
  try {
    await rows(
      `UPDATE ${S}.CIVIC_ISSUES SET STATUS = ?, RESOLVED_AT = IFF(? = 'Resolved', COALESCE(RESOLVED_AT, CURRENT_TIMESTAMP()::TIMESTAMP_NTZ), NULL) WHERE ISSUE_ID = ?`,
      [status, status, id],
    );
    const row = await one(`SELECT ISSUE_ID, STATUS, PRIORITY_SCORE, TO_CHAR(RESOLVED_AT,'YYYY-MM-DD HH24:MI') AS RESOLVED_AT FROM ${S}.V_ISSUES WHERE ISSUE_ID = ?`, [id]);
    if (!row) return Response.json({ error: 'Issue not found' }, { status: 404 });
    bust('overview'); bust('map'); bust('intel'); bust('ctx');
    return Response.json({ ok: true, issue: row });
  } catch (e) {
    return fail(e, 'issues/update');
  }
}
