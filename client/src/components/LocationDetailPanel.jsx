import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { getHistory } from '../api/client';
import { COMPONENT_META, accidentLevel, landslideLevel, rampRGB } from '../lib/risk';
import CountUp from './reactbits/CountUp';
import Icon, { weatherIcon } from './Icon';
import Sparkline from './Sparkline';
import { RangeBar } from './LocationList';

const rgb = (v) => `rgb(${rampRGB(v).join(',')})`;

function Module({ title, icon, children, className = '', footer }) {
  return (
    <section className={`module mt-3 px-4 pt-3 pb-3.5 ${className}`}>
      <h3 className="on-sky-2 mb-2 flex items-center gap-1.5 text-[11.5px] font-semibold tracking-[0.08em] uppercase">
        <Icon name={icon} size={13} stroke={2.2} /> {title}
      </h3>
      {children}
      {footer && <p className="on-sky-3 mt-2.5 text-[11.5px] leading-snug">{footer}</p>}
    </section>
  );
}

function Tile({ icon, title, value, unit, caption }) {
  return (
    <div className="module px-3.5 pt-3 pb-3">
      <div className="on-sky-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
        <Icon name={icon} size={12} stroke={2.2} /> {title}
      </div>
      <div className="font-display mt-1.5 text-[28px] leading-none font-light tracking-[-0.03em] tnum">
        {value}
        {unit && <span className="on-sky-2 ml-1 text-[15px] font-normal tracking-normal">{unit}</span>}
      </div>
      {caption && <div className="on-sky-2 mt-1.5 text-[12px] leading-snug">{caption}</div>}
    </div>
  );
}

function Why({ snap }) {
  // Live/static drivers first; the model's near-constant baseline goes last.
  const all = (snap.reasons ?? []).filter((r) => r.contribution > 0);
  const reasons = [...all.filter((r) => r.component !== 'model'), ...all.filter((r) => r.component === 'model')];
  const max = Math.max(1, ...reasons.map((r) => r.contribution));
  return (
    <Module title="Why this score" icon="spark">
      <p className="text-[17px] leading-snug font-semibold tracking-tight">{snap.summary}</p>
      <ul className="mt-3 space-y-2.5">
        {reasons.map((r, i) => (
          <motion.li
            key={`${r.component}-${r.key}`}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.05 * i }}
            className="flex items-center gap-3"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/15">
              <Icon name={r.icon} size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[14.5px] font-medium">
                  {r.label}
                  {r.component === 'model' && <span className="on-sky-3 font-normal"> · baseline</span>}
                </span>
                <span className="text-[14px] font-semibold tnum">+{r.contribution.toFixed(1)}</span>
              </div>
              <div className="on-sky-2 truncate text-[12px]">{r.detail}</div>
              <div className="mt-1 h-[3px] rounded-full bg-white/12">
                <motion.div
                  className="h-full rounded-full bg-white/85"
                  initial={{ width: 0 }}
                  animate={{ width: `${(r.contribution / max) * 100}%` }}
                  transition={{ delay: 0.1 + 0.05 * i, type: 'spring', stiffness: 120, damping: 20 }}
                />
              </div>
            </div>
          </motion.li>
        ))}
      </ul>
    </Module>
  );
}

function Breakdown({ snap }) {
  const order = ['weather', 'road', 'traffic', 'model'];
  const c = snap.components ?? {};
  return (
    <Module
      title="Score breakdown"
      icon="layers"
      footer={
        !c.traffic
          ? 'Traffic feed unavailable here — its weight is shared across the other parts.'
          : 'Each part is scored 0–100, then weighted. Weights: weather 35 · road 20 · traffic 20 · model 25.'
      }
    >
      <div className="divide-y-[0.5px] module-divider">
        {order.map((k) => {
          const p = c[k];
          const meta = COMPONENT_META[k];
          return (
            <div key={k} className="flex items-center gap-3 py-2">
              <Icon name={meta.icon} size={16} className="on-sky-2 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-[14px] font-medium">{meta.label}</span>
                  <span className="on-sky-2 text-[12px] tnum">
                    {p ? `${Math.round(p.score)} × ${Math.round(p.weight * 100)}%` : 'unavailable'}
                  </span>
                </div>
                <div className="mt-1.5 h-[5px] rounded-full bg-white/12">
                  {p && (
                    <motion.div
                      className="h-full rounded-full"
                      style={{ background: rgb(p.score) }}
                      initial={{ width: 0 }}
                      animate={{ width: `${p.score}%` }}
                      transition={{ type: 'spring', stiffness: 110, damping: 20 }}
                    />
                  )}
                </div>
              </div>
              <span className="w-11 text-right text-[15px] font-semibold tnum">{p ? `+${p.contribution.toFixed(1)}` : '—'}</span>
            </div>
          );
        })}
        <div className="flex items-center justify-between pt-2.5">
          <span className="text-[14px] font-semibold">Accident risk</span>
          <span className="text-[17px] font-bold tnum">{snap.riskScore.toFixed(1)}</span>
        </div>
      </div>
    </Module>
  );
}

