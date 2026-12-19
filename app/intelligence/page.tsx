'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { Area, AreaChart, Bar, CartesianGrid, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChartTooltip } from '@/components/chart-utils';
import { aqiBand, Delta, Empty, ErrorState, fmt, Panel, Seg, Skel, stressColor, useApi } from '@/components/kit';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type Intel = { heat: Row[]; trend: Row[]; areas: Row[]; bottlenecks: Row[]; transitWeekly: Row[]; issueMix: Row[]; aqHourly: Row[]; peakHours: Row[] };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const AX = { tick: { fill: '#6f7774', fontSize: 11 }, axisLine: false, tickLine: false } as const;

function heatColor(v: number) {
  const stops = [[0, [17, 24, 22]], [25, [26, 92, 66]], [45, [62, 207, 142]], [60, [240, 180, 90]], [75, [242, 102, 122]], [100, [255, 170, 190]]] as const;
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i], t = (v - a) / (b - a);
      return `rgb(${ca.map((c, j) => Math.round(c + (cb[j] - c) * t)).join(',')})`;
    }
  }
  return 'rgb(255,170,190)';
}

function HeatStrip({ data }: { data: Row[] }) {
  const grid = useMemo(() => { const g: Record<string, number> = {}; for (const r of data) g[`${r.dow}-${r.hr}`] = r.cong; return g; }, [data]);
  const [hover, setHover] = useState<{ d: number; h: number; v: number } | null>(null);
  return (
    <div>
      <div className="grid grid-cols-[36px_repeat(24,minmax(0,1fr))] gap-[3px]">
        <span />
        {Array.from({ length: 24 }).map((_, h) => <span key={h} className="text-center font-mono text-[9.5px] text-muted-foreground">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
        {DOW.map((d, di) => (
          <Fragment key={d}>
            <span className="text-[10.5px] text-muted-foreground self-center">{d}</span>
            {Array.from({ length: 24 }).map((_, h) => {
              const v = grid[`${di + 1}-${h}`] ?? 0;
              return <span key={`${d}${h}`} onMouseEnter={() => setHover({ d: di, h, v })} onMouseLeave={() => setHover(null)}
                className="h-6 rounded-[2px] transition-transform hover:scale-110 hover:ring-1 hover:ring-white/30" style={{ background: heatColor(v), animation: `rise 500ms ${(di * 24 + h) * 3}ms both` }} />;
            })}
          </Fragment>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 text-[11px] text-muted-foreground">
        <span className="h-1.5 w-32 rounded-full" style={{ background: `linear-gradient(90deg, ${[10, 30, 45, 60, 75, 95].map(heatColor).join(',')})` }} />
        <span>0 → 100 congestion index</span>
        <span className="ml-auto font-mono">{hover ? `${DOW[hover.d]} ${String(hover.h).padStart(2, '0')}:00 → ${hover.v.toFixed(1)}` : 'Hover a cell'}</span>
      </div>
    </div>
  );
}

function IntelInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const area = sp.get('area');
  const { data, error, isPending, refetch, isFetching } = useApi<Intel>(['intel', area ?? 'ALL'], `/api/intelligence${area ? `?area=${area}` : ''}`);
  const all = useApi<Intel>(['intel', 'ALL'], '/api/intelligence');
  const areas = all.data?.areas ?? data?.areas ?? [];
  const current = areas.find((a) => a.area_id === area);
  const [sortKey, setSortKey] = useState<string>('infra_stress');
  const [trendMetric, setTrendMetric] = useState<'cong' | 'aqi' | 'issues'>('cong');
  const setArea = (id: string | null) => router.replace(id ? `/intelligence?area=${id}` : '/intelligence', { scroll: false });

  const sorted = [...areas].sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1));
  const transit = useMemo(() => {
    const m = new Map<string, Row>();
    for (const r of data?.transitWeekly ?? []) { const x = m.get(r.wk) ?? { wk: r.wk }; x[r.mode] = Math.round(r.daily); m.set(r.wk, x); }
    return [...m.values()];
  }, [data]);
  const mix = useMemo(() => {
    const cats = [...new Set((data?.issueMix ?? []).map((r) => r.category))].sort();
    const zones = [...new Set((data?.issueMix ?? []).map((r) => r.zone))].sort();
    const g: Record<string, Row> = {}; let max = 1;
    for (const r of data?.issueMix ?? []) { g[`${r.category}|${r.zone}`] = r; max = Math.max(max, r.n); }
    return { cats, zones, g, max };
  }, [data]);

  return (
    <div className="p-4 md:p-5 space-y-4 max-w-[1600px]">
      <div className="flex flex-wrap items-center gap-3 animate-rise">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight">{current ? current.area_name : 'All of Pune'}</h1>
          <p className="text-[11.5px] text-muted-foreground">{current ? `${current.zone} zone · ${fmt.compact(current.population)} residents · ${fmt.n(current.density)}/km²` : '24 areas · 21 monitored corridors · 16 AQ stations · 26 transit stations'}</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {isFetching && <span className="text-[11px] text-muted-foreground">Updating…</span>}
          <select value={area ?? ''} onChange={(e) => setArea(e.target.value || null)} aria-label="Area"
            className="h-8 rounded border bg-background px-2 text-[12px] outline-none focus:ring-1 focus:ring-ring">
            <option value="">All areas</option>
            {[...areas].sort((a, b) => a.area_name.localeCompare(b.area_name)).map((a) => <option key={a.area_id} value={a.area_id}>{a.area_name}</option>)}
          </select>
        </div>
      </div>

      {error ? <ErrorState error={error} onRetry={() => refetch()} /> : <>
        {current && (
          <div className="panel grid grid-cols-2 md:grid-cols-6 divide-x animate-rise">
            {[
              ['Infra stress', fmt.n(current.infra_stress, 1), stressColor(current.infra_stress)],
              ['Congestion 7d', current.cong == null ? 'No sensor' : fmt.n(current.cong, 1)],
              ['Δ vs 30d ago', current.cong_delta == null ? '—' : <Delta value={current.cong_delta} invert />],
              ['AQI 7d', current.aqi == null ? 'No station' : fmt.n(current.aqi), current.aqi ? aqiBand(current.aqi).color : undefined],
              ['Transit access', `${fmt.n(current.transit_access)}/100`],
              ['Open issues', `${fmt.n(current.open_issues)} · ${fmt.n(current.open_high)} high+`],
            ].map(([k, v, c], i) => (
              <div key={i} className="px-4 py-3"><div className="eyebrow">{k}</div><div className="mt-1.5 text-[18px] font-semibold tnum" style={{ color: c as string }}>{v}</div></div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-4">
          <Panel title="Congestion pattern by hour and weekday" meta="Last 28 days">
            {isPending ? <Skel className="h-[210px]" /> : data!.heat.length === 0 ? <Empty title="No traffic sensors in this area" hint="Choose an area with a monitored corridor." /> : <HeatStrip data={data!.heat} />}
          </Panel>
          <Panel title="Peak-hour analysis" meta="Avg congestion & hourly volume · 14 days">
            {isPending ? <Skel className="h-[210px]" /> : data!.peakHours.length === 0 ? <Empty title="No traffic data" /> : (
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={data!.peakHours} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#16191b" vertical={false} />
                    <XAxis dataKey="hr" {...AX} tickFormatter={(h) => String(h).padStart(2, '0')} interval={2} />
                    <YAxis yAxisId="l" {...AX} width={30} />
                    <YAxis yAxisId="r" orientation="right" {...AX} width={40} tickFormatter={fmt.compact} />
                    <Tooltip content={<ChartTooltip />} labelFormatter={(h) => `${String(h).padStart(2, '0')}:00`} />
                    <Bar yAxisId="r" dataKey="volume" name="Vehicles/h" fill="#1e2a26" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    <Line yAxisId="l" dataKey="cong" name="Congestion" stroke="#3ecf8e" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                    <Line yAxisId="l" dataKey="speed" name="Speed km/h" stroke="#6aa8ff" strokeWidth={1.25} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>
        </div>

        <Panel title="Historical trend" meta="Daily, 90 days" actions={<Seg value={trendMetric} onChange={setTrendMetric} options={[{ value: 'cong', label: 'Congestion' }, { value: 'aqi', label: 'Air quality' }, { value: 'issues', label: 'Civic reports' }]} />}>
          {isPending ? <Skel className="h-[220px]" /> : (() => {
            const color = { cong: '#3ecf8e', aqi: '#f0b45a', issues: '#b28cff' }[trendMetric];
            const has = data!.trend.some((r) => r[trendMetric] != null);
            if (!has) return <Empty title="No readings for this metric in this area" hint="This area has no sensor of this type; switch metric or area." />;
            return (
              <div className="h-[220px]"><ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data!.trend} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <defs><linearGradient id="tr" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={0.25} /><stop offset="1" stopColor={color} stopOpacity={0} /></linearGradient></defs>
                  <CartesianGrid stroke="#16191b" vertical={false} />
                  <XAxis dataKey="dt" {...AX} tickFormatter={fmt.day} minTickGap={50} />
                  <YAxis {...AX} width={36} domain={['auto', 'auto']} />
                  <Tooltip content={<ChartTooltip />} labelFormatter={(l) => fmt.day(String(l))} />
                  <Area type="monotone" dataKey={trendMetric} name={{ cong: 'Congestion', aqi: 'AQI', issues: 'Reports' }[trendMetric]} stroke={color} fill="url(#tr)" strokeWidth={1.5} isAnimationActive={false} connectNulls />
                </AreaChart>
              </ResponsiveContainer></div>
            );
          })()}
        </Panel>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel title="Bottleneck identification" meta="Corridors ranked by peak-hour volume/capacity · 14 days" bodyClass="p-0">
            {isPending ? <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : data!.bottlenecks.length === 0 ? <Empty title="No monitored corridors here" /> : (
              <div className="overflow-x-auto"><table className="w-full text-[12px]">
                <thead><tr className="text-[10.5px] text-muted-foreground border-b"><th className="text-left font-normal px-4 py-2">Corridor</th><th className="text-right font-normal px-2">Peak V/C</th><th className="text-right font-normal px-2">Peak km/h</th><th className="text-right font-normal px-2">Sat. h/day</th><th className="text-right font-normal px-4">Worst hour</th></tr></thead>
                <tbody>{data!.bottlenecks.map((b) => (
                  <tr key={b.corridor_id} className="border-b border-border/50 hover:bg-white/[0.02]">
                    <td className="px-4 py-2"><div className="truncate max-w-[240px]">{b.corridor_name}</div><div className="text-[10.5px] text-muted-foreground">{b.area_name} · {b.lanes} lanes</div></td>
                    <td className="px-2 text-right tnum"><span className={cn('inline-flex items-center gap-1.5', b.peak_vc >= 0.9 && 'text-[#f0b45a]', b.peak_vc >= 1 && 'text-[#f2667a]')}>
                      <span className="h-1 w-12 rounded-full bg-[#15181a] overflow-hidden"><span className="block h-full" style={{ width: `${Math.min(100, b.peak_vc * 85)}%`, background: 'currentColor' }} /></span>{fmt.n(b.peak_vc, 2)}</span></td>
                    <td className="px-2 text-right tnum text-muted-foreground">{fmt.n(b.peak_speed, 1)}</td>
                    <td className="px-2 text-right tnum text-muted-foreground">{fmt.n(b.hours_over_90_per_day, 1)}</td>
                    <td className="px-4 text-right font-mono text-muted-foreground">{b.worst_hour == null ? '—' : `${String(b.worst_hour).padStart(2, '0')}:00`}</td>
                  </tr>))}</tbody>
              </table></div>
            )}
          </Panel>
          <Panel title="Pollution pattern" meta="AQI by hour of day · 14 days">
            {isPending ? <Skel className="h-[230px]" /> : data!.aqHourly.length === 0 ? <Empty title="No air-quality station in this area" hint="Nearest-station readings are not interpolated." /> : (
              <div className="h-[240px]"><ResponsiveContainer width="100%" height="100%">
                <LineChart data={data!.aqHourly} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#16191b" vertical={false} />
                  <XAxis dataKey="hr" {...AX} tickFormatter={(h) => String(h).padStart(2, '0')} interval={2} />
                  <YAxis {...AX} width={36} domain={['auto', 'auto']} />
                  <Tooltip content={<ChartTooltip />} labelFormatter={(h) => `${String(h).padStart(2, '0')}:00`} />
                  <Line dataKey="aqi" name="AQI" stroke="#f0b45a" strokeWidth={1.75} dot={false} isAnimationActive={false} />
                  <Line dataKey="pm25" name="PM2.5 µg/m³" stroke="#f2667a" strokeWidth={1.25} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer></div>
            )}
          </Panel>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Panel title="Public transport demand" meta="Avg daily boardings by week">
            {isPending ? <Skel className="h-[230px]" /> : transit.length === 0 ? <Empty title="No transit stations in this area" hint="This gap is itself a signal: see transit access in the risk table." /> : (
              <div className="h-[240px]"><ResponsiveContainer width="100%" height="100%">
                <AreaChart data={transit} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#16191b" vertical={false} />
                  <XAxis dataKey="wk" {...AX} tickFormatter={fmt.day} minTickGap={40} />
                  <YAxis {...AX} width={44} tickFormatter={fmt.compact} />
                  <Tooltip content={<ChartTooltip />} labelFormatter={(l) => `Week of ${fmt.day(String(l))}`} />
                  <Legend wrapperStyle={{ fontSize: 11, color: '#8b9390' }} iconSize={8} />
                  <Area dataKey="Metro" stackId="1" stroke="#6aa8ff" fill="#6aa8ff" fillOpacity={0.25} isAnimationActive={false} />
                  <Area dataKey="Bus" stackId="1" stroke="#3ecf8e" fill="#3ecf8e" fillOpacity={0.18} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer></div>
            )}
          </Panel>
          <Panel title="Civic issue distribution" meta="Reports by category × zone · 90 days (open in brackets)">
            {isPending ? <Skel className="h-[230px]" /> : mix.cats.length === 0 ? <Empty title="No civic reports" /> : (
              <div className="overflow-x-auto"><table className="w-full text-[11.5px]">
                <thead><tr><th />{mix.zones.map((z) => <th key={z} className="px-1 pb-2 text-center font-normal text-[10.5px] text-muted-foreground">{z}</th>)}</tr></thead>
                <tbody>{mix.cats.map((c) => (
                  <tr key={c}><td className="pr-3 py-[3px] text-muted-foreground whitespace-nowrap">{c}</td>
                    {mix.zones.map((z) => { const r = mix.g[`${c}|${z}`]; const t = r ? r.n / mix.max : 0; return (
                      <td key={z} className="p-[2px]"><div className="flex h-8 items-center justify-center rounded-[3px] tnum" style={{ background: `rgba(178,140,255,${0.05 + t * 0.5})` }}>
                        {r ? <span>{r.n}<span className="ml-1 text-[10px] text-muted-foreground">({r.open})</span></span> : '–'}</div></td>); })}
                  </tr>))}</tbody>
              </table></div>
            )}
          </Panel>
        </div>

        <Panel title="Area comparison & risk scoring" meta="Click a row to focus · sort by any metric" bodyClass="p-0"
          actions={<Seg value={sortKey as any} onChange={setSortKey as any} options={[{ value: 'infra_stress', label: 'Stress' }, { value: 'cong', label: 'Congestion' }, { value: 'aqi', label: 'AQI' }, { value: 'density', label: 'Density' }, { value: 'open_issues', label: 'Issues' }, { value: 'boardings', label: 'Ridership' }]} />}>
          {all.isPending && !areas.length ? <div className="p-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : (
            <div className="overflow-x-auto"><table className="w-full text-[12px]">
              <thead><tr className="text-[10.5px] text-muted-foreground border-b">
                {['Area', 'Zone', 'Risk score', 'Density /km²', 'Congestion', 'Δ 30d', 'Peak V/C', 'AQI', 'Transit access', 'Daily riders', 'Open issues'].map((h, i) => <th key={h} className={cn('font-normal py-2 px-3', i < 2 ? 'text-left' : 'text-right')}>{h}</th>)}
              </tr></thead>
              <tbody>{sorted.map((a) => (
                <tr key={a.area_id} onClick={() => setArea(a.area_id)} className={cn('border-b border-border/50 cursor-pointer hover:bg-white/[0.025]', a.area_id === area && 'bg-primary/[0.06]')}>
                  <td className="px-3 py-2 font-medium">{a.area_name}</td>
                  <td className="px-3 text-muted-foreground">{a.zone}</td>
                  <td className="px-3 text-right"><span className="inline-flex items-center gap-2 tnum"><span className="h-1.5 w-14 rounded-full bg-[#15181a] overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${a.infra_stress}%`, background: stressColor(a.infra_stress) }} /></span>{fmt.n(a.infra_stress, 1)}</span></td>
                  <td className="px-3 text-right tnum text-muted-foreground">{fmt.n(a.density)}</td>
                  <td className="px-3 text-right tnum">{a.cong == null ? <span className="text-muted-foreground/60">no sensor</span> : fmt.n(a.cong, 1)}</td>
                  <td className="px-3 text-right"><Delta value={a.cong_delta} invert /></td>
                  <td className="px-3 text-right tnum">{fmt.n(a.peak_vc, 2)}</td>
                  <td className="px-3 text-right tnum" style={{ color: a.aqi ? aqiBand(a.aqi).color : undefined }}>{a.aqi == null ? <span className="text-muted-foreground/60">no station</span> : fmt.n(a.aqi)}</td>
                  <td className="px-3 text-right tnum">{fmt.n(a.transit_access)}</td>
                  <td className="px-3 text-right tnum text-muted-foreground">{fmt.compact(a.boardings)}</td>
                  <td className="px-3 text-right tnum">{fmt.n(a.open_issues)}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Panel>
      </>}
    </div>
  );
}

export default function IntelligencePage() {
  return <Suspense><IntelInner /></Suspense>;
}
