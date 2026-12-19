'use client';

import { ArrowUp, Check, ClipboardCopy, Cpu, Database, Loader2, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from '@/components/chart-utils';
import { Btn, getJson } from '@/components/kit';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type Answer = {
  headline: string; answer: string; stats: { label: string; value: string; context?: string }[];
  actions: { title: string; detail: string; owner?: string; horizon?: string }[];
  charts: { id: string; title: string; kind: 'bar' | 'line'; x: string; series: { key: string; label: string }[]; data: Row[] }[];
  confidence: 'high' | 'medium' | 'low'; confidence_reason: string;
  coverage: { synthetic: boolean; datasets: string[]; matched_areas: { name: string; traffic_sensor: boolean; aq_station: boolean }[]; matched_corridors: string[] };
  model: string; elapsedMs: number;
};
type Turn = { q: string; a?: Answer; error?: string };

const SUGGESTIONS = [
  'Which areas of Pune have the highest infrastructure stress?',
  'Why is traffic congestion increasing in Hinjawadi?',
  'Which civic issues should the municipality prioritize today?',
  'Identify areas with high pollution and poor public transport access.',
  'Suggest interventions to reduce congestion at University Chowk.',
];
const COLORS = ['#3ecf8e', '#6aa8ff', '#f0b45a'];
const AX = { tick: { fill: '#6f7774', fontSize: 10.5 }, axisLine: false, tickLine: false } as const;

function AnswerChart({ c }: { c: Answer['charts'][number] }) {
  const short = (v: unknown) => { const s = String(v); return s.length > 14 ? s.slice(0, 13) + '…' : s; };
  return (
    <div className="rounded border p-3 min-w-0">
      <div className="mb-2 text-[11.5px] text-muted-foreground">{c.title}</div>
      <div className="h-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          {c.kind === 'line' ? (
            <LineChart data={c.data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#16191b" vertical={false} />
              <XAxis dataKey={c.x} {...AX} minTickGap={30} tickFormatter={(v) => String(v).slice(5)} />
              <YAxis {...AX} width={32} domain={['auto', 'auto']} />
              <Tooltip content={<ChartTooltip />} />
              {c.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5 }} iconSize={8} />}
              {c.series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={COLORS[i % 3]} strokeWidth={1.6} dot={false} isAnimationActive={false} />)}
            </LineChart>
          ) : (
            <BarChart data={c.data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#16191b" vertical={false} />
              <XAxis dataKey={c.x} {...AX} interval={0} angle={c.data.length > 6 ? -30 : 0} textAnchor={c.data.length > 6 ? 'end' : 'middle'} height={c.data.length > 6 ? 54 : 24} tickFormatter={short} />
              <YAxis {...AX} width={34} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
              {c.series.length > 1 && <Legend wrapperStyle={{ fontSize: 10.5 }} iconSize={8} />}
              {c.series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLORS[i % 3]} fillOpacity={0.85} radius={[2, 2, 0, 0]} isAnimationActive={false} />)}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function Confidence({ a }: { a: Answer }) {
  const lvl = { high: 3, medium: 2, low: 1 }[a.confidence] ?? 1;
  const color = { 3: '#3ecf8e', 2: '#f0b45a', 1: '#f2667a' }[lvl];
  return (
    <div className="rounded border p-3 text-[11.5px]">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-3.5" style={{ color }} />
        <span className="font-medium capitalize">{a.confidence} confidence</span>
        <span className="ml-1 flex gap-0.5">{[1, 2, 3].map((i) => <span key={i} className="h-1.5 w-4 rounded-full" style={{ background: i <= lvl ? color : '#1d2123' }} />)}</span>
      </div>
      <p className="mt-1.5 text-muted-foreground leading-relaxed">{a.confidence_reason}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        <span className="rounded-[3px] border border-[#f0b45a]/30 bg-[#f0b45a]/8 px-1.5 py-0.5 text-[10.5px] text-[#f0b45a]">Synthetic data</span>
        {a.coverage.datasets.map((d) => <span key={d} className="inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"><Database className="size-2.5" />{d}</span>)}
      </div>
      {(a.coverage.matched_areas.length > 0 || a.coverage.matched_corridors.length > 0) && (
        <div className="mt-2 space-y-0.5 text-[10.5px] text-muted-foreground">
          {a.coverage.matched_areas.map((m) => (
            <div key={m.name}>{m.name}: traffic sensor {m.traffic_sensor ? <span className="text-success">yes</span> : <span className="text-destructive">no</span>} · AQ station {m.aq_station ? <span className="text-success">yes</span> : <span className="text-destructive">no</span>}</div>
          ))}
          {a.coverage.matched_corridors.length > 0 && <div>Corridors matched: {a.coverage.matched_corridors.join(', ')}</div>}
        </div>
      )}
    </div>
  );
}

