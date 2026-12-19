'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Bot, ChevronLeft, ChevronRight, Droplets, Lightbulb, Loader2, MapPin, Search, Trash2, TrafficCone, Waves, Construction, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Btn, Empty, ErrorState, fmt, getJson, SevTag, Skel, StatusTag } from '@/components/kit';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type IssuesResp = { list: Row[]; total: Row; facets: Row[]; page: number; size: number };

const CATS = [
  { v: 'Road Damage', icon: Construction }, { v: 'Water Supply', icon: Droplets }, { v: 'Waste Management', icon: Trash2 },
  { v: 'Streetlight Failure', icon: Lightbulb }, { v: 'Drainage', icon: Waves }, { v: 'Traffic Signal Failure', icon: TrafficCone },
];
const SEVS = ['Critical', 'High', 'Medium', 'Low'];
const STATUSES = ['Open', 'In Progress', 'Escalated', 'Resolved'];
const COLS: { key: string; label: string; sort?: string; align?: 'right' }[] = [
  { key: 'priority', label: 'Priority', sort: 'priority', align: 'right' },
  { key: 'issue', label: 'Issue' },
  { key: 'area', label: 'Location', sort: 'area' },
  { key: 'severity', label: 'Severity', sort: 'severity' },
  { key: 'status', label: 'Status' },
  { key: 'impact', label: 'Est. impact', sort: 'impact', align: 'right' },
  { key: 'reported', label: 'Reported', sort: 'reported', align: 'right' },
];