function Conditions({ snap }) {
  const w = snap.weather;
  const t = snap.traffic;
  const vis = w.visibility >= 1000 ? [(w.visibility / 1000).toFixed(1), 'km'] : [Math.round(w.visibility), 'm'];
  return (
    <div className="mt-3 grid grid-cols-2 gap-3">
      <Tile icon="rain" title="Rain" value={w.precipitationRate} unit="mm/h" caption={`${w.rainfall24h} mm in 24 h`} />
      <Tile icon="eye" title="Visibility" value={vis[0]} unit={vis[1]} caption={w.visibility < 1000 ? 'Fog — very limited' : w.visibility < 5000 ? 'Hazy' : 'Clear view'} />
      <Tile
        icon="car"
        title="Traffic"
        value={snap.trafficAvailable ? t.currentSpeed : '—'}
        unit={snap.trafficAvailable ? 'km/h' : ''}
        caption={
          snap.trafficAvailable
            ? t.roadClosure
              ? 'Road closure reported'
              : `Free-flow ${t.freeFlowSpeed} km/h`
            : 'No TomTom data'
        }
      />
      <Tile icon="wind" title="Gusts" value={Math.round(w.windGusts)} unit="km/h" caption={w.windGusts > 40 ? 'Strong' : 'Calm to breezy'} />
      <Tile
        icon={w.lighting === 'Dark' ? 'moon' : 'sun'}
        title="Light"
        value={w.lighting}
        caption={`↑ ${w.sunrise.slice(11)}  ↓ ${w.sunset.slice(11)}`}
      />
      <Tile icon="thermo" title="Temp" value={`${Math.round(w.temperature)}°`} caption={`Road ${w.roadCondition.toLowerCase()}`} />
    </div>
  );
}

