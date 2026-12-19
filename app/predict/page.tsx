'use client';

import { useQueryClient } from '@tanstack/react-query';
import { BrainCircuit, FlaskConical, Loader2, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from '@/components/chart-utils';
import { Btn, Delta, Empty, ErrorState, fmt, getJson, Panel, Seg, SevTag, Skel, stressColor, useApi } from '@/components/kit';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type P = { fc: Row[]; hist: Row[]; stations: Row[]; corridors: Row[]; escalation: Row[]; stress: Row[]; metrics: Row[] };
type Model = 'CONGESTION' | 'AQI' | 'ISSUES' | 'RIDERSHIP';

const MODELS: Record<Model, { label: string; unit: string; agg: 'avg' | 'sum'; color: string; what: string }> = {
  CONGESTION: { label: 'Traffic congestion', unit: 'index 0–100', agg: 'avg', color: '#3ecf8e', what: 'Daily mean congestion per corridor (21 series)' },
  AQI: { label: 'Pollution (AQI)', unit: 'AQI', agg: 'avg', color: '#f0b45a', what: 'Daily mean AQI per station (16 series)' },
  ISSUES: { label: 'Civic issue intake', unit: 'reports/day', agg: 'sum', color: '#b28cff', what: 'Daily new reports per category (6 series)' },
  RIDERSHIP: { label: 'Transit demand', unit: 'boardings/day', agg: 'sum', color: '#6aa8ff', what: 'Daily boardings for Metro and Bus (2 series)' },
};

export default function PredictPage() {
  const qc = useQueryClient();
  const { data, error, isPending, refetch } = useApi<P>(['predict'], '/api/predict');
  const [model, setModel] = useState<Model>('CONGESTION');
  const [series, setSeries] = useState<string>('ALL');
  const [running, setRunning] = useState<null | 'refresh' | 'retrain'>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const options = useMemo(() => {
    if (!data) return [];
    if (model === 'CONGESTION') return data.corridors.map((c) => ({ id: c.id, name: c.name }));
    if (model === 'AQI') return data.stations.map((s) => ({ id: s.id, name: s.name }));
    return [...new Set(data.fc.filter((f) => f.model === model).map((f) => f.series as string))].map((s) => ({ id: s, name: s }));
  }, [data, model]);

  const chart = useMemo(() => {
    if (!data) return [];
    const m = MODELS[model];
    const pick = (r: Row) => r.model === model && (series === 'ALL' || r.series === series);
    const by = new Map<string, Row>();
    const acc = (dt: string, key: string, v: number) => {
      const r = by.get(dt) ?? { dt, _n: {} as Record<string, number> };
      r[key] = (r[key] ?? 0) + v; r._n[key] = (r._n[key] ?? 0) + 1; by.set(dt, r);
    };
    for (const h of data.hist) if (pick(h)) acc(h.dt, 'actual', h.y);
    for (const f of data.fc) if (pick(f)) { acc(f.dt, 'forecast', f.forecast); acc(f.dt, 'lo', f.lower_bound); acc(f.dt, 'hi', f.upper_bound); }
    const out = [...by.values()].sort((a, b) => a.dt.localeCompare(b.dt)).map((r) => {
      const o: Row = { dt: r.dt };
      for (const k of ['actual', 'forecast', 'lo', 'hi']) if (r[k] != null) o[k] = m.agg === 'avg' ? r[k] / r._n[k] : r[k];
      if (o.lo != null) o.band = [Math.max(0, o.lo), o.hi];
      return o;
    });
    const lastActual = [...out].reverse().find((r) => r.actual != null);
    if (lastActual) { lastActual.forecast = lastActual.actual; lastActual.band = [lastActual.actual, lastActual.actual]; }
    return out;
  }, [data, model, series]);

  const summary = useMemo(() => {
    const act = chart.filter((r) => r.actual != null).slice(-7);
    const fut = chart.filter((r) => r.actual == null && r.forecast != null);
    const a = act.reduce((s, r) => s + r.actual, 0) / (act.length || 1);
    const f = fut.reduce((s, r) => s + r.forecast, 0) / (fut.length || 1);
    return { a, f, pct: a ? ((f - a) / a) * 100 : 0, n: fut.length };
  }, [chart]);

  const metric = (name: string) => data?.metrics.find((x) => x.model === model && x.metric === name)?.value;
  const generated = data?.fc.find((f) => f.model === model)?.generated_at;

  const run = async (retrain: boolean) => {
    if (retrain && !confirm('Retrain all four Snowflake ML FORECAST models on the latest data? This takes about a minute and uses warehouse credits.')) return;
    setRunning(retrain ? 'retrain' : 'refresh'); setMsg(null);
    try {
      const r = await getJson<{ message: string }>('/api/predict/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ retrain }) });
      setMsg({ ok: true, text: r.message });
      await qc.invalidateQueries({ queryKey: ['predict'] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Refresh failed' }); }
    finally { setRunning(null); }
  };

  if (error) return <div className="p-6"><ErrorState error={error} onRetry={() => refetch()} /></div>;
  const m = MODELS[model];

  return (
    <div className="p-4 md:p-5 space-y-4 max-w-[1600px]">
      <div className="flex flex-wrap items-center gap-3 animate-rise">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight">Predictive intelligence</h1>
          <p className="text-[11.5px] text-muted-foreground">14-day forecasts from Snowflake ML <span className="font-mono">FORECAST</span> models trained in AHAN_DB.URBAN on synthetic history.</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {msg && <span className={cn('text-[11.5px]', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</span>}
          <Btn variant="outline" onClick={() => run(false)} disabled={!!running}>{running === 'refresh' ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}Refresh forecasts</Btn>
          <Btn variant="primary" onClick={() => run(true)} disabled={!!running}>{running === 'retrain' ? <Loader2 className="size-3 animate-spin" /> : <BrainCircuit className="size-3" />}Retrain models</Btn>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px overflow-hidden rounded border bg-border animate-rise">
        {(Object.keys(MODELS) as Model[]).map((k) => (
          <button key={k} onClick={() => { setModel(k); setSeries('ALL'); }} className={cn('relative bg-card px-4 py-3 text-left transition-colors hover:bg-[#121516]', model === k && 'bg-[#121516]')}>
            {model === k && <span className="absolute inset-x-0 top-0 h-[2px]" style={{ background: MODELS[k].color }} />}
            <div className="eyebrow">{MODELS[k].label}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{MODELS[k].what}</div>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_300px] gap-4">
        <Panel title={`${m.label} — history and 14-day forecast`} meta={m.unit}
          actions={<select value={series} onChange={(e) => setSeries(e.target.value)} className="h-7 max-w-[220px] rounded border bg-background px-2 text-[11.5px]" aria-label="Series">
            <option value="ALL">{m.agg === 'avg' ? 'City average (all series)' : 'City total (all series)'}</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>}>
          {isPending ? <Skel className="h-[320px]" /> : chart.length === 0 ? <Empty title="No forecast yet" hint="Run “Refresh forecasts” to generate predictions." /> : (
            <div className="h-[320px]"><ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#16191b" vertical={false} />
                <XAxis dataKey="dt" tick={{ fill: '#6f7774', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={fmt.day} minTickGap={40} />
                <YAxis tick={{ fill: '#6f7774', fontSize: 11 }} axisLine={false} tickLine={false} width={46} domain={['auto', 'auto']} tickFormatter={fmt.compact} />
                <Tooltip content={({ active, payload, label }) => <ChartTooltip active={active} label={label ? fmt.day(String(label)) : ''} payload={(payload ?? []).filter((p: any) => p.dataKey !== 'band').map((p: any) => ({ ...p, value: Math.round(p.value * 10) / 10 })) as any} />} />
                <Area dataKey="band" name="95% interval" stroke="none" fill={m.color} fillOpacity={0.12} isAnimationActive={false} />
                <Line dataKey="actual" name="Actual" stroke="#c9cfcc" strokeWidth={1.5} dot={false} isAnimationActive={false} />
                <Line dataKey="forecast" name="Forecast" stroke={m.color} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
                {chart.find((r) => r.actual == null) && <ReferenceLine x={chart.find((r) => r.actual == null)!.dt} stroke="#2a3033" label={{ value: 'forecast →', fill: '#6f7774', fontSize: 10, position: 'insideTopLeft' }} />}
              </ComposedChart>
            </ResponsiveContainer></div>
          )}
          {series === 'ALL' && <p className="mt-2 text-[10.5px] text-muted-foreground">The city-level interval is the {m.agg === 'avg' ? 'mean' : 'sum'} of per-series bounds, an approximation.</p>}
        </Panel>
        <div className="space-y-4">
          <Panel title="Outlook">
            {isPending ? <Skel className="h-24" /> : <>
              <div className="eyebrow">Next 14 days vs last 7 days</div>
              <div className="mt-2 flex items-baseline gap-2"><span className="text-[28px] font-semibold tnum">{fmt.n(summary.f, summary.f < 100 ? 1 : 0)}</span><Delta value={summary.pct} unit="%" invert={model !== 'RIDERSHIP'} /></div>
              <p className="mt-1 text-[11.5px] text-muted-foreground">Mean forecast vs recent mean of {fmt.n(summary.a, summary.a < 100 ? 1 : 0)} {m.unit}.</p>
            </>}
          </Panel>
          <Panel title={<span className="inline-flex items-center gap-1.5"><BrainCircuit className="size-3.5 text-primary" />Model</span>}>
            <div className="space-y-1.5 text-[12px]">
              <div className="flex justify-between"><span className="text-muted-foreground">Method</span><span>SNOWFLAKE.ML.FORECAST</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Object</span><span className="font-mono text-[11px]">FC_{model}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Training window</span><span>≈90 days, daily</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">MAPE (CV)</span><span className="tnum">{metric('MAPE') != null ? fmt.pct(metric('MAPE') * 100) : '—'}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">MAE (CV)</span><span className="tnum">{fmt.n(metric('MAE'), 2)}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">95% interval coverage</span><span className="tnum">{metric('COVERAGE_INTERVAL=0.95') != null ? fmt.pct(metric('COVERAGE_INTERVAL=0.95') * 100, 0) : '—'}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Generated</span><span className="font-mono text-[11px]">{generated ?? '—'}</span></div>
            </div>
            <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground">Metrics are Snowflake&apos;s cross-validation results on synthetic data. They show model fit to the simulation, not real-world accuracy.</p>
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Panel title="Civic issue escalation risk" meta="Open issues likely to breach category norms"
          actions={<span className="inline-flex items-center gap-1 rounded-[3px] border px-1.5 h-5 text-[10.5px] text-muted-foreground"><FlaskConical className="size-3" />Baseline · rules</span>} bodyClass="p-0">
          {isPending ? <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : data!.escalation.length === 0 ? <Empty title="No open issues" /> : (
            <div className="overflow-x-auto"><table className="w-full text-[12px]">
              <thead><tr className="border-b text-[10.5px] text-muted-foreground"><th className="px-4 py-2 text-left font-normal">Issue</th><th className="text-left font-normal">Severity</th><th className="px-2 text-right font-normal">Age / median</th><th className="px-4 text-right font-normal">Risk</th></tr></thead>
              <tbody>{data!.escalation.map((r) => (
                <tr key={r.issue_id} className="border-b border-border/50 hover:bg-white/[0.02]">
                  <td className="px-4 py-2"><a href={`/issues?q=${r.issue_id}`} className="hover:text-primary">{r.category}</a><div className="text-[10.5px] text-muted-foreground"><span className="font-mono">{r.issue_id}</span> · {r.area_name} · {r.status}</div></td>
                  <td><SevTag s={r.severity} /></td>
                  <td className="px-2 text-right tnum text-muted-foreground">{fmt.n(r.age_days, 1)}d / {fmt.n(r.median_days, 1)}d</td>
                  <td className="px-4 text-right"><span className="inline-flex items-center gap-2 tnum font-medium"><span className="h-1 w-12 rounded-full bg-[#15181a] overflow-hidden"><span className="block h-full" style={{ width: `${r.escalation_risk}%`, background: r.escalation_risk >= 75 ? '#f2667a' : '#f0b45a' }} /></span>{fmt.n(r.escalation_risk)}</span></td>
                </tr>))}</tbody>
            </table></div>
          )}
          <p className="px-4 py-2.5 text-[10.5px] text-muted-foreground border-t">Risk = 1 − e^(−0.7 × age ÷ category median resolution time), weighted by severity, +15 if already escalated. Not a trained model.</p>
        </Panel>
        <Panel title="Projected stress, 14 days" meta="Shifted by forecast congestion & intake"
          actions={<span className="inline-flex items-center gap-1 rounded-[3px] border px-1.5 h-5 text-[10.5px] text-muted-foreground"><FlaskConical className="size-3" />Baseline</span>} bodyClass="p-0">
          {isPending ? <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : (
            <div className="max-h-[440px] overflow-y-auto"><table className="w-full text-[12px]">
              <thead className="sticky top-0 bg-card"><tr className="border-b text-[10.5px] text-muted-foreground"><th className="px-4 py-2 text-left font-normal">Area</th><th className="px-2 text-right font-normal">Now</th><th className="px-2 text-right font-normal">Projected</th><th className="px-2 text-right font-normal">Change</th><th className="px-4 text-right font-normal">Congestion now → fc</th></tr></thead>
              <tbody>{data!.stress.map((r) => (
                <tr key={r.area_name} className="border-b border-border/50">
                  <td className="px-4 py-2">{r.area_name}</td>
                  <td className="px-2 text-right tnum text-muted-foreground">{fmt.n(r.current_stress, 1)}</td>
                  <td className="px-2 text-right tnum font-medium" style={{ color: stressColor(r.projected_stress) }}>{fmt.n(r.projected_stress, 1)}</td>
                  <td className="px-2 text-right"><Delta value={r.projected_stress - r.current_stress} invert /></td>
                  <td className="px-4 text-right tnum text-muted-foreground">{r.cong_fc == null ? 'no sensor' : `${fmt.n(r.cong_now, 1)} → ${fmt.n(r.cong_fc, 1)}`}</td>
                </tr>))}</tbody>
            </table></div>
          )}
          <p className="px-4 py-2.5 text-[10.5px] text-muted-foreground border-t">Uses the congestion and civic-intake ML forecasts as inputs to the stress formula; density and road capacity held constant.</p>
        </Panel>
      </div>
    </div>
  );
}
