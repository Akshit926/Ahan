import { bust, cached, complete, fail } from '@/lib/db';
import { loadOverview } from '@/lib/loaders';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const fresh = new URL(req.url).searchParams.get('fresh') === '1';
  try {
    const key = 'summary';
    const run = async () => {
      const o = await cached('overview', 60_000, loadOverview);
      const top = (o.areas as Record<string, unknown>[]).slice(0, 6);
      const prompt = `You are the chief data officer for the Pune Municipal Corporation, writing the morning executive brief.
IMPORTANT: The data below is SYNTHETIC demonstration data. Use ONLY these numbers; do not invent any figure.

City KPIs (7-day averages vs previous 7 days):
${JSON.stringify(o.kpis)}
Highest infrastructure-stress areas (score 0-100, with 7-day congestion index, AQI, open issues, transit access 0-100, peak V/C ratio, 30-day congestion change):
${JSON.stringify(top)}
Active alerts (last 24h):
${JSON.stringify((o.alerts as unknown[]).slice(0, 8))}

Write 3 short paragraphs (max 150 words total), plain prose, no headings, no bullet points, no markdown:
1) overall city condition with the key movements, 2) where stress concentrates and the likely drivers visible in the data, 3) the two most important actions for today.`;
      const text = await complete(prompt, 600);
      return { text: text.trim(), generatedAt: new Date().toISOString(), model: 'claude-sonnet-4-5 via Snowflake Cortex AI_COMPLETE' };
    };
    if (fresh) bust(key);
    return Response.json(await cached(key, 15 * 60_000, run));
  } catch (e) {
    return fail(e, 'summary');
  }
}
