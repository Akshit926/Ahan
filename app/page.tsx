'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, CloudFog, Cpu, RefreshCw, Sparkles, TrafficCone, Wind } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from '@/components/chart-utils';
import { CountUp } from '@/components/count-up';
import { Btn, Delta, Empty, ErrorState, fmt, getJson, Panel, Seg, Skel, stressColor, useApi } from '@/components/kit';
import { Spark } from '@/components/spark';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type Overview = { kpis: Row; daily: Row[]; areas: Row[]; alerts: Row[] };

const METRICS = {
  congestion: { label: 'Congestion', key: 'congestion', color: '#3ecf8e', unit: 'index' },
  aqi: { label: 'AQI', key: 'aqi', color: '#f0b45a', unit: 'AQI' },
  boardings: { label: 'Ridership', key: 'boardings', color: '#6aa8ff', unit: 'boardings/day' },
  reported: { label: 'Civic intake', key: 'reported', color: '#b28cff', unit: 'issues/day' },
} as const;

function HealthGauge({ value }: { value: number }) {
  const r = 52, c = 2 * Math.PI * r, arc = c * 0.75, filled = arc * Math.max(0, Math.min(1, value / 100));
  return (
    <svg viewBox="0 0 128 128" className="size-[148px] -rotate-[225deg]">
      <circle cx="64" cy="64" r={r} fill="none" stroke="#1a1e20" strokeWidth="6" strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
      <circle cx="64" cy="64" r={r} fill="none" stroke={value >= 60 ? '#3ecf8e' : value >= 45 ? '#f0b45a' : '#f2667a'} strokeWidth="6"
        strokeDasharray={`${filled} ${c}`} strokeLinecap="round" style={{ transition: 'stroke-dasharray 1s cubic-bezier(.2,.7,.2,1)' }} />
      {Array.from({ length: 31 }).map((_, i) => {
        const a = (i / 30) * 270 * (Math.PI / 180);
        return <line key={i} x1={64 + Math.cos(a) * 60} y1={64 + Math.sin(a) * 60} x2={64 + Math.cos(a) * (i % 5 ? 58 : 56)} y2={64 + Math.sin(a) * (i % 5 ? 58 : 56)} stroke="#2a3033" strokeWidth="1" />;
      })}
    </svg>
  );
}

function Kpi({ label, value, unit, delta, invert, spark, color, icon: Icon, hint, digits = 0 }: {
  label: string; value: number; unit?: string; delta?: number | null; invert?: boolean; spark: number[]; color: string; icon: any; hint: string; digits?: number;
}) {
  return (
    <div className="group relative min-w-0 px-4 py-3.5 border-r last:border-r-0 hover:bg-white/[0.015] transition-colors" title={hint}>
      <div className="flex items-center gap-1.5 eyebrow whitespace-nowrap"><Icon className="size-3" strokeWidth={1.75} />{label}</div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="text-[26px] leading-none font-semibold tracking-tight tnum"><CountUp value={value} format={(n) => fmt.n(n, digits)} /></span>
        {unit && <span className="text-[11px] text-muted-foreground">{unit}</span>}
      </div>
      <div className="mt-1.5 truncate whitespace-nowrap text-[11px] text-muted-foreground">{delta != null ? <><Delta value={delta} invert={invert} /> <span className="ml-0.5">{label === 'Issue resolution' ? 'vs prior cohort' : 'vs prior 7d'}</span></> : hint}</div>
      <div className="mt-2"><Spark values={spark} color={color} w={150} h={24} /></div>
    </div>
  );
}

