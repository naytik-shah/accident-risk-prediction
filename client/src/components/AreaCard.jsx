import Icon from './Icon';
import { rampRGB } from '../lib/risk';

const n = (v) => (v == null ? '–' : Number(v).toLocaleString('en-IN'));

function Stat({ label, value, sub }) {
  return (
    <div className="chip rounded-lg px-2.5 py-2">
      <div className="t3 text-[10.5px]">{label}</div>
      <div className="mono mt-0.5 text-[14px] font-medium">{value}</div>
      {sub && <div className="t3 text-[10px]">{sub}</div>}
    </div>
  );
}

/**
 * Popover for an MMR area (PRD §7): the hotspot model's view of its roads, its official black spots,
 * and its police unit's 2022 numbers — labelled as unit-level, never as the area's own.
 */
export default function AreaCard({ area: a, stats, spots, onClose, onSpot }) {
  const v = stats?.modelMean ?? null;
  const color = v == null ? '#8e8e93' : `rgb(${rampRGB(v).join(',')})`;
  const deaths = spots.reduce((s, b) => s + b.blackspot.deaths, 0);
  const top = [...spots].sort((x, y) => y.blackspot.deaths - x.blackspot.deaths).slice(0, 3);
  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="chip grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ borderColor: color }}>
          <Icon name="grid" size={16} stroke={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] leading-tight font-semibold">{a.name}</div>
          <div className="t2 mt-0.5 truncate text-[12px]">
            {a.kind} · {n(a.areaKm2)} km²
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mt-1 -mr-1 grid h-7 w-7 place-items-center rounded-full">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      </div>

      <div className="mt-3.5 flex items-baseline gap-2">
        <span className="mono text-[34px] leading-none font-medium tracking-[-0.04em]">{v == null ? '–' : Math.round(v)}</span>
        <span className="t2 text-[12.5px]">road-layout risk · average of {n(stats?.cells)} road stretches</span>
      </div>
      <p className="t3 mt-1 text-[11px]">
        Risk on its riskiest tenth of roads: <span className="mono">{stats?.modelP90 == null ? '–' : Math.round(stats.modelP90)}</span> · live now:{' '}
        <span className="mono">{stats?.liveMean == null ? '–' : Math.round(stats.liveMean)}</span>
      </p>

      {spots.length === 0 && (
        <p className="t2 mt-2 text-[11.5px] leading-snug">
          No black spots here. This score comes from the road layout only{stats?.cells != null && stats.cells < 20 ? `, and from just ${stats.cells} road stretches` : ''}.
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-1.5">
        <Stat label="Black spots" value={spots.length} sub={`${n(deaths)} deaths`} />
        <Stat label="Police area" value={`${n(a.unitDeaths2022)} deaths`} sub={`${n(a.unitCrashes2022)} crashes`} />
      </div>

      {top.length > 0 && (
        <div className="mt-3 space-y-0.5">
          {top.map((b) => (
            <button key={b.slug} type="button" onClick={() => onSpot?.(b)} className="hover-row flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[12px]">
              <Icon name="warning" size={12} stroke={2} className="t3 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              <span className="mono t2 shrink-0 text-[11px]">{b.blackspot.deaths} deaths</span>
            </button>
          ))}
        </div>
      )}

      <p className="t3 mt-3 text-[11px] leading-snug">
        The police figures are for the whole {a.policeUnitLabel}, not just this area (Maharashtra Road Crash Report 2022). Black spots come
        from the Highway Police list 2021–23. Nobody publishes death counts for each area, so the colour shows how risky the road layout is, not deaths.
      </p>
    </div>
  );
}