function IssuesInner() {
  const sp = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [selected, setSelected] = useState<Row | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const n = new URLSearchParams(sp.toString());
      if (q) n.set('q', q); else n.delete('q');
      n.delete('page');
      if (n.toString() !== sp.toString()) router.replace(`/issues?${n}`, { scroll: false });
    }, 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const params = sp.toString();
  const { data, error, isPending, isFetching, refetch } = useQuery<IssuesResp>({
    queryKey: ['issues', params], queryFn: () => getJson(`/api/issues?${params}`), placeholderData: keepPreviousData,
  });

  const toggle = (key: string, v: string) => {
    const n = new URLSearchParams(sp.toString());
    const cur = n.getAll(key);
    n.delete(key);
    (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).forEach((x) => n.append(key, x));
    n.delete('page');
    router.replace(`/issues?${n}`, { scroll: false });
  };
  const set = (key: string, v: string | null) => {
    const n = new URLSearchParams(sp.toString());
    if (v == null) n.delete(key); else n.set(key, v);
    if (key !== 'page') n.delete('page');
    router.replace(`/issues?${n}`, { scroll: false });
  };
  const sort = sp.get('sort') ?? 'priority';
  const dir = sp.get('dir') ?? 'desc';
  const page = Number(sp.get('page') ?? 0);
  const onSort = (s: string) => {
    const n = new URLSearchParams(sp.toString());
    if (sort === s) n.set('dir', dir === 'desc' ? 'asc' : 'desc'); else { n.set('sort', s); n.set('dir', 'desc'); }
    router.replace(`/issues?${n}`, { scroll: false });
  };
  const active = ['category', 'severity', 'status', 'area', 'q', 'openOnly'].some((k) => sp.has(k));
  const t = data?.total;
  const pages = t ? Math.max(1, Math.ceil(t.n / (data!.size))) : 1;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Category strip */}
        <div className="grid grid-cols-3 lg:grid-cols-6 border-b shrink-0">
          {CATS.map((c) => {
            const f = data?.facets.find((x) => x.category === c.v);
            const on = sp.getAll('category').includes(c.v);
            return (
              <button key={c.v} onClick={() => toggle('category', c.v)}
                className={cn('group relative min-w-0 border-r last:border-r-0 px-4 py-3 text-left transition-colors hover:bg-white/[0.02]', on && 'bg-primary/[0.06]')}>
                {on && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-primary" />}
                <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground"><c.icon className={cn('size-3.5', on && 'text-primary')} strokeWidth={1.75} /><span className="truncate">{c.v}</span></div>
                <div className="mt-1.5 flex items-baseline gap-2">
                  <span className="text-[20px] font-semibold tnum">{f ? fmt.n(f.open) : '—'}</span>
                  <span className="text-[10.5px] text-muted-foreground">open</span>
                  <span className="ml-auto text-[10.5px] text-muted-foreground tnum" title="Median days to resolve">{f ? `${fmt.n(f.median_days, 1)}d med.` : ''}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 shrink-0">
          <div className="flex h-8 w-[280px] items-center gap-2 rounded border bg-background px-2.5 focus-within:ring-1 focus-within:ring-ring">
            <Search className="size-3.5 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ID, description, area…" className="flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground" aria-label="Search issues" />
            {q && <button onClick={() => setQ('')} aria-label="Clear"><X className="size-3 text-muted-foreground" /></button>}
          </div>
          <div className="flex items-center gap-1 pl-1">
            {SEVS.map((s) => <button key={s} onClick={() => toggle('severity', s)} className={cn('transition-opacity', sp.getAll('severity').length && !sp.getAll('severity').includes(s) && 'opacity-35')}><SevTag s={s} /></button>)}
          </div>
          <span className="mx-1 h-4 w-px bg-border" />
          <div className="flex items-center gap-0.5">
            {STATUSES.map((s) => (
              <button key={s} onClick={() => toggle('status', s)} className={cn('rounded px-2 h-6 text-[11px] border border-transparent transition-colors', sp.getAll('status').includes(s) ? 'border-border bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>{s}</button>
            ))}
          </div>
          <label className="ml-1 inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <input type="checkbox" checked={sp.get('openOnly') === '1'} onChange={(e) => set('openOnly', e.target.checked ? '1' : null)} className="accent-[#3ecf8e]" /> Unresolved only
          </label>
          {active && <Btn onClick={() => { setQ(''); router.replace('/issues'); }}>Clear filters</Btn>}
          <div className="ml-auto flex items-center gap-4 text-[11.5px] text-muted-foreground">
            {isFetching && <Loader2 className="size-3.5 animate-spin" />}
            {t && <>
              <span><span className="text-foreground tnum">{fmt.n(t.n)}</span> matching</span>
              <span><span className="text-foreground tnum">{fmt.n(t.open)}</span> unresolved</span>
              <span><span className="text-[#f2667a] tnum">{fmt.n(t.crit)}</span> critical</span>
              <span><span className="text-foreground tnum">{fmt.compact(t.affected)}</span> citizens affected</span>
            </>}
          </div>
        </div>

        {/* Table */}
        <div className="min-h-0 flex-1 overflow-auto">
          {error ? <ErrorState error={error} onRetry={() => refetch()} /> : (
            <table className="w-full text-[12px]">
              <thead className="sticky top-0 z-10 bg-background">
                <tr className="border-b text-[10.5px] text-muted-foreground">
                  {COLS.map((c) => (
                    <th key={c.key} className={cn('px-3 py-2 font-normal whitespace-nowrap', c.align === 'right' ? 'text-right' : 'text-left')}>
                      {c.sort ? (
                        <button onClick={() => onSort(c.sort!)} className={cn('inline-flex items-center gap-1 hover:text-foreground', sort === c.sort && 'text-foreground')}>
                          {c.label}{sort === c.sort && (dir === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                        </button>
                      ) : c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {isPending ? Array.from({ length: 12 }).map((_, i) => <tr key={i}><td colSpan={7} className="px-3 py-2"><Skel className="h-6" /></td></tr>)
                  : data!.list.length === 0 ? <tr><td colSpan={7}><Empty title="No issues match these filters" hint="Try removing a filter or broadening the search." /></td></tr>
                  : data!.list.map((r) => (
                    <tr key={r.issue_id} onClick={() => setSelected(r)} className={cn('cursor-pointer border-b border-border/50 transition-colors hover:bg-white/[0.025]', selected?.issue_id === r.issue_id && 'bg-primary/[0.06]')}>
                      <td className="px-3 py-2 text-right">
                        {r.status === 'Resolved' ? <span className="text-muted-foreground/60">—</span> : (
                          <span className="inline-flex items-center gap-2 tnum font-medium">
                            <span className="h-1 w-10 rounded-full bg-[#15181a] overflow-hidden"><span className="block h-full rounded-full" style={{ width: `${r.priority_score}%`, background: r.priority_score >= 80 ? '#f2667a' : r.priority_score >= 60 ? '#f0b45a' : '#3ecf8e' }} /></span>
                            {fmt.n(r.priority_score, 0)}
                          </span>)}
                      </td>
                      <td className="px-3 py-2 max-w-[360px]">
                        <div className="truncate">{r.description}</div>
                        <div className="text-[10.5px] text-muted-foreground"><span className="font-mono">{r.issue_id}</span> · {r.category}</div>
                      </td>
                      <td className="px-3"><div>{r.area_name}</div><div className="text-[10.5px] text-muted-foreground">{r.zone} · {Number(r.lat).toFixed(3)}, {Number(r.lon).toFixed(3)}</div></td>
                      <td className="px-3"><SevTag s={r.severity} /></td>
                      <td className="px-3"><StatusTag s={r.status} /></td>
                      <td className="px-3 text-right tnum">{fmt.n(r.est_affected_citizens)}</td>
                      <td className="px-3 text-right"><div className="font-mono text-[11px]">{r.reported_at}</div><div className="text-[10.5px] text-muted-foreground">{fmt.n(r.age_days, 1)}d {r.status === 'Resolved' ? 'to resolve' : 'open'}</div></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between border-t px-4 h-10 shrink-0 text-[11.5px] text-muted-foreground">
          <span>Page {page + 1} of {pages}</span>
          <div className="flex items-center gap-1">
            <Btn variant="outline" disabled={page === 0} onClick={() => set('page', String(page - 1))}><ChevronLeft className="size-3.5" />Prev</Btn>
            <Btn variant="outline" disabled={page + 1 >= pages} onClick={() => set('page', String(page + 1))}>Next<ChevronRight className="size-3.5" /></Btn>
          </div>
        </div>
      </div>

      {selected && <IssueDetail key={selected.issue_id} issue={selected} onClose={() => setSelected(null)}
        onUpdated={(u) => { setSelected({ ...selected, ...u }); qc.invalidateQueries({ queryKey: ['issues'] }); qc.invalidateQueries({ queryKey: ['overview'] }); qc.invalidateQueries({ queryKey: ['map'] }); }} />}
    </div>
  );
}

function IssueDetail({ issue, onClose, onUpdated }: { issue: Row; onClose: () => void; onUpdated: (u: Row) => void }) {
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [triage, setTriage] = useState<Row | null>(null);
  const [triaging, setTriaging] = useState(false);
  const [triageErr, setTriageErr] = useState<string | null>(null);

  const update = async (status: string) => {
    if (status === 'Resolved' && !confirm(`Mark ${issue.issue_id} as resolved? This writes to AHAN_DB.URBAN.CIVIC_ISSUES.`)) return;
    setSaving(status); setMsg(null);
    try {
      const r = await getJson<{ issue: Row }>('/api/issues/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: issue.issue_id, status }) });
      onUpdated(r.issue);
      setMsg({ ok: true, text: `Status set to ${status} in Snowflake.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Update failed' });
    } finally { setSaving(null); }
  };
  const runTriage = async () => {
    setTriaging(true); setTriageErr(null);
    try { setTriage(await getJson('/api/issues/triage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: issue.issue_id }) })); }
    catch (e) { setTriageErr(e instanceof Error ? e.message : 'Triage failed'); }
    finally { setTriaging(false); }
  };

  return (
    <aside className="w-[380px] shrink-0 border-l bg-[#0a0b0c] overflow-y-auto animate-in slide-in-from-right-4 fade-in duration-200">
      <div className="flex items-center gap-2 border-b px-4 h-11">
        <span className="font-mono text-[11.5px] text-muted-foreground">{issue.issue_id}</span>
        <button onClick={onClose} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="Close"><X className="size-4" /></button>
      </div>
      <div className="p-4 space-y-4">
        <div>
          <div className="flex items-center gap-2"><SevTag s={issue.severity} /><StatusTag s={issue.status} /></div>
          <h2 className="mt-2 text-[15px] font-medium leading-snug">{issue.description}</h2>
          <p className="mt-1 text-[11.5px] text-muted-foreground">{issue.category} · via {issue.channel}</p>
        </div>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded border bg-border">
          {[
            ['Priority score', issue.status === 'Resolved' ? '—' : fmt.n(issue.priority_score, 1)],
            ['Est. citizens affected', fmt.n(issue.est_affected_citizens)],
            ['Reported', issue.reported_at],
            [issue.status === 'Resolved' ? 'Resolved' : 'Age', issue.status === 'Resolved' ? (issue.resolved_at ?? '—') : `${fmt.n(issue.age_days, 1)} days`],
          ].map(([k, v]) => <div key={k} className="bg-[#0e1011] p-3"><div className="eyebrow">{k}</div><div className="mt-1 text-[13px] font-medium tnum">{v}</div></div>)}
        </div>
        <div className="flex items-start gap-2 text-[12px]">
          <MapPin className="mt-0.5 size-3.5 text-muted-foreground" />
          <div><div>{issue.area_name}, {issue.zone} zone</div><div className="font-mono text-[11px] text-muted-foreground">{Number(issue.lat).toFixed(5)}, {Number(issue.lon).toFixed(5)}</div></div>
        </div>
        <p className="text-[10.5px] leading-relaxed text-muted-foreground">Priority = severity weight + log(impact) + age (capped) + escalation and essential-service boosts, 0–100. Impact is a modelled estimate from severity, category and local density.</p>

        <div>
          <div className="eyebrow mb-2">Update status</div>
          <div className="grid grid-cols-2 gap-1.5">
            {STATUSES.map((s) => (
              <Btn key={s} variant={s === 'Resolved' ? 'primary' : 'outline'} disabled={!!saving || issue.status === s} onClick={() => update(s)} className="h-8">
                {saving === s && <Loader2 className="size-3 animate-spin" />}{issue.status === s ? `${s} (current)` : s}
              </Btn>
            ))}
          </div>
          {msg && <p className={cn('mt-2 text-[11.5px]', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</p>}
        </div>

        <div className="rounded border p-3">
          <div className="flex items-center gap-2">
            <Bot className="size-3.5 text-primary" /><span className="text-[12px] font-medium">AI triage</span>
            <Btn className="ml-auto" onClick={runTriage} disabled={triaging}>{triaging ? <><Loader2 className="size-3 animate-spin" />Analysing</> : triage ? 'Re-run' : 'Recommend action'}</Btn>
          </div>
          {triageErr && <p className="mt-2 text-[11.5px] text-destructive">{triageErr}</p>}
          {triaging && <div className="mt-3 space-y-1.5"><Skel className="h-3" /><Skel className="h-3 w-4/5" /></div>}
          {triage && !triaging && (
            <div className="mt-3 space-y-2 text-[12px]">
              <div className="flex gap-4"><div><div className="eyebrow">Department</div><div className="mt-0.5">{triage.department}</div></div><div><div className="eyebrow">Response window</div><div className="mt-0.5">{triage.response_window}</div></div></div>
              <p className="leading-relaxed text-foreground/85">{triage.assessment}</p>
              {triage.steps?.length > 0 && <ol className="list-decimal pl-4 space-y-0.5 text-foreground/85">{triage.steps.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>}
              <p className="text-[10.5px] text-muted-foreground">Cortex AI_COMPLETE · based on this record and area statistics (synthetic)</p>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function IssuesPage() {
  return <Suspense><IssuesInner /></Suspense>;
}
