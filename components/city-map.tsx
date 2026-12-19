'use client';

import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { Construction, Crosshair, Gauge, Layers, MapPin, Search, TrainFront, Wind, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { aqiBand, ErrorState, fmt, SevTag, stressColor, useApi } from '@/components/kit';
import { cn } from '@/lib/utils';

type Row = Record<string, any>;
type Feature = { type: 'Feature'; geometry: { type: 'Point'; coordinates: number[] }; properties: Row };
type FC = { type: 'FeatureCollection'; features: Feature[] };
type MapData = { areas: Row[]; corridors: Row[]; transit: Row[]; aq: Row[]; issues: Row[] };

const LAYERS = [
  { id: 'congestion', label: 'Traffic congestion', icon: Gauge, color: '#f2667a', hint: 'Heat + corridor markers' },
  { id: 'bottleneck', label: 'Road bottlenecks', icon: Construction, color: '#f0b45a', hint: 'Peak V/C ≥ 0.90' },
  { id: 'transit', label: 'Transit stations', icon: TrainFront, color: '#6aa8ff', hint: 'Metro + PMPML hubs' },
  { id: 'issues', label: 'Civic complaints', icon: MapPin, color: '#b28cff', hint: 'Open issues by severity' },
  { id: 'pollution', label: 'Pollution hotspots', icon: Wind, color: '#f0b45a', hint: 'AQI, last 24h' },
  { id: 'stress', label: 'Infrastructure stress', icon: Layers, color: '#3ecf8e', hint: 'Area composite score' },
] as const;
type LayerId = (typeof LAYERS)[number]['id'];

const LAYER_IDS: Record<LayerId, string[]> = {
  congestion: ['cong-heat', 'cong-pt'],
  bottleneck: ['bn-ring', 'bn-label'],
  transit: ['tr-pt', 'tr-label'],
  issues: ['iss-heat', 'iss-pt'],
  pollution: ['aq-halo', 'aq-pt', 'aq-label'],
  stress: ['st-pt', 'st-label'],
};

const fc = (features: Feature[]): FC => ({ type: 'FeatureCollection', features });
const pt = (r: Row, props: Row): Feature => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties: props });

function congAt(c: Row, hour: number | null) {
  return hour == null ? c.cong_7d : (c.hourly?.[hour] ?? c.cong_7d);
}