function Summary() {
  const qc = useQueryClient();
  const q = useApi<{ text: string; generatedAt: string; model: string }>(['summary'], '/api/summary');
  const [busy, setBusy] = useState(false);
  const regenerate = async () => {
    setBusy(true);
    try {
      qc.setQueryData(['summary'], await getJson('/api/summary?fresh=1'));
    } catch (e) {
      qc.setQueryData(['summary'], undefined);
      await q.refetch();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title={<span className="inline-flex items-center gap-1.5"><Sparkles className="size-3.5 text-primary" />Executive brief</span>}
      meta={q.data ? `Generated ${new Date(q.data.generatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : undefined}
      actions={<Btn onClick={regenerate} disabled={busy || q.isFetching} title="Regenerate with Cortex"><RefreshCw className={cn('size-3', (busy || q.isFetching) && 'animate-spin')} />Regenerate</Btn>}>
      {q.isPending || busy ? (
        <div className="space-y-2"><Skel className="h-3 w-full" /><Skel className="h-3 w-[92%]" /><Skel className="h-3 w-[85%]" /><Skel className="h-3 w-[60%]" /><p className="pt-2 text-[11px] text-muted-foreground">Cortex is reading today&apos;s city data…</p></div>
      ) : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-3">
          {q.data!.text.split(/\n\s*\n/).map((p, i) => <p key={i} className="text-[12.5px] leading-[1.65] text-foreground/85">{p}</p>)}
          <div className="flex items-center gap-1.5 pt-1 text-[10.5px] text-muted-foreground"><Cpu className="size-3" />{q.data!.model} · grounded on synthetic AHAN_DB data</div>
        </div>
      )}
    </Panel>
  );
}

export default function OverviewPage() {
  const { data, error, isPending, refetch } = useApi<Overview>(['overview'], '/api/overview');
  const [metric, setMetric] = useState<keyof typeof METRICS>('congestion');

  if (error) return <div className="p-6"><ErrorState error={error} onRetry={() => refetch()} /></div>;

  const k = data?.kpis;
  const daily = data?.daily ?? [];
  const last14 = daily.slice(-14);
  const resolutionSpark = last14.map((d) => d.resolved);
  const m = METRICS[metric];
  const top = (data?.areas ?? []).slice(0, 10);

  return (
    <div className="p-4 md:p-5 space-y-4 max-w-[1600px]">
      {/* Hero */}
      <section className="panel grid-bg relative overflow-hidden animate-rise">
        <div className="grid grid-cols-1 2xl:grid-cols-[340px_1fr]">
          <div className="relative flex items-center gap-5 px-5 py-5 border-b 2xl:border-b-0 2xl:border-r">
            {isPending ? <Skel className="size-[148px] rounded-full" /> : (
              <div className="relative">
                <HealthGauge value={k!.health} />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[44px] font-semibold leading-none tracking-tighter tnum"><CountUp value={k!.health} format={(n) => n.toFixed(0)} /></span>
                  <span className="mt-1 text-[10px] text-muted-foreground">of 100</span>
                </div>
              </div>
            )}
            <div className="min-w-0">
              <div className="eyebrow">City health score</div>
              <div className="mt-1.5 text-[15px] font-medium leading-snug">
                {isPending ? <Skel className="h-4 w-40" /> : k!.health >= 60 ? 'Stable, with pockets of strain' : k!.health >= 45 ? 'Under moderate strain' : 'Under heavy strain'}
              </div>
              <div className="mt-2 text-[11.5px] text-muted-foreground">{k && <><Delta value={k.health - k.healthPrev} /> vs prior week</>}</div>
              <p className="mt-3 text-[10.5px] leading-relaxed text-muted-foreground/80">Composite of congestion (25%), AQI (25%), infra stress (20%), transit on-time (15%), 7-day issue resolution (15%). 7-day windows except resolution.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-5 min-w-0">
            {isPending ? Array.from({ length: 5 }).map((_, i) => <div key={i} className="p-4 border-r"><Skel className="h-3 w-20" /><Skel className="mt-3 h-7 w-16" /><Skel className="mt-3 h-5 w-full" /></div>) : <>
              <Kpi label="Congestion index" value={k!.congestion} delta={k!.congestion - k!.congestionPrev} invert spark={last14.map((d) => d.congestion)} color="#3ecf8e" icon={TrafficCone} hint="Avg of 21 corridors, 0–100" unit="/100" digits={1} />
              <Kpi label="Air quality" value={k!.aqi} delta={k!.aqi - k!.aqiPrev} invert spark={last14.map((d) => d.aqi)} color="#f0b45a" icon={Wind} hint="PM2.5-based AQI, 16 stations" unit="AQI" />
              <Kpi label="Infra stress" value={k!.stress} spark={(data!.areas as Row[]).map((a) => a.infra_stress).sort((a, b) => b - a)} color="#f2667a" icon={AlertOctagon} hint="Mean across 24 areas (distribution →)" unit="/100" digits={1} />
              <Kpi label="Transit on-time" value={k!.transit} delta={k!.transit - k!.transitPrev} spark={last14.map((d) => d.on_time)} color="#6aa8ff" icon={CloudFog} hint="Metro + PMPML" unit="%" digits={1} />
              <Kpi label="Issue resolution" value={k!.resolution} delta={k!.resolutionPrev != null ? k!.resolution - k!.resolutionPrev : null} spark={resolutionSpark} color="#b28cff" icon={Sparkles} hint="Resolved ≤7 days, reports 14–44d old" unit="%" digits={1} />
            </>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t px-5 h-9 text-[11px] text-muted-foreground">
          {k && <>
            <span><span className="text-foreground tnum">{fmt.n(k.openIssues)}</span> open civic issues</span>
            <span><span className="text-[#f2667a] tnum">{fmt.n(k.openCritical)}</span> critical</span>
            <span><span className="text-foreground tnum">{fmt.compact(k.riders)}</span> transit boardings/day</span>
            <span><span className="text-foreground tnum">{fmt.n(k.speed, 1)}</span> km/h avg corridor speed</span>
            <span className="ml-auto font-mono">sensor data through {String(k.latest).slice(0, 16).replace('T', ' ')}</span>
          </>}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-4">
        <div className="space-y-4 min-w-0">
          <Panel title="60-day trend" meta={`${m.unit} · daily`} actions={<Seg value={metric} onChange={setMetric} options={Object.entries(METRICS).map(([v, o]) => ({ value: v as keyof typeof METRICS, label: o.label }))} />}>
            {isPending ? <Skel className="h-[240px] w-full" /> : daily.length === 0 ? <Empty title="No daily data" /> : (
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={daily} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
                    <defs><linearGradient id="ov" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={m.color} stopOpacity={0.28} /><stop offset="1" stopColor={m.color} stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid stroke="#16191b" vertical={false} />
                    <XAxis dataKey="dt" tickFormatter={fmt.day} tick={{ fill: '#6f7774', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={40} />
                    <YAxis tick={{ fill: '#6f7774', fontSize: 11 }} axisLine={false} tickLine={false} width={44} domain={['auto', 'auto']} tickFormatter={(v) => fmt.compact(v)} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(l) => fmt.day(String(l))} cursor={{ stroke: '#2a3033' }} />
                    <Area isAnimationActive={false} type="monotone" dataKey={m.key} name={m.label} stroke={m.color} strokeWidth={1.5} fill="url(#ov)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <Panel title="Where the stress concentrates" meta="Infrastructure stress score, 0–100 · click an area to analyse"
            actions={<Link href="/intelligence" className="text-[11.5px] text-muted-foreground hover:text-foreground">All areas →</Link>}>
            {isPending ? <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : (
              <div className="divide-y divide-border/60">
                <div className="grid grid-cols-[150px_1fr_64px_64px_64px_64px] gap-3 pb-2 text-[10.5px] text-muted-foreground">
                  <span>Area</span><span>Stress</span><span className="text-right">Cong.</span><span className="text-right">AQI</span><span className="text-right">Open</span><span className="text-right">Δ cong 30d</span>
                </div>
                {top.map((a, i) => (
                  <Link key={a.area_id} href={`/intelligence?area=${a.area_id}`} className="grid grid-cols-[150px_1fr_64px_64px_64px_64px] items-center gap-3 py-2 text-[12px] hover:bg-white/[0.02] -mx-2 px-2 rounded">
                    <span className="truncate"><span className="mr-2 font-mono text-[10.5px] text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>{a.area_name}</span>
                    <span className="flex items-center gap-2">
                      <span className="relative h-1.5 flex-1 rounded-full bg-[#15181a] overflow-hidden">
                        <span className="absolute inset-y-0 left-0 rounded-full animate-grow-x" style={{ width: `${a.infra_stress}%`, background: stressColor(a.infra_stress), animationDelay: `${i * 40}ms` }} />
                      </span>
                      <span className="w-9 text-right tnum font-medium">{fmt.n(a.infra_stress, 1)}</span>
                    </span>
                    <span className="text-right tnum text-muted-foreground">{fmt.n(a.cong, 1)}</span>
                    <span className="text-right tnum text-muted-foreground">{fmt.n(a.aqi)}</span>
                    <span className="text-right tnum text-muted-foreground">{fmt.n(a.open_issues)}</span>
                    <span className="text-right"><Delta value={a.cong_delta} invert /></span>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-4 min-w-0">
          <Summary />
          <Panel title="Live alerts" meta="Last 24 hours" bodyClass="p-0">
            {isPending ? <div className="p-4 space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skel key={i} className="h-10" />)}</div>
              : data!.alerts.length === 0 ? <Empty title="No active alerts" hint="All monitored thresholds are within limits." /> : (
              <ul className="divide-y max-h-[460px] overflow-y-auto">
                {data!.alerts.map((a, i) => (
                  <li key={i} className="flex gap-3 px-4 py-2.5 hover:bg-white/[0.015]">
                    <span className={cn('mt-1 size-1.5 shrink-0 rounded-full', a.level === 'critical' ? 'bg-[#f2667a]' : 'bg-[#f0b45a]')} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] leading-snug truncate" title={a.title}>{a.title}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted-foreground"><span className="uppercase tracking-wide">{a.kind}</span> · {a.area} · <span className="font-mono">{a.at}</span></p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
