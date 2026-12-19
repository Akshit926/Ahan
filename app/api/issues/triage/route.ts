import { complete, extractJson, fail, one, rows, S } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const { id } = (await req.json().catch(() => ({}))) as { id?: string };
  if (!id || !/^PMC-\d{4}-\d{5}$/.test(id)) return Response.json({ error: 'Invalid issue ID' }, { status: 400 });
  try {
    const issue = await one(`SELECT ISSUE_ID, CATEGORY, SEVERITY, STATUS, AREA_NAME, DESCRIPTION, EST_AFFECTED_CITIZENS, PRIORITY_SCORE, AGE_DAYS, CHANNEL FROM ${S}.V_ISSUES WHERE ISSUE_ID = ?`, [id]);
    if (!issue) return Response.json({ error: 'Issue not found' }, { status: 404 });
    const nearby = await rows(`SELECT CATEGORY, COUNT(*) AS OPEN_SAME_AREA FROM ${S}.V_ISSUES WHERE AREA_NAME = ? AND STATUS <> 'Resolved' GROUP BY 1`, [issue.area_name]);
    const med = await one(`SELECT ROUND(MEDIAN(AGE_DAYS),1) AS MEDIAN_RESOLUTION_DAYS FROM ${S}.V_ISSUES WHERE STATUS='Resolved' AND CATEGORY = ?`, [issue.category]);
    const text = await complete(`You are a triage officer at the Pune Municipal Corporation. The data is SYNTHETIC demo data; use only these facts.
Issue: ${JSON.stringify(issue)}
Other open issues in the same area by category: ${JSON.stringify(nearby)}
Median resolution time for this category (days): ${JSON.stringify(med)}
Return ONLY JSON: {"department": string, "response_window": string, "assessment": string (2 sentences, cite the numbers), "steps": [3 short imperative steps]}`, 500);
    const parsed = extractJson(text);
    return Response.json(parsed ?? { assessment: text, steps: [], department: '—', response_window: '—' });
  } catch (e) {
    return fail(e, 'issues/triage');
  }
}