export default function CityMap() {
  const { data, error, isPending, refetch } = useApi<MapData>(['map'], '/api/map');
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const labels = useRef<maplibregl.Marker[]>([]);
  const [ready, setReady] = useState(false);
  const [on, setOn] = useState<Record<LayerId, boolean>>({ congestion: true, bottleneck: true, transit: true, issues: false, pollution: false, stress: true });
  const [hour, setHour] = useState<number | null>(null);
  const [sel, setSel] = useState<{ kind: string; p: Row } | null>(null);
  const [query, setQuery] = useState('');
  const [sevFilter, setSevFilter] = useState<string[]>(['Critical', 'High', 'Medium', 'Low']);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!el.current || map.current) return;
    // The bundler moves MapLibre's module, so serve its worker from /public (copied by `prebuild`).
    maplibregl.setWorkerUrl(new URL('maplibre-gl-worker.mjs', document.baseURI.replace(/[^/]*$/, '')).href);
    const m = new maplibregl.Map({
      container: el.current,
      style: {
        version: 8,
        sources: {
          base: { type: 'raster', tiles: ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png', 'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'], tileSize: 256, attribution: '© OpenStreetMap contributors © CARTO' },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#0b0d0e' } },
          { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 0.85, 'raster-saturation': -0.6, 'raster-brightness-max': 0.85 } },
        ],
      },
      bounds: [[73.72, 18.44], [73.99, 18.66]],
      fitBoundsOptions: { padding: { top: 70, bottom: 40, left: 300, right: 40 } },
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    m.on('error', (e: any) => { if (String(e?.error?.message ?? '').match(/tile|fetch|load/i)) setTilesFailed(true); });
    m.on('load', () => setReady(true));
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  const geo = useMemo(() => {
    if (!data) return null;
    return {
      corridors: fc(data.corridors.map((c) => pt(c, { ...c, hourly: undefined, cong: congAt(c, hour), bottleneck: c.peak_vc >= 0.9 }))),
      transit: fc(data.transit.map((t) => pt(t, t))),
      issues: fc(data.issues.filter((i) => sevFilter.includes(i.severity)).map((i) => pt(i, { ...i, w: { Critical: 1, High: 0.7, Medium: 0.4, Low: 0.2 }[i.severity as string] ?? 0.3 }))),
      aq: fc(data.aq.map((a) => pt(a, { ...a, color: aqiBand(a.aqi).color }))),
      areas: fc(data.areas.map((a) => pt(a, { ...a, color: stressColor(a.infra_stress) }))),
    };
  }, [data, hour, sevFilter]);

  // Create sources & layers once, then update data.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !geo) return;
    const upsert = (id: string, d: FC) => {
      const s = m.getSource(id) as GeoJSONSource | undefined;
      if (s) s.setData(d as never); else m.addSource(id, { type: 'geojson', data: d as never });
    };
    upsert('corridors', geo.corridors); upsert('transit', geo.transit); upsert('issues', geo.issues); upsert('aq', geo.aq); upsert('areas', geo.areas);
    if (m.getLayer('st-pt')) return;
    m.addLayer({ id: 'st-pt', type: 'circle', source: 'areas', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['interpolate', ['linear'], ['get', 'population'], 80000, 14, 430000, 30], 14, ['interpolate', ['linear'], ['get', 'population'], 80000, 40, 430000, 90]],
      'circle-color': ['get', 'color'], 'circle-opacity': 0.10, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 1, 'circle-stroke-opacity': 0.55 } });
    m.addLayer({ id: 'iss-heat', type: 'heatmap', source: 'issues', maxzoom: 15, paint: {
      'heatmap-weight': ['get', 'w'], 'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 14, 14, 30], 'heatmap-intensity': 0.9,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.3, 'rgba(178,140,255,0.25)', 0.6, 'rgba(178,140,255,0.55)', 1, 'rgba(232,210,255,0.85)'],
      'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 12, 0.9, 14.5, 0.2] } });
    m.addLayer({ id: 'iss-pt', type: 'circle', source: 'issues', minzoom: 11.5, paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 11.5, 2, 15, 5],
      'circle-color': ['match', ['get', 'severity'], 'Critical', '#f2667a', 'High', '#f0b45a', 'Medium', '#6aa8ff', '#8b9390'],
      'circle-stroke-color': '#08090a', 'circle-stroke-width': 0.75 } });
    m.addLayer({ id: 'cong-heat', type: 'heatmap', source: 'corridors', paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'cong'], 10, 0, 90, 1],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 40, 14, 120], 'heatmap-intensity': 1.6,
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, 'rgba(62,207,142,0.18)', 0.45, 'rgba(240,180,90,0.35)', 0.7, 'rgba(242,102,122,0.5)', 1, 'rgba(255,140,160,0.7)'],
      'heatmap-opacity': 0.9 } });
    m.addLayer({ id: 'aq-halo', type: 'circle', source: 'aq', paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['interpolate', ['linear'], ['get', 'aqi'], 80, 16, 260, 40], 14, ['interpolate', ['linear'], ['get', 'aqi'], 80, 60, 260, 150]],
      'circle-color': ['get', 'color'], 'circle-opacity': 0.16, 'circle-blur': 0.6 } });
    m.addLayer({ id: 'aq-pt', type: 'circle', source: 'aq', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#08090a', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'bn-ring', type: 'circle', source: 'corridors', filter: ['==', ['get', 'bottleneck'], true], paint: {
      'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#f0b45a', 'circle-stroke-width': 1.5, 'circle-stroke-opacity': 0.9 } });
    m.addLayer({ id: 'cong-pt', type: 'circle', source: 'corridors', paint: {
      'circle-radius': ['interpolate', ['linear'], ['get', 'cong'], 10, 4, 90, 9],
      'circle-color': ['interpolate', ['linear'], ['get', 'cong'], 20, '#3ecf8e', 45, '#f0b45a', 70, '#f2667a'],
      'circle-stroke-color': '#08090a', 'circle-stroke-width': 1.5 } });
    m.addLayer({ id: 'tr-pt', type: 'circle', source: 'transit', paint: {
      'circle-radius': ['match', ['get', 'mode'], 'Metro', 5, 4],
      'circle-color': ['match', ['get', 'mode'], 'Metro', '#6aa8ff', '#0b0d0e'],
      'circle-stroke-color': '#6aa8ff', 'circle-stroke-width': ['match', ['get', 'mode'], 'Metro', 1.5, 1.5] } });
    // Area names as HTML markers: symbol layers would need a remote glyph server.
    for (const f of geo.areas.features) {
      const div = document.createElement('div');
      div.className = 'pointer-events-none select-none text-[10.5px] font-medium tracking-wide text-[#c9cfcc]/80 [text-shadow:0_1px_2px_#000] translate-y-[14px]';
      div.textContent = f.properties.area_name;
      labels.current.push(new maplibregl.Marker({ element: div, anchor: 'top' }).setLngLat(f.geometry.coordinates as [number, number]).addTo(m));
    }
    const kinds: [string, string][] = [['cong-pt', 'corridor'], ['bn-ring', 'corridor'], ['tr-pt', 'transit'], ['iss-pt', 'issue'], ['aq-pt', 'aq'], ['st-pt', 'area']];
    for (const [layer, kind] of kinds) {
      m.on('click', layer, (e) => { const f = e.features?.[0]; if (f) { setSel({ kind, p: f.properties as Row }); } });
      m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''));
    }
  }, [ready, geo]);

  useEffect(() => {
    const m = map.current;
    if (!m || !ready || !m.getLayer('st-pt')) return;
    for (const [k, ids] of Object.entries(LAYER_IDS)) for (const id of ids) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on[k as LayerId] ? 'visible' : 'none');
    for (const l of labels.current) l.getElement().style.display = on.stress ? '' : 'none';
  }, [on, ready, geo]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !data) return [];
    return [
      ...data.areas.filter((a) => a.area_name.toLowerCase().includes(q)).map((a) => ({ kind: 'area', name: a.area_name, sub: 'Area', p: a })),
      ...data.corridors.filter((c) => c.corridor_name.toLowerCase().includes(q)).map((c) => ({ kind: 'corridor', name: c.corridor_name, sub: c.area_name, p: c })),
      ...data.transit.filter((t) => t.station_name.toLowerCase().includes(q)).map((t) => ({ kind: 'transit', name: t.station_name, sub: `${t.mode} · ${t.area_name}`, p: t })),
    ].slice(0, 8);
  }, [query, data]);

  const fly = (p: Row, kind: string) => {
    map.current?.flyTo({ center: [p.lon, p.lat], zoom: 13.6, speed: 1.4 });
    setSel({ kind, p: kind === 'corridor' ? { ...p, cong: congAt(p, hour) } : p });
    setQuery('');
  };

  const counts = data && {
    congestion: data.corridors.length, bottleneck: data.corridors.filter((c) => c.peak_vc >= 0.9).length, transit: data.transit.length,
    issues: data.issues.filter((i) => sevFilter.includes(i.severity)).length, pollution: data.aq.length, stress: data.areas.length,
  };

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="h-full w-full" />
      {(isPending || !ready) && !error && <div className="absolute inset-0 grid place-items-center bg-[#0b0d0e]/60 text-[12px] text-muted-foreground">Loading city layers from Snowflake…</div>}
      {error && <div className="absolute inset-0 grid place-items-center bg-background/80"><ErrorState error={error} onRetry={() => refetch()} /></div>}
      {tilesFailed && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 glass px-3 py-1.5 text-[11px] text-muted-foreground">Basemap tiles unavailable from this network; data layers are unaffected.</div>}

      {/* Layer panel */}
      <div className="absolute left-3 top-3 w-[264px] glass animate-rise">
        <div className="flex items-center gap-2 border-b border-white/5 px-3 h-9"><Layers className="size-3.5 text-primary" /><span className="text-[12px] font-medium">Intelligence layers</span></div>
        <div className="p-1.5">
          {LAYERS.map((l) => (
            <button key={l.id} onClick={() => setOn((s) => ({ ...s, [l.id]: !s[l.id] }))}
              className={cn('flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left transition-colors hover:bg-white/[0.04]', !on[l.id] && 'opacity-50')}>
              <span className={cn('grid size-6 place-items-center rounded border', on[l.id] ? 'border-white/10 bg-white/[0.04]' : 'border-transparent')}>
                <l.icon className="size-3.5" style={{ color: l.color }} strokeWidth={1.75} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] leading-tight">{l.label}</span>
                <span className="block text-[10.5px] text-muted-foreground">{l.hint}</span>
              </span>
              <span className="font-mono text-[10.5px] text-muted-foreground tnum">{counts?.[l.id] ?? '–'}</span>
              <span className={cn('h-3.5 w-6 rounded-full p-[2px] transition-colors', on[l.id] ? 'bg-primary/80' : 'bg-white/10')}>
                <span className={cn('block size-2.5 rounded-full bg-white transition-transform', on[l.id] && 'translate-x-2.5')} />
              </span>
            </button>
          ))}
        </div>
        {on.issues && (
          <div className="border-t border-white/5 px-3 py-2">
            <div className="eyebrow mb-1.5">Complaint severity</div>
            <div className="flex flex-wrap gap-1">
              {['Critical', 'High', 'Medium', 'Low'].map((s) => (
                <button key={s} onClick={() => setSevFilter((f) => (f.includes(s) ? f.filter((x) => x !== s) : [...f, s]))} className={cn(!sevFilter.includes(s) && 'opacity-35')}><SevTag s={s} /></button>
              ))}
            </div>
          </div>
        )}
        <div className="border-t border-white/5 px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="eyebrow">Congestion time</span>
            <span className="font-mono text-[11px] text-primary">{hour == null ? '7-day avg' : `${String(hour).padStart(2, '0')}:00`}</span>
          </div>
          <input type="range" min={-1} max={23} value={hour ?? -1} onChange={(e) => setHour(Number(e.target.value) < 0 ? null : Number(e.target.value))}
            className="mt-2 w-full accent-[#3ecf8e]" aria-label="Hour of day" />
          <div className="mt-0.5 flex justify-between font-mono text-[9.5px] text-muted-foreground"><span>avg</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
        </div>
      </div>

      {/* Search */}
      <div className="absolute left-1/2 top-3 w-[min(420px,calc(100%-600px))] min-w-[240px] -translate-x-1/2">
        <div className="glass flex items-center gap-2 px-3 h-9">
          <Search className="size-3.5 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an area, corridor or station…" className="flex-1 bg-transparent text-[12px] outline-none placeholder:text-muted-foreground" />
          <button onClick={() => map.current?.fitBounds([[73.72, 18.44], [73.99, 18.66]], { padding: { top: 70, bottom: 40, left: 300, right: 40 } })} title="Reset view" className="text-muted-foreground hover:text-foreground"><Crosshair className="size-3.5" /></button>
        </div>
        {matches.length > 0 && (
          <ul className="glass mt-1 overflow-hidden py-1">
            {matches.map((r) => (
              <li key={r.kind + r.name}><button onClick={() => fly(r.p, r.kind)} className="flex w-full items-center justify-between px-3 py-1.5 text-left text-[12px] hover:bg-white/[0.05]">
                <span>{r.name}</span><span className="text-[10.5px] text-muted-foreground">{r.sub}</span></button></li>
            ))}
          </ul>
        )}
      </div>

      {/* Legend */}
      <div className="absolute bottom-3 left-3 glass px-3 py-2.5 text-[10.5px]">
        <div className="eyebrow mb-1.5">Legend</div>
        <div className="flex items-center gap-2"><span className="h-1.5 w-24 rounded-full" style={{ background: 'linear-gradient(90deg,#3ecf8e,#f0b45a,#f2667a)' }} /><span className="text-muted-foreground">congestion / stress low → high</span></div>
        <div className="mt-1.5 flex items-center gap-3 text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-[#6aa8ff]" />Metro</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full border border-[#6aa8ff]" />Bus hub</span>
          <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-full border border-[#f0b45a]" />Bottleneck</span>
        </div>
      </div>

      {/* Detail drawer */}
      {sel && (
        <div className="absolute right-3 top-3 w-[300px] glass animate-in fade-in slide-in-from-right-2">
          <div className="flex items-center gap-2 border-b border-white/5 px-3 h-9">
            <span className="eyebrow">{{ corridor: 'Corridor', transit: 'Transit station', issue: 'Civic issue', aq: 'Air-quality station', area: 'Area' }[sel.kind]}</span>
            <button onClick={() => setSel(null)} className="ml-auto text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
          </div>
          <Detail kind={sel.kind} p={sel.p} hour={hour} />
        </div>
      )}
    </div>
  );
}

