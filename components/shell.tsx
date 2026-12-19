'use client';

import { Activity, BrainCircuit, Database, LayoutGrid, Map, MessageSquareText, TrafficCone, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type React from 'react';
import { useEffect, useState } from 'react';
import { SyntheticBadge } from '@/components/kit';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Overview', icon: LayoutGrid, key: 'G O' },
  { href: '/map', label: 'Live City Map', icon: Map, key: 'G M' },
  { href: '/intelligence', label: 'Urban Intelligence', icon: Activity, key: 'G U' },
  { href: '/issues', label: 'Civic Issues', icon: TrafficCone, key: 'G C' },
  { href: '/analyst', label: 'AI City Analyst', icon: MessageSquareText, key: 'G A' },
  { href: '/predict', label: 'Predictive', icon: TrendingUp, key: 'G P' },
  { href: '/data', label: 'Data & Admin', icon: Database, key: 'G D' },
];

function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  return <span className="font-mono text-[11px] text-muted-foreground tnum">{now.toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>;
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const current = NAV.find((n) => (n.href === '/' ? path === '/' : path.startsWith(n.href)));
  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="hidden md:flex w-[212px] shrink-0 flex-col border-r bg-[#0a0b0c]">
        <div className="flex items-center gap-2.5 px-4 h-12 border-b">
          <svg viewBox="0 0 64 64" className="size-6"><path d="M14 46 L32 14 L50 46" fill="none" stroke="#3ecf8e" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round"/><path d="M21 36 H43" stroke="#3ecf8e" strokeWidth="4" strokeLinecap="round" opacity=".55"/></svg>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-[0.18em]">AHAN</div>
            <div className="text-[10px] text-muted-foreground">Urban Intelligence</div>
          </div>
        </div>
        <div className="px-3 pt-3 pb-1 eyebrow">City</div>
        <div className="mx-3 mb-2 flex items-center gap-2 rounded border px-2.5 h-8 text-[12px]">
          <span className="size-1.5 rounded-full bg-primary live-dot" /> Pune
          <span className="ml-auto text-[10.5px] text-muted-foreground">PMC · PCMC</span>
        </div>
        <nav className="flex flex-col gap-px px-2 py-2">
          {NAV.map((n) => {
            const active = current?.href === n.href;
            return (
              <Link key={n.href} href={n.href}
                className={cn('group relative flex items-center gap-2.5 rounded px-2.5 h-8 text-[12.5px] transition-colors',
                  active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-accent/60')}>
                {active && <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded bg-primary" />}
                <n.icon className={cn('size-[15px]', active ? 'text-primary' : '')} strokeWidth={1.75} />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto p-3 border-t space-y-2">
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <BrainCircuit className="size-3.5 text-primary" strokeWidth={1.75} /> Snowflake Cortex
          </div>
          <div className="font-mono text-[10.5px] text-muted-foreground/80">AHAN_DB.URBAN</div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 h-12 border-b px-4 md:px-5 shrink-0 bg-background/80 backdrop-blur">
          <nav className="md:hidden flex gap-1 overflow-x-auto">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={cn('p-1.5 rounded', current?.href === n.href ? 'bg-accent text-primary' : 'text-muted-foreground')} aria-label={n.label}>
                <n.icon className="size-4" />
              </Link>
            ))}
          </nav>
          <div className="hidden md:flex items-center gap-2 text-[12.5px]">
            <span className="text-muted-foreground">Pune</span>
            <span className="text-muted-foreground/50">/</span>
            <span>{current?.label}</span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <SyntheticBadge />
            <Clock />
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}