function AnswerView({ a }: { a: Answer }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = `${a.headline}\n\n${a.answer}\n\nRecommended actions:\n${a.actions.map((x) => `- ${x.title}: ${x.detail}`).join('\n')}\n\n(Synthetic demonstration data — AHAN)`;
    if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1500); }
  };
  return (
    <div className="space-y-4 animate-rise">
      <div className="flex items-start gap-3">
        <h3 className="text-[15.5px] font-medium leading-snug">{a.headline}</h3>
        <Btn className="ml-auto shrink-0" onClick={copy}>{copied ? <><Check className="size-3" />Copied</> : <><ClipboardCopy className="size-3" />Copy</>}</Btn>
      </div>
      {a.stats?.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded border bg-border">
          {a.stats.slice(0, 4).map((s, i) => (
            <div key={i} className="bg-[#0e1011] p-3 min-w-0">
              <div className="eyebrow truncate">{s.label}</div>
              <div className="mt-1 text-[18px] font-semibold tnum truncate">{s.value}</div>
              {s.context && <div className="mt-0.5 text-[10.5px] text-muted-foreground line-clamp-2">{s.context}</div>}
            </div>
          ))}
        </div>
      )}
      <div className="space-y-2.5">{a.answer.split(/\n\s*\n/).map((p, i) => <p key={i} className="text-[13px] leading-[1.7] text-foreground/85">{p}</p>)}</div>
      {a.charts.length > 0 && <div className={cn('grid gap-3', a.charts.length > 1 && 'lg:grid-cols-2')}>{a.charts.map((c) => <AnswerChart key={c.id} c={c} />)}</div>}
      {a.actions?.length > 0 && (
        <div>
          <div className="eyebrow mb-2">Recommended actions</div>
          <div className="divide-y rounded border">
            {a.actions.map((x, i) => (
              <div key={i} className="flex gap-3 p-3">
                <span className="grid size-5 shrink-0 place-items-center rounded-full border border-primary/40 text-[10px] text-primary font-mono">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">{x.title}</div>
                  <div className="mt-0.5 text-[12px] text-muted-foreground leading-relaxed">{x.detail}</div>
                </div>
                <div className="shrink-0 text-right text-[10.5px] text-muted-foreground"><div>{x.owner}</div><div className="text-primary/80">{x.horizon}</div></div>
              </div>
            ))}
          </div>
        </div>
      )}
      <Confidence a={a} />
      <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground"><Cpu className="size-3" />{a.model} · {(a.elapsedMs / 1000).toFixed(1)}s</div>
    </div>
  );
}

