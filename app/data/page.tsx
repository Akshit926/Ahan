'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Database, Eye, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { Btn, Empty, ErrorState, fmt, Panel, Skel, useApi } from '@/components/kit';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type D = { reg: Row[]; fresh: Row[]; quality: Row[] };

function bytes(b: number) { if (!b) return '—'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(1)} ${u[i]}`; }
function lag(min: number | null | undefined, cadence: string) {
  if (min == null) return { text: 'Static reference', ok: true };
  const sla = cadence === 'Hourly' ? 120 : cadence === 'Daily' ? 60 * 36 : 60 * 24;
  const text = min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
  return { text, ok: min <= sla };
}

export default function DataPage() {
  const qc = useQueryClient();
  const { data, error, isPending, refetch, isFetching } = useApi<D>(['data'], '/api/data');
  const [preview, setPreview] = useState<string | null>(null);

  if (error) return <div className="p-6"><ErrorState error={error} onRetry={() => refetch()} /></div>;
  const totalRows = data?.reg.reduce((s, r) => s + (r.row_count ?? 0), 0) ?? 0;
  const totalBytes = data?.reg.reduce((s, r) => s + (r.bytes ?? 0), 0) ?? 0;
  const passed = data?.quality.filter((q) => q.failed === 0).length ?? 0;
  const coverageChecks = new Set(['Area has a traffic sensor', 'Area has an air-quality station']);

  return (
    <div className="p-4 md:p-5 space-y-4 max-w-[1600px]">
      <div className="flex flex-wrap items-center gap-3 animate-rise">
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight">Data & administration</h1>
          <p className="text-[11.5px] text-muted-foreground">Datasets in <span className="font-mono">AHAN_DB.URBAN</span>, their sources, freshness and quality checks, computed live in Snowflake.</p>
        </div>
        <Btn variant="outline" className="ml-auto" disabled={isFetching} onClick={async () => { qc.setQueryData(['data'], await (await fetch('/api/data?fresh=1')).json()); }}>
          <RefreshCw className={cn('size-3', isFetching && 'animate-spin')} />Re-run checks
        </Btn>
      </div>

      <div className="rounded border border-[#f0b45a]/25 bg-[#f0b45a]/[0.05] px-4 py-3 text-[12px] leading-relaxed animate-rise">
        <span className="font-medium text-[#f0b45a]">All datasets are synthetic.</span>{' '}
        <span className="text-foreground/80">They were generated in Snowflake by <span className="font-mono text-[11px]">sql/01_setup.sql</span> to demonstrate the platform. Locality names and approximate coordinates are real; populations, sensor readings, ridership and grievances are simulated. Replace them by loading real feeds (PMC grievance portal, CPCB CAAQMS, PMPML/Maha-Metro AFC, ITMS loop detectors) into the same table contracts.</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-px overflow-hidden rounded border bg-border animate-rise">
        {[
          ['Datasets', data ? fmt.n(data.reg.length) : null],
          ['Total records', data ? fmt.n(totalRows) : null],
          ['Storage', data ? bytes(totalBytes) : null],
          ['Quality checks passing', data ? `${passed} / ${data.quality.length}` : null],
        ].map(([k, v]) => <div key={k as string} className="bg-card px-4 py-3"><div className="eyebrow">{k}</div><div className="mt-1.5 text-[22px] font-semibold tnum">{v ?? <Skel className="h-6 w-20" />}</div></div>)}
      </div>

      <Panel title="Dataset catalog" meta="Row counts and sizes from INFORMATION_SCHEMA" bodyClass="p-0">
        {isPending ? <div className="p-4 space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skel key={i} className="h-8" />)}</div> : data!.reg.length === 0 ? <Empty title="No datasets registered" /> : (
          <div className="overflow-x-auto"><table className="w-full text-[12px]">
            <thead><tr className="border-b text-[10.5px] text-muted-foreground">
              {['Dataset', 'Domain', 'Source', 'Cadence', 'Records', 'Size', 'Freshness', 'Ingestion', ''].map((h, i) => <th key={i} className={cn('px-3 py-2 font-normal', i === 4 || i === 5 ? 'text-right' : 'text-left')}>{h}</th>)}
            </tr></thead>
            <tbody>{data!.reg.map((r) => {
              const f = data!.fresh.find((x) => x.t === r.table_name);
              const l = lag(f?.lag_min, r.refresh_cadence);
              return (
                <tr key={r.table_name} className="border-b border-border/50 hover:bg-white/[0.02]">
                  <td className="px-3 py-2.5"><div className="font-medium">{r.display_name}</div><div className="font-mono text-[10.5px] text-muted-foreground">{r.table_name}</div></td>
                  <td className="px-3 text-muted-foreground">{r.domain}</td>
                  <td className="px-3 max-w-[260px]"><div className="truncate text-muted-foreground" title={r.source}>{r.source}</div>{r.is_synthetic && <span className="text-[10px] text-[#f0b45a]">synthetic</span>}</td>
                  <td className="px-3 text-muted-foreground">{r.refresh_cadence}</td>
                  <td className="px-3 text-right tnum">{fmt.n(r.row_count)}</td>
                  <td className="px-3 text-right tnum text-muted-foreground">{bytes(r.bytes)}</td>
                  <td className="px-3"><div className={cn('inline-flex items-center gap-1.5', l.ok ? 'text-foreground' : 'text-[#f0b45a]')}><span className={cn('size-1.5 rounded-full', l.ok ? 'bg-primary' : 'bg-[#f0b45a]')} />{l.text}</div>{f?.latest && <div className="font-mono text-[10.5px] text-muted-foreground">{f.latest}</div>}</td>
                  <td className="px-3"><div className="text-muted-foreground">Batch load</div><div className="font-mono text-[10.5px] text-muted-foreground">altered {r.last_altered}</div></td>
                  <td className="px-3 text-right"><Btn onClick={() => setPreview(r.table_name)}><Eye className="size-3" />Inspect</Btn></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Panel>

      <Panel title="Data quality" meta="Rule checks executed against each table" bodyClass="p-0">
        {isPending ? <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : (
          <div className="grid md:grid-cols-2">
            {data!.quality.map((q, i) => {
              const ok = q.failed === 0;
              const cov = coverageChecks.has(q.check_name);
              return (
                <div key={i} className={cn('flex items-center gap-3 px-4 py-2.5 border-b border-border/50', i % 2 === 0 && 'md:border-r')}>
                  {ok ? <CheckCircle2 className="size-4 text-primary" /> : <CircleAlert className={cn('size-4', cov ? 'text-[#f0b45a]' : 'text-destructive')} />}
                  <div className="min-w-0 flex-1"><div className="text-[12px]">{q.check_name}</div><div className="font-mono text-[10.5px] text-muted-foreground">{q.t}</div></div>
                  <div className="text-right text-[11.5px] tnum">
                    {ok ? <span className="text-muted-foreground">{fmt.n(q.total)} rows pass</span> : <span className={cov ? 'text-[#f0b45a]' : 'text-destructive'}>{fmt.n(q.failed)} / {fmt.n(q.total)} {cov ? 'not covered' : 'failing'}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {preview && <Preview table={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function Preview({ table, onClose }: { table: string; onClose: () => void }) {
  const { data, error, isPending, refetch } = useApi<{ columns: Row[]; rows: Row[] }>(['preview', table], `/api/data/preview?table=${table}`);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 animate-in fade-in" onClick={onClose}>
      <div className="h-full w-[min(1000px,92vw)] border-l bg-[#0a0b0c] flex flex-col animate-in slide-in-from-right-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b px-4 h-11 shrink-0">
          <Database className="size-3.5 text-primary" /><span className="font-mono text-[12px]">AHAN_DB.URBAN.{table}</span>
          <span className="text-[11px] text-muted-foreground">· latest 50 rows</span>
          <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Close"><X className="size-4" /></button>
        </div>
        {error ? <ErrorState error={error} onRetry={() => refetch()} /> : isPending ? <div className="p-4 space-y-2">{Array.from({ length: 10 }).map((_, i) => <Skel key={i} className="h-6" />)}</div> : (
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="flex flex-wrap gap-1 border-b p-3">
              {data!.columns.map((c) => <span key={c.column_name} className="rounded-[3px] border px-1.5 py-0.5 font-mono text-[10.5px]"><span>{c.column_name}</span> <span className="text-muted-foreground">{c.data_type}</span></span>)}
            </div>
            <table className="w-full text-[11.5px]">
              <thead className="sticky top-0 bg-[#0a0b0c]"><tr className="border-b">{data!.columns.map((c) => <th key={c.column_name} className="px-3 py-2 text-left font-mono font-normal text-[10.5px] text-muted-foreground whitespace-nowrap">{c.column_name}</th>)}</tr></thead>
              <tbody>{data!.rows.map((r, i) => (
                <tr key={i} className="border-b border-border/40">{data!.columns.map((c) => { const v = r[c.column_name.toLowerCase()]; return <td key={c.column_name} className={cn('px-3 py-1.5 whitespace-nowrap', typeof v === 'number' && 'text-right tnum')}>{v == null ? <span className="text-muted-foreground/50">null</span> : String(v)}</td>; })}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