function KV({ k, v, accent }: { k: string; v: React.ReactNode; accent?: string }) {
  return <div className="flex items-center justify-between py-1 text-[12px]"><span className="text-muted-foreground">{k}</span><span className="tnum font-medium" style={{ color: accent }}>{v}</span></div>;
}

function Detail({ kind, p, hour }: { kind: string; p: Row; hour: number | null }) {
  const body = (() => {
    switch (kind) {
      case 'corridor': return <>
        <h3 className="text-[14px] font-medium">{p.corridor_name}</h3><p className="text-[11px] text-muted-foreground">{p.area_name} · {p.lanes} lanes · {fmt.n(p.capacity_vph)} veh/h capacity</p>
        <div className="mt-2 divide-y divide-white/5">
          <KV k={hour == null ? 'Congestion (7d avg)' : `Congestion at ${hour}:00`} v={`${fmt.n(p.cong, 1)} / 100`} accent={p.cong >= 60 ? '#f2667a' : p.cong >= 40 ? '#f0b45a' : '#3ecf8e'} />
          <KV k="Peak-hour V/C" v={fmt.n(p.peak_vc, 2)} accent={p.peak_vc >= 0.9 ? '#f0b45a' : undefined} />
          <KV k="Peak speed" v={`${fmt.n(p.peak_speed, 1)} km/h`} />
          <KV k="Latest reading" v={fmt.n(p.latest, 1)} />
        </div>
        {String(p.bottleneck) === 'true' && <p className="mt-2 text-[11px] text-[#f0b45a]">Saturated in peak hours — flagged as a bottleneck.</p>}
      </>;
      case 'transit': return <>
        <h3 className="text-[14px] font-medium">{p.station_name}</h3><p className="text-[11px] text-muted-foreground">{p.mode} · {p.line} · {p.area_name}</p>
        <div className="mt-2 divide-y divide-white/5"><KV k="Avg daily boardings (7d)" v={fmt.n(p.boardings)} /><KV k="On-time performance" v={fmt.pct(p.on_time)} /></div>
      </>;
      case 'issue': return <>
        <div className="flex items-center gap-2"><SevTag s={p.severity} /><span className="font-mono text-[11px] text-muted-foreground">{p.issue_id}</span></div>
        <h3 className="mt-1.5 text-[13.5px] font-medium">{p.category}</h3><p className="text-[12px] text-foreground/80">{p.description}</p>
        <div className="mt-2 divide-y divide-white/5"><KV k="Area" v={p.area_name} /><KV k="Status" v={p.status} /><KV k="Priority" v={fmt.n(p.priority_score, 1)} /><KV k="Reported" v={<span className="font-mono text-[11px]">{p.reported_at}</span>} /></div>
        <a href={`/issues?q=${encodeURIComponent(p.issue_id)}`} className="mt-2 inline-block text-[11.5px] text-primary hover:underline">Open in issue monitor →</a>
      </>;
      case 'aq': { const b = aqiBand(p.aqi); return <>
        <h3 className="text-[14px] font-medium">{p.station_name}</h3><p className="text-[11px] text-muted-foreground">{p.area_name}</p>
        <div className="mt-2 divide-y divide-white/5"><KV k="AQI (24h)" v={`${fmt.n(p.aqi)} · ${b.label}`} accent={b.color} /><KV k="PM2.5" v={`${fmt.n(p.pm25, 1)} µg/m³`} /></div>
      </>; }
      default: return <>
        <h3 className="text-[14px] font-medium">{p.area_name}</h3><p className="text-[11px] text-muted-foreground">{p.zone} zone · {fmt.compact(p.population)} residents · {fmt.n(p.density)}/km²</p>
        <div className="mt-2 divide-y divide-white/5">
          <KV k="Infrastructure stress" v={fmt.n(p.infra_stress, 1)} accent={stressColor(p.infra_stress)} />
          <KV k="Congestion (7d)" v={fmt.n(p.cong, 1)} /><KV k="AQI (7d)" v={fmt.n(p.aqi)} />
          <KV k="Transit access" v={`${fmt.n(p.transit_access)} / 100`} /><KV k="Open issues" v={`${fmt.n(p.open_issues)} (${fmt.n(p.open_high)} high+)`} />
        </div>
        <a href={`/intelligence?area=${p.area_id}`} className="mt-2 inline-block text-[11.5px] text-primary hover:underline">Analyse this area →</a>
      </>;
    }
  })();
  return <div className="p-3">{body}</div>;
}