export default function AnalystPage() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { try { const s = sessionStorage.getItem('ahan-analyst'); if (s) setTurns(JSON.parse(s)); } catch {} }, []);
  useEffect(() => { try { sessionStorage.setItem('ahan-analyst', JSON.stringify(turns.slice(-10))); } catch {} end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    setInput(''); setBusy(true);
    const history = turns.filter((t) => t.a).map((t) => ({ q: t.q, a: `${t.a!.headline} ${t.a!.answer}` }));
    setTurns((t) => [...t, { q: question }]);
    try {
      const a = await getJson<Answer>('/api/analyst', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question, history }) });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: e instanceof Error ? e.message : 'The analyst failed' } : x)));
    } finally { setBusy(false); }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[920px] px-5 py-6">
          {turns.length === 0 ? (
            <div className="pt-10 animate-rise">
              <div className="flex items-center gap-2 text-primary"><Sparkles className="size-4" /><span className="eyebrow !text-primary">AI City Analyst</span></div>
              <h1 className="mt-3 text-[24px] font-semibold tracking-tight">Ask anything about Pune&apos;s city systems.</h1>
              <p className="mt-2 max-w-[620px] text-[13px] leading-relaxed text-muted-foreground">
                Questions are answered by Snowflake Cortex using live queries over traffic, air quality, transit and civic-issue datasets in <span className="font-mono text-[12px]">AHAN_DB.URBAN</span>. Every figure comes from those queries; the datasets are synthetic demonstration data.
              </p>
              <div className="mt-8 grid gap-2 md:grid-cols-2">
                {SUGGESTIONS.map((s, i) => (
                  <button key={s} onClick={() => ask(s)} className="group panel px-4 py-3 text-left text-[12.5px] transition-colors hover:border-primary/40 hover:bg-primary/[0.03] animate-rise" style={{ animationDelay: `${i * 60}ms` }}>
                    <span className="text-foreground/90 group-hover:text-foreground">{s}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {turns.map((t, i) => (
                <div key={i} className="space-y-4">
                  <div className="flex justify-end"><div className="max-w-[80%] rounded-md border bg-accent px-3.5 py-2 text-[13px]">{t.q}</div></div>
                  <div className="flex gap-3">
                    <div className="grid size-7 shrink-0 place-items-center rounded border border-primary/30 bg-primary/10"><Sparkles className="size-3.5 text-primary" /></div>
                    <div className="min-w-0 flex-1">
                      {t.a ? <AnswerView a={t.a} /> : t.error ? (
                        <div className="rounded border border-destructive/30 bg-destructive/5 p-3 text-[12.5px]">
                          <p className="text-destructive">{t.error}</p>
                          <Btn className="mt-2" variant="outline" onClick={() => { setTurns((x) => x.slice(0, i)); ask(t.q); }}><RotateCcw className="size-3" />Retry</Btn>
                        </div>
                      ) : (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center gap-2 text-[12px] text-muted-foreground"><Loader2 className="size-3.5 animate-spin text-primary" />Querying Snowflake and reasoning with Cortex…</div>
                          <div className="space-y-1.5"><div className="shimmer h-3 w-3/4 rounded" /><div className="shimmer h-3 w-2/3 rounded" /><div className="shimmer h-3 w-1/2 rounded" /></div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={end} />
            </div>
          )}
        </div>
      </div>
      <div className="border-t bg-background/80 backdrop-blur">
        <form onSubmit={(e) => { e.preventDefault(); ask(input); }} className="mx-auto flex max-w-[920px] items-end gap-2 px-5 py-3">
          <div className="flex min-h-10 flex-1 items-center rounded-md border bg-[#0e1011] px-3 focus-within:ring-1 focus-within:ring-ring">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={1} placeholder="Ask about congestion, pollution, transit, civic issues…"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input); } }}
              className="max-h-32 flex-1 resize-none bg-transparent py-2.5 text-[13px] outline-none placeholder:text-muted-foreground" aria-label="Question" />
          </div>
          <Btn type="submit" variant="primary" disabled={busy || !input.trim()} className="h-10 w-10 !px-0" title="Ask"><ArrowUp className="size-4" /></Btn>
          {turns.length > 0 && <Btn variant="outline" className="h-10" onClick={() => { setTurns([]); sessionStorage.removeItem('ahan-analyst'); }} title="New conversation"><RotateCcw className="size-3.5" />New</Btn>}
        </form>
      </div>
    </div>
  );
}