function Landslide({ snap }) {
  const l = snap.landslide;
  const lv = landslideLevel(l.score);
  return (
    <Module title="Landslide" icon="mountain" footer="100 mm / 24 h saturation mark and slope factors are illustrative defaults, not surveyed values.">
      <div className="flex items-end justify-between">
        <div>
          <div className="font-display text-[40px] leading-none font-light tracking-[-0.04em] tnum">{Math.round(l.score)}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold">
            <span className="h-2 w-2 rounded-full" style={{ background: lv.color }} /> {lv.label}
          </div>
        </div>
        <div className="on-sky-2 text-right text-[12px] leading-snug tnum">
          {l.rainfall24h} mm ÷ 100 × {l.slopeRiskFactor.toFixed(2)} × 100
        </div>
      </div>
      <p className="on-sky-2 mt-2 text-[13px] leading-snug">{l.summary.replace(/^[A-Za-z]+ — /, '')}</p>
      <div className="mt-3">
        <div className="on-sky-2 mb-1 flex justify-between text-[11px] font-medium tnum">
          <span>Rain in 24 h</span>
          <span>100 mm</span>
        </div>
        <div className="relative h-[6px] rounded-full bg-white/15">
          <motion.div
            className="h-full rounded-full bg-white"
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(100, l.rainfall24h)}%` }}
            transition={{ type: 'spring', stiffness: 100, damping: 20 }}
          />
        </div>
      </div>
    </Module>
  );
}

function ModelCard({ snap }) {
  const [open, setOpen] = useState(false);
  const probs = snap.model?.classProbs;
  if (!probs) return null;
  const segs = [
    ['Low', 'Minor', '#30d158'],
    ['Medium', 'Serious', '#ff9f0a'],
    ['High', 'Fatal', '#ff453a'],
  ];
  return (
    <Module title="ML model" icon="brain" footer="Logistic regression on 3,000 national accident records. The dataset shows almost no weather→severity signal (CV accuracy ≈ 0.33), so the model sets a baseline and carries 25% of the score.">
      <div className="flex h-[7px] overflow-hidden rounded-full">
        {segs.map(([k, , c]) => (
          <div key={k} style={{ width: `${probs[k] * 100}%`, background: c }} />
        ))}
      </div>
      <div className="on-sky-2 mt-1.5 flex justify-between text-[12px] tnum">
        {segs.map(([k, label, c]) => (
          <span key={k}>
            <span style={{ color: c }}>●</span> {label} {Math.round(probs[k] * 100)}%
          </span>
        ))}
      </div>
      <button type="button" onClick={() => setOpen(!open)} className="on-sky-2 mt-3 flex items-center gap-1 text-[13px] font-medium">
        <Icon name="chevronR" size={13} stroke={2.4} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
        {open ? 'Hide' : 'Show'} inputs sent to /predict
      </button>
      {open && (
        <div className="divide-y-[0.5px] module-divider mt-2">
          {Object.entries(snap.features).map(([k, v]) => (
            <div key={k} className="flex justify-between py-1.5 text-[12.5px]">
              <code className="on-sky-2">{k}</code>
              <span>{String(v)}</span>
            </div>
          ))}
        </div>
      )}
    </Module>
  );
}

export default function LocationDetailPanel({ item, updatedAt }) {
  const { location: loc, snapshot: s } = item;
  const [history, setHistory] = useState([]);

  useEffect(() => {
    let alive = true;
    getHistory(loc.slug, 16)
      .then((h) => alive && setHistory(h))
      .catch(() => alive && setHistory([]));
    return () => {
      alive = false;
    };
  }, [loc.slug, updatedAt]);

  const acc = accidentLevel(s?.riskScore);
  const w = s?.weather;
  const tags = [loc.region, loc.roadType, `${loc.speedLimit} km/h`, loc.isLandslideZone && 'Landslide zone', loc.trafficSignal && 'Signal', loc.crossing && 'Crossing'].filter(Boolean);

  return (
    <div className="on-sky pb-6">
      <div className="text-center">
        <div className="font-display text-[96px] leading-[0.95] font-extralight tracking-[-0.06em] tnum">
          {s?.riskScore == null ? '–' : <CountUp to={Math.round(s.riskScore)} duration={0.9} />}
        </div>
        <div className="mt-1 flex items-center justify-center gap-2 text-[17px] font-semibold">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: acc.color }} />
          {acc.label} accident risk
        </div>
        {w && !w.error && (
          <div className="on-sky-2 mt-1 flex items-center justify-center gap-1.5 text-[14px]">
            <Icon name={weatherIcon(w)} size={15} /> {w.weatherLabel} · {w.lighting} · {Math.round(w.temperature)}°
          </div>
        )}
        <div className="mx-auto mt-3 max-w-[260px]">
          <RangeBar score={s?.riskScore} />
        </div>
        <div className="mt-3 flex flex-wrap justify-center gap-1.5">
          {tags.map((t) => (
            <span key={t} className="rounded-full bg-white/14 px-2.5 py-1 text-[11.5px] font-medium">
              {t}
            </span>
          ))}
        </div>
      </div>

      {s?.status === 'unavailable' && (
        <Module title="Unavailable" icon="info">
          <p className="text-[14px] leading-snug">Live weather couldn't be fetched for this location, so no score is shown rather than a stale one.</p>
        </Module>
      )}

      {s?.riskScore != null && (
        <>
          <Why snap={s} />
          <Breakdown snap={s} />
          {loc.isLandslideZone && s.landslide && <Landslide snap={s} />}
          <Conditions snap={s} />
          <Module title={`Trend · last ${history.length} refreshes`} icon="chart">
            <Sparkline values={history.map((h) => h.riskScore)} color="#ffffff" />
          </Module>
          {s.modelUnavailable ? (
            <Module title="ML model" icon="brain">
              <p className="text-[14px]">Model service unreachable — score computed from the other three parts.</p>
            </Module>
          ) : (
            <ModelCard snap={s} />
          )}
        </>
      )}
    </div>
  );
}
