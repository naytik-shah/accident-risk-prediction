import { useId } from 'react';

/** Minimal trend line for the last few snapshots. */
export default function Sparkline({ values, color = '#007aff', height = 44 }) {
  const gid = `spark${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const pts = values.filter((v) => v != null);
  if (pts.length < 2) {
    return <p className="text-[13px] opacity-70">Trend appears after a few refreshes.</p>;
  }
  const w = 280;
  const min = Math.min(...pts) - 2;
  const max = Math.max(...pts) + 2;
  const x = (i) => (i / (pts.length - 1)) * w;
  const y = (v) => height - ((v - min) / (max - min || 1)) * (height - 6) - 3;
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full" style={{ height }} preserveAspectRatio="none">
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${height} L0,${height} Z`} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={x(pts.length - 1)} cy={y(pts[pts.length - 1])} r="3.5" fill={color} />
    </svg>
  );
}
