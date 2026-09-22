import { motion } from 'motion/react';
import Icon, { weatherIcon } from './Icon';
import { levelFor, rampCss, scoreFor, skyCss } from '../lib/risk';

/** Thin 0–100 ramp with a dot at the score, like Apple Weather's range bar. */
export function RangeBar({ score, className = '' }) {
  return (
    <div className={`relative h-[5px] rounded-full ${className}`} style={{ background: rampCss(), opacity: score == null ? 0.3 : 1 }}>
      {score != null && (
        <span
          className="absolute top-1/2 h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_2px_rgba(0,0,0,.25)]"
          style={{ left: `${Math.min(100, Math.max(0, score))}%` }}
        />
      )}
    </div>
  );
}

function Card({ item, mode, onSelect, index }) {
  const { location: loc, snapshot: s } = item;
  const score = scoreFor(item, mode);
  const level = levelFor(score, mode);
  const w = s?.weather;
  let line;
  if (s?.status === 'unavailable') line = 'Live weather unavailable — no score';
  else if (mode === 'landslide') line = s?.landslide?.summary?.replace(/^[A-Za-z]+ — /, '') ?? '';
  else if (s?.modelUnavailable) line = 'Model offline — scored without it';
  else line = s?.summary ?? '';

  return (
    <motion.button
      type="button"
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index * 0.03, 0.35), type: 'spring', stiffness: 260, damping: 26 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => onSelect(loc.slug)}
      className="on-sky relative block w-full overflow-hidden rounded-[22px] px-4 pt-3 pb-3.5 text-left shadow-[0_8px_24px_-12px_rgba(0,0,0,.45)]"
      style={{ background: skyCss(w, 120, level.key === 'none' ? undefined : level.color) }}
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[17px] leading-tight font-semibold tracking-tight">{loc.name}</div>
          <div className="on-sky-2 mt-0.5 flex items-center gap-1 truncate text-[12.5px] font-medium">
            <Icon name={weatherIcon(w)} size={13} stroke={2} /> {loc.region}
            {w && !w.error && <span className="truncate"> · {w.weatherLabel}</span>}
          </div>
        </div>
        <div className="text-right">
          <div className="font-display text-[38px] leading-[0.95] font-light tracking-[-0.04em] tnum">
            {score == null ? '–' : Math.round(score)}
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: level.color }} />
        <span className="shrink-0 text-[12.5px] font-semibold">{level.label}</span>
        <span className="on-sky-2 min-w-0 truncate text-[12.5px]">{line.replace(/^[A-Za-z]+, mainly from /, '· ').replace(/\.$/, '')}</span>
      </div>
      <RangeBar score={score} className="mt-2.5" />
    </motion.button>
  );
}

function Group({ title, icon, items, mode, onSelect, offset = 0 }) {
  if (!items.length) return null;
  return (
    <section className="mt-5">
      <h3 className="text-label-2 mb-2 flex items-center gap-1.5 px-1 text-[12px] font-semibold tracking-[0.08em] uppercase">
        <Icon name={icon} size={13} stroke={2.2} /> {title}
      </h3>
      <div className="space-y-2">
        {items.map((it, i) => (
          <Card key={it.location.slug} item={it} mode={mode} onSelect={onSelect} index={i + offset} />
        ))}
      </div>
    </section>
  );
}

const byScore = (mode) => (a, b) => (scoreFor(b, mode) ?? -1) - (scoreFor(a, mode) ?? -1);

export default function LocationList({ items, mode, onSelect, health, loading }) {
  if (loading) {
    return (
      <div className="mt-5 space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-[92px] rounded-[22px]" />
        ))}
      </div>
    );
  }
  const zones = items.filter((i) => i.location.isLandslideZone).sort(byScore(mode));
  const others = items.filter((i) => !i.location.isLandslideZone).sort(byScore(mode));

  return (
    <div className="pb-2">
      {mode === 'landslide' ? (
        <Group title="Landslide zones" icon="mountain" items={zones} mode={mode} onSelect={onSelect} />
      ) : (
        <>
          <Group title="Cities & highways" icon="road" items={others} mode={mode} onSelect={onSelect} />
          <Group title="Ghat roads" icon="curve" items={zones} mode={mode} onSelect={onSelect} offset={others.length} />
        </>
      )}
      <p className="text-label-2 mt-5 px-1 text-[11.5px] leading-relaxed">
        <span className="font-semibold">How it’s scored.</span> Accident risk = live weather 35% + road & location 20% + live
        traffic 20% + ML model 25% ({health?.ml?.model ?? 'logistic regression'}, CV accuracy{' '}
        {health?.ml?.cv_accuracy != null ? health.ml.cv_accuracy.toFixed(2) : '0.33'} on a near-random dataset, so it
        acts as a baseline). Landslide risk = 24 h rain ÷ 100 mm × slope factor. Weights and thresholds are illustrative.
      </p>
    </div>
  );
}
