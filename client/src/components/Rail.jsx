import { AnimatePresence, motion } from 'motion/react';
import Icon from './Icon';
import CountUp from './reactbits/CountUp';
import { districtValue, levelFor, rampRGB, scoreFor } from '../lib/risk';

const byScore = (mode) => (a, b) => (scoreFor(b, mode) ?? -1) - (scoreFor(a, mode) ?? -1);

function Row({ item, mode, selected, onSelect }) {
  const { location: loc, snapshot: s } = item;
  const score = scoreFor(item, mode);
  const lvl = levelFor(score, mode);
  return (
    <button
      type="button"
      onClick={() => onSelect(loc.slug)}
      className={`hover-row flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${selected ? 'bg-[var(--card-2)]' : ''}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: lvl.color }} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{loc.name}</div>
        <div className="t3 truncate text-[11.5px]">
          {s?.status === 'unavailable' ? 'Weather unavailable' : `${loc.region} · ${lvl.label}`}
        </div>
      </div>
      <span className="mono text-[13px] font-medium">{score == null ? '–' : Math.round(score)}</span>
    </button>
  );
}

function Section({ title, children }) {
  return (
    <div className="mt-3">
      <div className="t3 px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.12em] uppercase">{title}</div>
      {children}
    </div>
  );
}

function DistrictRow({ d, selected, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(d)}
      className={`hover-row flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${selected ? 'bg-[var(--card-2)]' : ''}`}
    >
      <span className="t3 mono w-5 text-right text-[11px]">{d.rank}</span>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: `rgb(${rampRGB(districtValue(d.deathsPerLakh)).join(',')})` }} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{d.name}</div>
        <div className="t3 truncate text-[11.5px]">
          {d.deaths.toLocaleString('en-IN')} deaths · {d.blackspots} black spots
        </div>
      </div>
      <span className="mono text-[13px] font-medium">{d.deathsPerLakh}</span>
    </button>
  );
}

function DistrictList({ districts, selectedDistrict, onDistrictSelect }) {
  const list = (districts?.features ?? []).map((f) => f.properties).sort((a, b) => a.rank - b.rank);
  const deaths = list.reduce((s, d) => s + d.deaths, 0);
  return (
    <>
      <div className="px-2.5 pt-1">
        <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">Maharashtra · road deaths</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="mono text-[44px] leading-none font-medium tracking-[-0.05em]">{deaths ? deaths.toLocaleString('en-IN') : '–'}</span>
        </div>
        <div className="t2 mt-1.5 text-[12px]">Ranked by road deaths per 1 lakh (100,000) people · official data</div>
      </div>
      <div className="line mx-2.5 mt-4 border-t" />
      <div className="mt-3">
        {list.map((d) => (
          <DistrictRow key={d.name} d={d} selected={d.name === selectedDistrict} onSelect={onDistrictSelect} />
        ))}
      </div>
    </>
  );
}

/** Left rail: statewide index + the 18 locations (or districts). Collapses to a pill. */
export default function Rail({ items, mode, selectedSlug, onSelect, open, setOpen, mobile, view = 'live', districts, selectedDistrict, onDistrictSelect }) {
  const scored = items.map((i) => scoreFor(i, mode)).filter((v) => v != null);
  const avg = scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null;
  const peak = [...items].sort(byScore(mode))[0];
  const zones = items.filter((i) => i.location.isLandslideZone).sort(byScore(mode));
  const others = items.filter((i) => !i.location.isLandslideZone).sort(byScore(mode));
  const lvl = levelFor(avg, mode);

  const liveBody = (
    <>
      <div className="flex items-start justify-between px-2.5 pt-1">
        <div>
          <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">Maharashtra · {mode === 'landslide' ? 'landslide' : 'accident'} index</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="mono text-[44px] leading-none font-medium tracking-[-0.05em]">
              {avg == null ? '–' : <CountUp to={Math.round(avg)} duration={0.8} />}
            </span>
            <span className="flex items-center gap-1.5 text-[13px] font-medium">
              <span className="h-2 w-2 rounded-full" style={{ background: lvl.color }} />
              {avg == null ? 'Loading' : lvl.label}
            </span>
          </div>
          {peak && scoreFor(peak, mode) != null && (
            <div className="t2 mt-1.5 text-[12px]">
              Peak <span className="mono text-[var(--text)]">{Math.round(scoreFor(peak, mode))}</span> · {peak.location.name}
            </div>
          )}
        </div>
        {!mobile && (
          <button type="button" onClick={() => setOpen(false)} aria-label="Hide list" className="hover-row t2 grid h-8 w-8 place-items-center rounded-full">
            <Icon name="chevronL" size={16} stroke={2} />
          </button>
        )}
      </div>

      <div className="chip mx-2.5 mt-4 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[12px]">
        <Icon name="tap" size={16} stroke={2} className="shrink-0" style={{ color: 'var(--accent)' }} />
        <span className="t2">
          <span className="font-medium text-[var(--text)]">Tap any road</span> to see its risk right now, anywhere in Maharashtra.
        </span>
      </div>

      {!items.length ? (
        <div className="mt-3 space-y-2 px-2.5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-9 rounded-lg" />
          ))}
        </div>
      ) : mode === 'landslide' ? (
        <Section title="Ghat zones">
          {zones.map((it) => (
            <Row key={it.location.slug} item={it} mode={mode} selected={it.location.slug === selectedSlug} onSelect={onSelect} />
          ))}
        </Section>
      ) : (
        <>
          <Section title="Cities & highways">
            {others.map((it) => (
              <Row key={it.location.slug} item={it} mode={mode} selected={it.location.slug === selectedSlug} onSelect={onSelect} />
            ))}
          </Section>
          <Section title="Ghat roads">
            {zones.map((it) => (
              <Row key={it.location.slug} item={it} mode={mode} selected={it.location.slug === selectedSlug} onSelect={onSelect} />
            ))}
          </Section>
        </>
      )}
    </>
  );

  const body =
    view === 'districts' ? (
      <DistrictList districts={districts} selectedDistrict={selectedDistrict} onDistrictSelect={onDistrictSelect} />
    ) : (
      liveBody
    );

  if (mobile) return body;

  return (
    <AnimatePresence initial={false} mode="popLayout">
      {open ? (
        <motion.aside
          key="rail"
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -16 }}
          transition={{ type: 'spring', stiffness: 380, damping: 36 }}
          className="card no-scrollbar absolute top-4 bottom-4 left-4 z-[500] w-[300px] overflow-y-auto rounded-[22px] p-2 pb-3"
        >
          {body}
        </motion.aside>
      ) : (
        <motion.button
          key="pill"
          type="button"
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -10 }}
          onClick={() => setOpen(true)}
          className="card absolute top-4 left-4 z-[500] flex items-center gap-2.5 rounded-full py-2 pr-4 pl-3 text-[13px] font-medium"
        >
          <Icon name="list" size={15} stroke={2} />
          {view === 'districts' ? (
            <span className="t2">35 districts</span>
          ) : (
            <>
              <span className="mono">{avg == null ? '–' : Math.round(avg)}</span>
              <span className="t2">· 18 locations</span>
            </>
          )}
        </motion.button>
      )}
    </AnimatePresence>
  );
}
