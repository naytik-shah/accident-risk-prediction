import { useId, useState } from 'react';

// Small hand-rolled SVG charts for the "Why crashes happen" panel (no chart library).
// Marks follow the dataviz rules: ≤24px bars with a 4px rounded data end, 2px lines, ≥8px markers with
// a surface ring, hairline grid, text in text tokens (never the series colour), legend for ≥2 series,
// and a hover tooltip on every mark. Series colours: --series-1… in fixed order.

export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
const fmt = (v) => (v == null ? '–' : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}K` : `${Math.round(v * 10) / 10}`);

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

/** Tooltip over a chart: `pct` = horizontal position as % of the chart width, `y` = px from the top. */
function Tip({ pct, y, children }) {
  const left = `${Math.min(Math.max(pct, 18), 82)}%`;
  return (
    <div
      className="card pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg px-2.5 py-1.5 text-[11.5px] whitespace-nowrap"
      style={{ left, top: y - 6 }}
    >
      {children}
    </div>
  );
}

export function Legend({ items }) {
  return (
    <div className="t2 mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px]">
      {items.map((it, i) => (
        <span key={it.label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: it.color ?? SERIES[i] }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/** Vertical columns (one series). `highlight` indexes get the series colour, others a quieter step. */
export function Columns({ labels, values, height = 120, unit = '', highlight, tickEvery = 1, note }) {
  const [hover, setHover] = useState(null);
  const W = 320;
  const H = height;
  const pad = { l: 26, r: 4, t: 8, b: 18 };
  const max = niceMax(Math.max(...values.filter((v) => v != null)));
  const bw = (W - pad.l - pad.r) / values.length;
  const barW = Math.min(24, bw - 2);
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, max / 2, max];
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }} role="img" aria-label={note}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth="1" />
            <text x={pad.l - 4} y={y(t) + 3} textAnchor="end" fontSize="9" fill="var(--text-3)">
              {fmt(t)}
            </text>
          </g>
        ))}
        {values.map((v, i) => {
          if (v == null) return null;
          const x = pad.l + i * bw + (bw - barW) / 2;
          const top = y(v);
          const h = Math.max(0, H - pad.b - top);
          const r = Math.min(4, h, barW / 2);
          const on = highlight ? highlight.includes(i) : true;
          return (
            <g key={i}>
              <path
                d={`M${x},${H - pad.b} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H - pad.b} Z`}
                fill="var(--series-1)"
                opacity={hover === i ? 1 : on ? 0.9 : 0.35}
              />
              <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
              {i % tickEvery === 0 && (
                <text x={x + barW / 2} y={H - 5} textAnchor="middle" fontSize="9" fill="var(--text-3)">
                  {labels[i]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <Tip pct={((pad.l + hover * bw + bw / 2) / W) * 100} y={y(values[hover])}>
          <span className="t2">{labels[hover]}</span> · <span className="mono font-medium">{fmt(values[hover])}</span> {unit}
        </Tip>
      )}
    </div>
  );
}

/** Horizontal bars with the value at the tip; rows may be clickable. */
export function HBars({ rows, unit = '', max: forcedMax, color = 'var(--series-1)', onRowClick }) {
  const max = forcedMax ?? Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-1.5">
      {rows.map((r) => {
        const Tag = onRowClick ? 'button' : 'div';
        return (
          <Tag
            key={r.label}
            type={onRowClick ? 'button' : undefined}
            onClick={onRowClick ? () => onRowClick(r) : undefined}
            title={`${r.label}: ${r.value}${unit ? ` ${unit}` : ''}${r.sub ? ` · ${r.sub}` : ''}`}
            className={`block w-full text-left ${onRowClick ? 'hover-row -mx-1 rounded-lg px-1 py-0.5' : ''}`}
          >
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="min-w-0 truncate">{r.label}</span>
              <span className="mono shrink-0 text-[11.5px]">
                {fmt(r.value)}
                {unit && <span className="t3"> {unit}</span>}
              </span>
            </div>
            <div className="mt-1 h-[6px] rounded-full bg-[var(--card-2)]">
              <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: r.color ?? color }} />
            </div>
            {r.sub && <div className="t3 mt-0.5 truncate text-[10.5px]">{r.sub}</div>}
          </Tag>
        );
      })}
    </div>
  );
}

/** Multi-series line chart with a crosshair tooltip and end labels. */
export function Lines({ x, xPos, tipLabels, series, height = 130, unit = '', yMax }) {
  const [hover, setHover] = useState(null);
  const gid = useId();
  const W = 320;
  const H = height;
  const pad = { l: 26, r: 30, t: 10, b: 18 };
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const max = yMax ?? niceMax(Math.max(...all));
  // xPos (optional) places points by a numeric x instead of evenly by index.
  const x0 = xPos ? Math.min(...xPos) : 0;
  const xSpan = xPos ? Math.max(...xPos) - x0 || 1 : Math.max(1, x.length - 1);
  const px = (i) => pad.l + (((xPos ? xPos[i] - x0 : i) / xSpan) * (W - pad.l - pad.r));
  const py = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const ticks = [0, max / 2, max];
  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }} role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={py(t)} y2={py(t)} stroke="var(--grid)" strokeWidth="1" />
            <text x={pad.l - 4} y={py(t) + 3} textAnchor="end" fontSize="9" fill="var(--text-3)">
              {fmt(t)}
            </text>
          </g>
        ))}
        {x.map((lab, i) => (
          <text key={`${gid}-${i}`} x={px(i)} y={H - 5} textAnchor="middle" fontSize="9" fill="var(--text-3)">
            {lab}
          </text>
        ))}
        {hover != null && <line x1={px(hover)} x2={px(hover)} y1={pad.t} y2={H - pad.b} stroke="var(--line-2)" strokeWidth="1" />}
        {series.map((s, si) => {
          const pts = s.values.map((v, i) => (v == null ? null : [px(i), py(v)]));
          const d = pts.reduce((acc, p, i) => (p ? `${acc}${acc && pts[i - 1] ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}` : acc), '');
          const last = [...pts].reverse().find(Boolean);
          const color = s.color ?? SERIES[si];
          // Label the end only if no other series ends within ~11px (colliding labels read as noise).
          const crowded = last && series.some((o, oi) => {
            if (oi === si) return false;
            const ol = [...o.values].reverse().findIndex((v) => v != null);
            if (ol < 0) return false;
            const ov = o.values[o.values.length - 1 - ol];
            return Math.abs(py(ov) - last[1]) < 11 && (oi < si || Math.abs(py(ov) - last[1]) < 1);
          });
          return (
            <g key={s.label}>
              <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {pts.map((p, i) => p && (hover === i || p === last) && (
                <circle key={i} cx={p[0]} cy={p[1]} r="4" fill={color} stroke="var(--card)" strokeWidth="2" />
              ))}
              {last && series.length <= 4 && !crowded && (
                <text x={last[0] + 6} y={last[1] + 3} fontSize="9.5" fill="var(--text-2)">
                  {fmt(s.values[s.values.length - 1])}
                </text>
              )}
            </g>
          );
        })}
        {x.map((_, i) => {
          const l = i === 0 ? pad.l : (px(i - 1) + px(i)) / 2;
          const r = i === x.length - 1 ? W - pad.r : (px(i) + px(i + 1)) / 2;
          return <rect key={i} x={l} y={0} width={Math.max(2, r - l)} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />;
        })}
      </svg>
      {hover != null && (
        <Tip pct={(px(hover) / W) * 100} y={pad.t + 4}>
          <div className="t2 mb-0.5">{(tipLabels ?? x)[hover]}</div>
          {series.map((s, si) => (
            <div key={s.label} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color ?? SERIES[si] }} />
              <span className="t2">{s.label}</span>
              <span className="mono ml-auto pl-2 font-medium">{fmt(s.values[hover])}</span>
              {unit && <span className="t3">{unit}</span>}
            </div>
          ))}
        </Tip>
      )}
      {series.length >= 2 && <Legend items={series.map((s, i) => ({ label: s.label, color: s.color ?? SERIES[i] }))} />}
    </div>
  );
}
