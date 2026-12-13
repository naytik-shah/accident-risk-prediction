import Icon, { weatherIcon } from './Icon';
import { levelFor, scoreFor } from '../lib/risk';
import { LiveLines } from './LiveRisk';
import { headline, userReasons } from '../lib/why';

const GLYPH = { Curve: 'curve', Intersection: 'junction', Bridge: 'bridge', 'Straight Road': 'road' };

function Chip({ icon, children }) {
  return (
    <span className="chip flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium">
      <Icon name={icon} size={13} stroke={2} className="t2 shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Placeholder while a tapped road is being scored. */
export function PopoverLoading({ onClose }) {
  return (
    <div className="p-4">
      <div className="flex items-center gap-3">
        <span className="chip grid h-10 w-10 place-items-center rounded-full">
          <span className="probe-spin" />
        </span>
        <div className="flex-1">
          <div className="text-[14px] font-semibold">Scoring this road…</div>
          <div className="t3 text-[12px]">Checking the weather, traffic, hills and past crashes</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Cancel" className="hover-row t3 grid h-7 w-7 place-items-center rounded-full">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-7 rounded-lg" />
        ))}
      </div>
      <div className="skeleton mt-3.5 h-4 w-3/4 rounded" />
      <div className="skeleton mt-2 h-3 w-full rounded" />
      <div className="skeleton mt-1.5 h-3 w-5/6 rounded" />
    </div>
  );
}

export function PopoverError({ message, onClose }) {
  return (
    <div className="flex items-start gap-3 p-4">
      <Icon name="info" size={18} stroke={2} className="t2 mt-0.5 shrink-0" />
      <div className="flex-1 text-[13px]">{message}</div>
      <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 grid h-7 w-7 place-items-center rounded-full">
        <Icon name="close" size={14} stroke={2.2} />
      </button>
    </div>
  );
}

/** Compact card anchored to the selected pin (reference: docs/ screenshot). */
export default function Popover({ item, mode, onDetails, onClose, extra = null }) {
  const { location: loc, snapshot: s } = item;
  const landslide = mode === 'landslide' && loc.isLandslideZone;
  const scoreMode = landslide ? 'landslide' : 'accident';
  const score = scoreFor(item, scoreMode);
  const live = !landslide && s?.live ? s.live : null; // the new road-colour card (MMR)
  const lvl = live ? { color: live.band.color, label: live.band.label } : levelFor(score, scoreMode);
  const w = s?.weather;
  const ok = s && s.status !== 'unavailable';
  // v3: a live user report is news, so it leads the list when there is one (otherwise unchanged).
  const all = userReasons(s);
  const reasons = [...all.filter((r) => r.component === 'reports'), ...all.filter((r) => r.component !== 'reports')].slice(0, 3);

  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="chip grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ borderColor: lvl.color }}>
          <Icon name={landslide ? 'mountain' : loc.probe ? 'tap' : loc.kind === 'blackspot' ? 'warning' : GLYPH[loc.locationDetail] ?? 'road'} size={18} stroke={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] leading-tight font-semibold">{loc.name}</div>
          <div className="t2 mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
            <span className="truncate">{loc.region}</span>
            <span className="t3">•</span>
            <span style={{ color: lvl.color }} className="shrink-0 font-medium whitespace-nowrap">
              {live ? `${lvl.label} road risk` : `${lvl.label} ${landslide ? 'landslide' : 'risk'}`}
            </span>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mt-1 -mr-1 grid h-7 w-7 place-items-center rounded-full">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      </div>

      {ok ? (
        <>
          <div className={`mt-3 grid gap-1.5 ${live ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {!live && (
              <Chip icon={landslide ? 'mountain' : 'spark'}>
                <span className="mono">{score == null ? '–' : Math.round(score)}</span>
              </Chip>
            )}
            {landslide ? (
              <>
                <Chip icon="rain">
                  <span className="mono">{s.landslide.rainfall24h}</span> mm/24h
                </Chip>
                <Chip icon="curve">
                  slope <span className="mono">{s.landslide.slopeRiskFactor.toFixed(2)}</span>
                </Chip>
              </>
            ) : (
              <>
                {w ? <Chip icon={weatherIcon(w)}>{w.weatherLabel}</Chip> : <Chip icon="cloud">No weather</Chip>}
                <Chip icon="car">
                  {s.trafficAvailable ? (
                    s.traffic.roadClosure ? (
                      'Closure'
                    ) : (
                      <>
                        <span className="mono">{s.traffic.currentSpeed}</span> km/h
                      </>
                    )
                  ) : s.trafficTile ? (
                    s.trafficTile.closed ? (
                      'Closure'
                    ) : (
                      <>
                        <span className="mono">{Math.round(s.trafficTile.slowdown * 100)}%</span> slower
                      </>
                    )
                  ) : s.crowd ? (
                    <>
                      <span className="mono">{Math.round(s.crowd.speedKmh)}</span> km/h{s.crowd.simulated ? ' (sim)' : ''}
                    </>
                  ) : (
                    'No data'
                  )}
                </Chip>
              </>
            )}
          </div>

          <div className="mt-3.5 text-[14px] leading-snug font-semibold">
            {live ? <LiveLines live={live} /> : landslide ? headline(s.landslide.summary) : headline(s.summary)}
          </div>
          {!landslide && reasons.length > 0 && (
            <ul className="t2 mt-1.5 space-y-0.5 text-[12.5px]">
              {reasons.map((r) => (
                <li key={r.key} className="flex gap-2">
                  <span className="t3">•</span>
                  <span className="min-w-0">
                    <span className="text-[var(--text)]">{r.label}</span>{r.detail ? ` — ${r.detail}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="t2 mt-3 text-[12.5px]">We could not get live weather here, so there is no score. We never show an old one.</p>
      )}

      {extra}

      <button
        type="button"
        onClick={onDetails}
        className="chip mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-medium transition hover:border-[var(--line-2)] active:scale-[0.98]"
      >
        More details <Icon name="arrowR" size={14} stroke={2} />
      </button>
    </div>
  );
}

