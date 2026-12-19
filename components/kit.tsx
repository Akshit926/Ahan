'use client';

import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Inbox, RotateCw } from 'lucide-react';
import type React from 'react';
import { cn } from '@/lib/utils';

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Request failed (${r.status})`);
  return body as T;
}

export function useApi<T>(key: unknown[], url: string, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  return useQuery<T>({ queryKey: key, queryFn: () => getJson<T>(url), staleTime: 30_000, ...opts });
}

export function Panel({ title, meta, actions, children, className, bodyClass }: {
  title?: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClass?: string;
}) {
  return (
    <section className={cn('panel min-w-0 animate-rise', className)}>
      {(title || actions) && (
        <header className="flex items-center gap-3 border-b px-4 h-10">
          <h2 className="shrink-0 text-[12.5px] font-medium text-foreground/90">{title}</h2>
          {meta && <span className="min-w-0 truncate text-[11px] text-muted-foreground">{meta}</span>}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 whitespace-nowrap">{actions}</div>
        </header>
      )}
      <div className={cn('p-4', bodyClass)}>{children}</div>
    </section>
  );
}

export function Delta({ value, invert = false, unit = '', digits = 1 }: { value: number | null | undefined; invert?: boolean; unit?: string; digits?: number }) {
  if (value == null || Number.isNaN(value)) return <span className="text-muted-foreground">—</span>;
  const good = invert ? value < 0 : value > 0;
  const flat = Math.abs(value) < 0.05;
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 tnum text-[11.5px] font-medium', flat ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive')}>
      <Icon className="size-3" />
      {value > 0 ? '+' : ''}{value.toFixed(digits)}{unit}
    </span>
  );
}

export function Skel({ className }: { className?: string }) {
  return <div className={cn('shimmer rounded', className)} />;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
      <AlertTriangle className="size-5 text-destructive" />
      <p className="text-[12.5px] text-foreground/90">Couldn&apos;t load this data</p>
      <p className="text-[11.5px] text-muted-foreground max-w-sm">{error instanceof Error ? error.message : String(error)}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-1 inline-flex items-center gap-1.5 rounded border px-2.5 h-7 text-[11.5px] hover:bg-accent">
          <RotateCw className="size-3" /> Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center">
      <Inbox className="size-5 text-muted-foreground" />
      <p className="text-[12.5px]">{title}</p>
      {hint && <p className="text-[11.5px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Btn({ children, onClick, variant = 'ghost', disabled, className, title, type = 'button' }: {
  children: React.ReactNode; onClick?: () => void; variant?: 'ghost' | 'primary' | 'outline'; disabled?: boolean; className?: string; title?: string; type?: 'button' | 'submit';
}) {
  return (
    <button type={type} title={title} onClick={onClick} disabled={disabled}
      className={cn('inline-flex items-center justify-center gap-1.5 rounded h-7 px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring',
        variant === 'primary' && 'bg-primary text-primary-foreground hover:bg-primary/90',
        variant === 'outline' && 'border hover:bg-accent',
        variant === 'ghost' && 'text-muted-foreground hover:text-foreground hover:bg-accent',
        className)}>
      {children}
    </button>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded border p-0.5 bg-background/40">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={cn('h-6 px-2 rounded-[3px] text-[11px] transition-colors', value === o.value ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const SEV: Record<string, string> = {
  Critical: 'text-[#f2667a] bg-[#f2667a]/10 border-[#f2667a]/25',
  High: 'text-[#f0b45a] bg-[#f0b45a]/10 border-[#f0b45a]/25',
  Medium: 'text-[#6aa8ff] bg-[#6aa8ff]/10 border-[#6aa8ff]/25',
  Low: 'text-muted-foreground bg-accent border-border',
};
const STATUS: Record<string, string> = {
  Open: 'text-foreground', 'In Progress': 'text-[#6aa8ff]', Escalated: 'text-[#f2667a]', Resolved: 'text-success',
};
export function SevTag({ s }: { s: string }) {
  return <span className={cn('inline-flex items-center rounded-[3px] border px-1.5 h-[18px] text-[10.5px] font-medium', SEV[s] ?? SEV.Low)}>{s}</span>;
}
export function StatusTag({ s }: { s: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-[11.5px]', STATUS[s])}>
      <span className="size-1.5 rounded-full bg-current" />{s}
    </span>
  );
}

export function SyntheticBadge({ className }: { className?: string }) {
  return (
    <span title="All datasets in AHAN_DB.URBAN are generated demonstration data, not real measurements."
      className={cn('inline-flex items-center gap-1.5 rounded-[3px] border border-[#f0b45a]/30 bg-[#f0b45a]/8 px-1.5 h-5 text-[10.5px] font-medium text-[#f0b45a]', className)}>
      Synthetic data
    </span>
  );
}

export const fmt = {
  n: (v: unknown, d = 0) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d })),
  compact: (v: unknown) => (v == null ? '—' : new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(v))),
  pct: (v: unknown, d = 1) => (v == null ? '—' : `${Number(v).toFixed(d)}%`),
  day: (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
};

export function stressColor(v: number) {
  if (v >= 65) return '#f2667a';
  if (v >= 50) return '#f0b45a';
  if (v >= 35) return '#c7c46a';
  return '#3ecf8e';
}
export function aqiBand(v: number) {
  if (v <= 50) return { label: 'Good', color: '#3ecf8e' };
  if (v <= 100) return { label: 'Satisfactory', color: '#9bd46a' };
  if (v <= 200) return { label: 'Moderate', color: '#f0b45a' };
  if (v <= 300) return { label: 'Poor', color: '#f28a5a' };
  if (v <= 400) return { label: 'Very poor', color: '#f2667a' };
  return { label: 'Severe', color: '#c04d8f' };
}
