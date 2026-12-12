import { BASE_BANDS, rampCss } from '../lib/risk';

const TICKS = {
  districts: ['0', '5', '10', '15', '20+'],
  accident: ['0', '30', '50', '70', '100'],
  landslide: ['0', '25', '50', '75', '100'],
  areas: ['0', '25', '50', '75', '100'],
};

// One row per kind of thing on the map: what it is · where it comes from · how old it is.
export const LEGEND_ROWS = {
  blackspot: { swatch: <span className="bs-swatch" />, what: 'Black spot', source: 'Police list of road stretches with many deadly or serious crashes', age: 'crashes from 2021–23' },
  report: { swatch: <span className="inline-block h-[11px] w-[11px] rounded-full border-[1.5px] border-[#eda100]" />, what: 'Road report', source: 'Sent by app users, not checked by anyone', age: 'fades after 15 min to a day' },
  trip: { swatch: <span className="inline-block h-[9px] w-[9px] rounded-full bg-[var(--accent)]" />, what: 'Car sharing its trip', source: 'App users who chose to share', age: 'last 15 minutes' },
};

const BAND_TICKS = ['below 1×', '1–2×', '2–4×', '4×+'];

export default function Legend({ mode, large, className = '', scope, rows = [], multiple = false, liveLayer = false, onLiveLayer = null }) {
  const bands = multiple && mode === 'accident';
  return (
    <div className={`card pointer-events-none z-[500] rounded-2xl px-3.5 py-2.5 ${large ? 'w-[340px]' : 'w-[230px]'} ${className}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-medium">
          {bands ? (liveLayer ? 'Live risk now' : 'Road risk') : mode === 'districts' ? 'Road deaths per 1 lakh people' : mode === 'areas' ? 'Road-layout risk' : mode === 'landslide' ? 'Landslide risk' : 'Accident risk'}
        </span>
        <span className="t3 text-[10.5px]">
          {scope ?? (mode === 'districts' ? 'official' : mode === 'landslide' ? 'hill roads you tap' : 'live · whole state')}
        </span>
      </div>
      {bands ? (
        <>
          <div className="mt-2 grid grid-cols-4 gap-[3px]">
            {BASE_BANDS.map((b) => (
              <div key={b.key} className="h-[5px] rounded-full" style={{ background: b.color }} />
            ))}
          </div>
          <div className="t3 mono mt-1 grid grid-cols-4 gap-[3px] text-[9.5px]">
            {BAND_TICKS.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <p className="t3 mt-1.5 text-[10.5px] leading-snug">
            {liveLayer
              ? 'Colour = the road, times right now: the hour, the weather, traffic and nearby accident reports. Compared with an average road (1×).'
              : "Colour = how risky the road itself is, compared with an average road (1×). Its card shows an arrow for how today's time, weather and traffic change that."}
          </p>
          {onLiveLayer && (
            <div className="pointer-events-auto mt-2 grid grid-cols-2 gap-1 rounded-lg bg-[var(--card-2)] p-0.5 text-[11px] font-medium">
              {[[false, 'The road'], [true, 'Live now']].map(([v, label]) => (
                <button key={label} type="button" onClick={() => onLiveLayer(v)} aria-pressed={liveLayer === v}
                  className={`rounded-md py-1 ${liveLayer === v ? 'bg-[var(--bg)] shadow-sm' : 't2'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {/* District colours use deaths-per-lakh × 4, so 0–20/lakh spans ramp 0–80. */}
          <div className="mt-2 h-[5px] rounded-full" style={{ background: rampCss(mode === 'districts' ? 80 : 100) }} />
          <div className="t3 mono mt-1 flex justify-between text-[10px]">
            {TICKS[mode].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </>
      )}
      {rows.length > 0 && (
        <ul className="mt-2.5 space-y-1.5 border-t border-[var(--line-2)] pt-2.5">
          {rows.map((key) => {
            const r = LEGEND_ROWS[key];
            return (
              <li key={key} className="flex items-start gap-2.5">
                <span className="mt-[3px] grid w-[14px] shrink-0 place-items-center">{r.swatch}</span>
                <span className="min-w-0 text-[11px] leading-snug">
                  <span className="font-medium">{r.what}</span>
                  <span className="t3 block">
                    {r.source} · {r.age}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
