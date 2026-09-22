import CountUp from './reactbits/CountUp';
import Icon, { weatherIcon } from './Icon';
import { IOSSwitch } from './Controls';
import { accidentLevel, landslideLevel, skyCss, timeAgo } from '../lib/risk';
import { useNow } from '../hooks/useMedia';

function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Most common sky among the locations → the hero's backdrop.
function dominantWeather(items) {
  const counts = new Map();
  for (const i of items) {
    const w = i.snapshot?.weather;
    if (!w || w.error) continue;
    const k = `${w.condition}|${w.lighting}`;
    counts.set(k, [(counts.get(k)?.[0] ?? 0) + 1, w]);
  }
  return [...counts.values()].sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}

/** Statewide summary card + live-refresh control (demo mode, TRD §8). */
export default function Hero({ items, grid, mode, live, setLive, nextRefreshAt, updatedAt, refreshing, refresh }) {
  const now = useNow(1000);
  const scored = items.filter((i) => (mode === 'landslide' ? i.snapshot?.landslideScore : i.snapshot?.riskScore) != null);
  const val = (i) => (mode === 'landslide' ? i.snapshot.landslideScore : i.snapshot.riskScore);
  const avg = scored.length ? scored.reduce((s, i) => s + val(i), 0) / scored.length : null;
  const peak = scored.reduce((best, i) => (!best || val(i) > val(best) ? i : best), null);
  const lvl = mode === 'landslide' ? landslideLevel : accidentLevel;
  const elevated = scored.filter((i) => ['high', 'severe'].includes(lvl(val(i)).key)).length;
  const w = dominantWeather(items);
  const raining = grid.filter((c) => c.precipitationRate > 0).length;

  let status;
  if (refreshing) status = 'Fetching weather, traffic & model…';
  else if (live && nextRefreshAt) status = `Updated ${timeAgo(updatedAt, now)} · next ${countdown(nextRefreshAt - now)}`;
  else status = `Updated ${timeAgo(updatedAt, now)}`;

  return (
    <div className="on-sky relative overflow-hidden rounded-[26px] px-5 pt-4 pb-4" style={{ background: skyCss(w) }}>
      <div className="flex items-center justify-between">
        <div className="on-sky-2 flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.08em] uppercase">
          <Icon name="mapPin" size={13} stroke={2.2} /> Maharashtra
        </div>
        <div className="on-sky-2 flex items-center gap-1.5 text-[12px] font-medium">
          <Icon name={weatherIcon(w)} size={15} /> {w ? w.weatherLabel : '—'}
        </div>
      </div>

      <div className="mt-1 flex items-end gap-3">
        <div className="font-display text-[84px] leading-[0.9] font-extralight tracking-[-0.05em] tnum">
          {avg == null ? '—' : <CountUp to={Math.round(avg)} duration={0.9} />}
        </div>
        <div className="pb-2">
          <div className="text-[19px] font-semibold tracking-tight">{avg == null ? 'Loading' : lvl(avg).label}</div>
          <div className="on-sky-2 text-[13px]">{mode === 'landslide' ? 'avg landslide risk' : 'avg accident risk'}</div>
        </div>
      </div>

      <div className="on-sky-2 mt-2 text-[13.5px] leading-snug">
        {peak ? (
          <>
            Peak <span className="on-sky font-semibold">{Math.round(val(peak))}</span> at {peak.location.name}
            {' · '}
            {elevated ? `${elevated} ${elevated === 1 ? 'spot' : 'spots'} High or worse` : 'nothing High right now'}
          </>
        ) : (
          'Scoring 18 locations…'
        )}
        {mode === 'accident' && grid.length > 0 && (
          <>
            <br />
            {raining ? `Rain falling over ${raining} of ${grid.length} grid cells` : `Dry across all ${grid.length} grid cells`}
          </>
        )}
      </div>

      <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/12 px-3.5 py-2.5 ring-[0.5px] ring-white/15 backdrop-blur-md">
        <span className="relative grid h-2 w-2 place-items-center" style={{ color: live ? '#30d158' : 'rgba(255,255,255,.55)' }}>
          <span className={`relative h-2 w-2 rounded-full bg-current ${live ? 'pulse-dot' : ''}`} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Live refresh</div>
          <div className="on-sky-2 truncate text-[12px] tnum">{status}</div>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          aria-label="Refresh now"
          className="grid h-8 w-8 place-items-center rounded-full bg-white/15 transition active:scale-90 disabled:opacity-60"
        >
          <Icon name="refresh" size={16} stroke={2.2} className={refreshing ? 'animate-spin' : ''} />
        </button>
        <IOSSwitch checked={live} onChange={setLive} label="Toggle live auto-refresh" />
      </div>
    </div>
  );
}
