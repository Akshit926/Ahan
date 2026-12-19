'use client';

/** Tiny inline sparkline, drawn as SVG at a fixed small size. */
export function Spark({ values, color = '#3ecf8e', w = 96, h = 28 }: { values: number[]; color?: string; w?: number; h?: number }) {
  const v = values.filter((x) => x != null && !Number.isNaN(x));
  if (v.length < 2) return null;
  const min = Math.min(...v), max = Math.max(...v);
  const pts = v.map((x, i) => [(i / (v.length - 1)) * w, h - 2 - ((x - min) / (max - min || 1)) * (h - 4)]);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const id = `sg${color.replace('#', '')}`;
  return (
    <svg width={w} height={h} className="overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${w},${h}L0,${h}Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.25" />
      <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="2" fill={color} />
    </svg>
  );
}
