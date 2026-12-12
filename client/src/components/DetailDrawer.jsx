import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { getHistory } from '../api/client';
import { PARTS, ZERO_TEXT, accidentLevel, fmtX, landslideLevel, rampRGB } from '../lib/risk';
import { LiveBreakdown, LiveLines } from './LiveRisk';
import { headline, userReasons } from '../lib/why';
import CountUp from './reactbits/CountUp';
import Icon, { weatherIcon } from './Icon';
import Sparkline from './Sparkline';

const rgb = (v) => `rgb(${rampRGB(v).join(',')})`;

function Section({ title, children }) {
  return (
    <section className="line border-t px-5 py-4">
      <h3 className="t3 mb-2.5 text-[10.5px] font-medium tracking-[0.12em] uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Stat({ label, value, unit, sub }) {
  return (
    <div className="chip rounded-xl px-3 py-2.5">
      <div className="t3 text-[11px]">{label}</div>
      <div className="mt-0.5 text-[17px] font-medium">
        <span className="mono">{value}</span>
        {unit && <span className="t2 ml-1 text-[12px]">{unit}</span>}
      </div>
      {sub && <div className="t3 mt-0.5 text-[11px]">{sub}</div>}
    </div>
  );
}

/** Full details for one location: why, breakdown, landslide, conditions, trend. */
export default function DetailDrawer({ item, updatedAt, onClose, parts = PARTS, fetchHistory = getHistory, historyKey, extra = null }) {
  const { location: loc, snapshot: s } = item;
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (loc.probe) return undefined; // on-demand probes aren't stored, so no trend
    let alive = true;
    fetchHistory(historyKey ?? loc.slug, 16)
      .then((h) => alive && setHistory(h))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.slug, loc.probe, updatedAt]);

  const live = s?.live ?? null; // the new road-colour card (MMR); statewide and legacy cards have none
  const acc = live ? { color: live.liveBand.color, label: live.liveBand.label } : accidentLevel(s?.riskScore);
  const w = s?.weather;
  const ok = live ? live.live != null : s?.riskScore != null;
  const reasons = userReasons(s);
  const t = s?.traffic;
  const vis = w && !w.error ? (w.visibility >= 1000 ? [(w.visibility / 1000).toFixed(1), 'km'] : [Math.round(w.visibility), 'm']) : null;

  return (
    <div className="pb-6">
      <div className="flex items-start justify-between px-5 pt-5">
        <div className="min-w-0">
          <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">{loc.region}</div>
          <h2 className="mt-1 text-[22px] leading-tight font-semibold tracking-tight">{loc.name}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="hover-row t2 -mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full">
          <Icon name="close" size={16} stroke={2} />
        </button>
      </div>

      <div className="flex items-end gap-4 px-5 pt-4 pb-5">
        <span className="mono text-[64px] leading-[0.85] font-medium tracking-[-0.06em]">
          {ok ? live ? fmtX(live.live) : <CountUp to={Math.round(s.riskScore)} duration={0.8} /> : '–'}
        </span>
        <div className="pb-1">
          <div className="flex items-center gap-1.5 text-[14px] font-medium">
            <span className="h-2 w-2 rounded-full" style={{ background: acc.color }} /> {live ? `${acc.label} risk now, compared with an average road` : `${acc.label} accident risk`}
          </div>
          {w && !w.error && (
            <div className="t2 mt-0.5 flex items-center gap-1.5 text-[12.5px]">
              <Icon name={weatherIcon(w)} size={13} stroke={2} /> {w.weatherLabel} · {w.lighting}
            </div>
          )}
        </div>
      </div>

      {!ok && (
        <Section title="Unavailable">
          <p className="t2 text-[13px]">We could not get live weather here, so there is no score. We never show an old one.</p>
        </Section>
      )}

      {ok && (
        <>
          <Section title="Why this score">
            {live ? <LiveLines live={live} /> : <p className="text-[15px] leading-snug font-medium">{headline(s.summary)}.</p>}
            <ul className="mt-2 space-y-1.5">
              {reasons.map((r) => (
                <li key={`${r.component}-${r.key}`} className="flex items-start gap-2.5 text-[13px]">
                  <Icon name={r.icon} size={15} stroke={2} className="t2 mt-[1px] shrink-0" />
                  <span>
                    {r.label} <span className="t2">— {r.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Section>

          {extra}

          <Section title={live ? 'How the live risk adds up' : 'Score breakdown'}>
            {live ? <LiveBreakdown live={live} /> : <div className="space-y-3">
              {parts.map(({ key, label, icon, unused }) => {
                const p = s.components?.[key];
                if (unused) {
                  // A part shown for reference only (weight 0): never drawn as part of the score.
                  return (
                    <div key={key} className="opacity-70">
                      <div className="flex items-start justify-between gap-3 text-[13px]">
                        <span className="flex items-center gap-2">
                          <Icon name={icon} size={14} stroke={2} className="t2" /> {label}
                        </span>
                        <span className="t3 mono shrink-0 text-right text-[12px]">{unused}</span>
                      </div>
                    </div>
                  );
                }
                // Three different things: a real 0 (checked, nothing found), a score, and "not checked" (no data).
                const zero = p && Math.round(p.score) === 0;
                return (
                  <div key={key} className={p ? '' : 'opacity-70'}>
                    <div className="flex items-start justify-between gap-3 text-[13px]">
                      <span className="flex items-center gap-2">
                        <Icon name={icon} size={14} stroke={2} className="t2" /> {label}
                      </span>
                      <span className="mono t2 shrink-0 text-right text-[12px]">
                        {!p ? (
                          <span className="t3">not checked</span>
                        ) : zero ? (
                          `0 – ${ZERO_TEXT[key] ?? 'nothing found'}`
                        ) : (
                          <>
                            {Math.round(p.score)} of 100 · adds <span className="text-[var(--text)]">{p.contribution}</span> pts
                          </>
                        )}
                      </span>
                    </div>
                    <div className="mt-1.5 h-[4px] overflow-hidden rounded-full bg-[var(--card-2)]">
                      {p && !zero && (
                        <motion.div
                          className="h-full rounded-full"
                          style={{ background: rgb(p.score) }}
                          initial={{ width: 0 }}
                          animate={{ width: `${p.score}%` }}
                          transition={{ type: 'spring', stiffness: 120, damping: 22 }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>}
          </Section>

          {loc.isLandslideZone && s.landslide && (
            <Section title="Landslide">
              <div className="flex items-baseline gap-2">
                <span className="mono text-[28px] leading-none font-medium tracking-[-0.04em]">{Math.round(s.landslide.score)}</span>
                <span className="flex items-center gap-1.5 text-[13px] font-medium">
                  <span className="h-2 w-2 rounded-full" style={{ background: landslideLevel(s.landslide.score).color }} />
                  {landslideLevel(s.landslide.score).label}
                </span>
              </div>
              <p className="t2 mt-1.5 text-[12.5px] leading-snug">{headline(s.landslide.summary)}.</p>
              <div className="t3 mt-3 flex justify-between text-[11px]">
                <span>
                  Rain, 24 h · <span className="mono">{s.landslide.rainfall24h} mm</span>
                </span>
                <span className="mono">100 mm</span>
              </div>
              <div className="mt-1 h-[4px] overflow-hidden rounded-full bg-[var(--card-2)]">
                <motion.div
                  className="h-full rounded-full bg-[var(--text)]"
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, s.landslide.rainfall24h)}%` }}
                  transition={{ type: 'spring', stiffness: 110, damping: 22 }}
                />
              </div>
            </Section>
          )}

          {s.district && (
            <Section title="Area history">
              <div className="flex items-baseline gap-2">
                <span className="mono text-[28px] leading-none font-medium tracking-[-0.04em]">{s.district.deathsPerLakh}</span>
                <span className="t2 text-[12.5px]">road deaths per lakh people · {s.district.name}</span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Stat label="Deaths" value={s.district.deaths.toLocaleString('en-IN')} />
                <Stat label="Black spots" value={s.district.blackspots} />
                <Stat label="State rank" value={`#${s.district.rank}`} sub="of 35" />
              </div>
              <p className="t3 mt-2.5 text-[11px] leading-snug">
                Maharashtra Road Crash Report 2022 & Black Spot list 2021–23 (Highway Police); Census 2011 population.
              </p>
            </Section>
          )}

          {loc.probe && loc.terrain && (
            <Section title="Road & terrain">
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Road" value={loc.roadType.replace(' Highway', ' Hwy')} sub={loc.onRoad ? 'matched via TomTom' : 'no road within 1.5 km'} />
                <Stat label="Gradient" value={loc.terrain.gradePct} unit="%" sub={loc.isLandslideZone ? 'hill road' : 'flat to rolling'} />
                <Stat label="Bends" value={loc.terrain.curvatureDegPerKm} unit="°/km" sub={loc.locationDetail === 'Curve' ? 'winding' : 'mostly straight'} />
                <Stat label="Elevation" value={loc.terrain.elevationM} unit="m" sub={`relief ${loc.terrain.reliefM} m`} />
              </div>
            </Section>
          )}

          {w && !w.error && (
          <Section title="Live conditions">
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Rain now" value={w.precipitationRate} unit="mm/h" sub={`${w.rainfall24h} mm in 24 h`} />
              <Stat label="Visibility" value={vis[0]} unit={vis[1]} />
              {t?.available ? (
                <Stat
                  label="Traffic"
                  value={t.roadClosure ? 'Closed' : t.currentSpeed}
                  unit={t.roadClosure ? '' : 'km/h'}
                  sub={t.roadClosure ? 'road closure' : `clear road: ${t.freeFlowSpeed}`}
                />
              ) : s.trafficTile ? (
                <Stat
                  label="Traffic"
                  value={s.trafficTile.closed ? 'Closed' : `${Math.round(s.trafficTile.slowdown * 100)}%`}
                  unit={s.trafficTile.closed ? '' : 'slower'}
                  sub={s.trafficTile.closed ? 'road closure' : 'than a clear road'}
                />
              ) : (
                <Stat label="Traffic" value="–" sub="not checked" />
              )}
              <Stat label="Wind gusts" value={Math.round(w.windGusts)} unit="km/h" />
              <Stat label="Temperature" value={`${Math.round(w.temperature)}°`} sub={`road ${w.roadCondition.toLowerCase()}`} />
              <Stat label="Daylight" value={w.sunrise.slice(11)} sub={`sunset ${w.sunset.slice(11)}`} />
            </div>
          </Section>
          )}

          {!loc.probe && !live && (
            <Section title={`Trend · last ${history.length} updates`}>
              <div style={{ color: 'var(--text)' }}>
                <Sparkline values={history.map((h) => h.riskScore)} color="currentColor" />
              </div>
            </Section>
          )}

          <div className="t3 px-5 pt-1 text-[11px]">
            {loc.probe ? 'Scored on demand · ' : ''}
            {loc.roadType}
            {loc.speedLimit ? ` · ${loc.speedLimit} km/h` : ''}
            {loc.trafficSignal ? ' · signal' : ''}
            {loc.crossing ? ' · crossing' : ''}
            {loc.isLandslideZone ? ' · landslide zone' : ''}
          </div>
        </>
      )}
    </div>
  );
}
