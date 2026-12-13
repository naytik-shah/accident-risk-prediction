import { AnimatePresence, motion } from 'motion/react';
import Icon from './Icon';
import CountUp from './reactbits/CountUp';
import { fmtX, levelFor, rampRGB } from '../lib/risk';

const n = (v) => (v == null ? '–' : Number(v).toLocaleString('en-IN'));

function Section({ title, children }) {
  return (
    <div className="mt-3">
      <div className="t3 px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.12em] uppercase">{title}</div>
      {children}
    </div>
  );
}

function SpotRow({ loc, snap, selected, onSelect }) {
  const live = snap?.live ?? null; // new road-colour system: show the live multiple
  const score = live ? live.live : snap?.riskScore ?? null;
  const lvl = live ? { color: live.liveBand.color } : levelFor(score, 'accident');
  const b = loc.blackspot;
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
          {b.areaName || b.unit.toLowerCase()} · {b.deaths} deaths{b.approx ? ' · approx.' : ''}
        </div>
      </div>
      <span className="mono text-[13px] font-medium">{live ? fmtX(score) : score == null ? '–' : Math.round(score)}</span>
    </button>
  );
}

function AreaRow({ a, st, spots, selected, onSelect }) {
  const v = st?.modelMean ?? null;
  return (
    <button
      type="button"
      onClick={() => onSelect(a)}
      className={`hover-row flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${selected ? 'bg-[var(--card-2)]' : ''}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: v == null ? '#8e8e93' : `rgb(${rampRGB(v).join(',')})` }} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{a.name}</div>
        <div className="t3 truncate text-[11.5px]">
          {spots} black spot{spots === 1 ? '' : 's'} · {st?.cells ?? '–'} road stretches · {a.kind.split(',')[0].toLowerCase()}
        </div>
      </div>
      <span className="mono text-[13px] font-medium">{v == null ? '–' : Math.round(v)}</span>
    </button>
  );
}

/** Left rail for MMR: index + black spots (Live), or the ranked areas (Areas). */
export default function MmrRail({ stat, risk, mode, view, selectedSlug, onSelect, selectedArea, onAreaSelect, open, setOpen, mobile }) {
  const spots = stat?.blackspots ?? [];
  const snaps = risk?.blackspots ?? {};
  const cellScores = (risk?.scores ?? []).filter((v) => v != null);
  const avg = cellScores.length ? cellScores.reduce((a, b) => a + b, 0) / cellScores.length : null;
  // Many black spots tie on the rounded score (they all sit at the top of the model's range): ties go to the deadlier one.
  const multiple = risk?.calibration === 'multiple';
  const sc = (loc) => {
    const s = snaps[loc.blackspot.id];
    return multiple ? s?.live?.live ?? -1 : Math.round(s?.riskScore ?? -1);
  };
  const sorted = [...spots].sort((a, b) => sc(b) - sc(a) || b.blackspot.deaths - a.blackspot.deaths);
  const peak = sorted[0];
  const lvl = levelFor(avg, 'accident');
  const t = risk?.time;
  const slides = risk?.landslides ?? [];
  const maxSlide = slides.length ? Math.max(...slides.map(([, v]) => v)) : null;

  const header = (
    <div className="flex items-start justify-between px-2.5 pt-1">
      <div>
        <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">
          {multiple && mode !== 'landslide' ? 'Mumbai region · right now' : `Mumbai region · ${mode === 'landslide' ? 'landslide' : 'accident'} index`}
        </div>
        {multiple && mode !== 'landslide' ? (
          <>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="mono text-[44px] leading-none font-medium tracking-[-0.05em]">
                {risk?.now ? `×${risk.now.factor.toFixed(1)}` : '–'}
              </span>
              <span className="text-[13px] font-medium">
                {!risk?.now ? 'Loading' : risk.now.arrow === 'up' ? '↑ riskier than usual' : risk.now.arrow === 'down' ? '↓ calmer than usual' : 'normal right now'}
              </span>
            </div>
            {risk?.now?.why?.length > 0 && <div className="t2 mt-1.5 text-[12px]">{risk.now.why.join(' + ')}</div>}
            {peak && sc(peak) >= 0 && (
              <div className="t2 mt-1 text-[12px]">
                Highest black spot now: <span className="mono text-[var(--text)]">{fmtX(sc(peak))}</span> · {peak.name}
              </div>
            )}
          </>
        ) : (
        <div className="mt-1 flex items-baseline gap-2">
          <span className="mono text-[44px] leading-none font-medium tracking-[-0.05em]">
            {mode === 'landslide' ? (maxSlide == null ? '–' : Math.round(maxSlide)) : avg == null ? '–' : <CountUp to={Math.round(avg)} duration={0.8} />}
          </span>
          <span className="flex items-center gap-1.5 text-[13px] font-medium">
            {mode === 'landslide' ? (
              <span className="t2">highest on a hill road</span>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full" style={{ background: lvl.color }} />
                {avg == null ? 'Loading' : lvl.label}
              </>
            )}
          </span>
        </div>
        )}
        {!multiple && mode !== 'landslide' && peak && snaps[peak.blackspot.id]?.riskScore != null && (
          <div className="t2 mt-1.5 text-[12px]">
            Peak <span className="mono text-[var(--text)]">{Math.round(snaps[peak.blackspot.id].riskScore)}</span> · {peak.name}
          </div>
        )}
      </div>
      {!mobile && (
        <button type="button" onClick={() => setOpen(false)} aria-label="Hide list" className="hover-row t2 grid h-8 w-8 place-items-center rounded-full">
          <Icon name="chevronL" size={16} stroke={2} />
        </button>
      )}
    </div>
  );

  const liveBody = (
    <>
      {header}
      {t && mode !== 'landslide' && !multiple && (
        <div className="chip mx-2.5 mt-3 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[12px]">
          <Icon name={t.factors?.[0]?.icon ?? 'moon'} size={16} stroke={2} className="t2 shrink-0" />
          <span className="t2">
            <span className="font-medium text-[var(--text)]">{t.factors?.[0]?.label ?? 'Now'}</span> has{' '}
            <span className="mono text-[var(--text)]">{t.hourRel.toFixed(1)}</span> times the usual road deaths for this hour in Mumbai.
          </span>
        </div>
      )}
      <div className="chip mx-2.5 mt-2 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[12px]">
        <Icon name="tap" size={16} stroke={2} className="shrink-0" style={{ color: 'var(--accent)' }} />
        <span className="t2">
          <span className="font-medium text-[var(--text)]">Tap any road</span> to see its risk.
        </span>
      </div>
      {mode === 'landslide' ? (
        <Section title="Hill roads">
          <p className="t2 px-2.5 text-[12.5px] leading-snug">
            {n(slides.length)} road stretches have terrain slopes of 8% or more (SRTM 90 m) — the Raigad and Thane ghats, Mumbai's hills. The glow
            shows the rainfall × slope rule live; tap one for its score.
          </p>
        </Section>
      ) : !spots.length ? (
        <div className="mt-3 space-y-2 px-2.5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-9 rounded-lg" />
          ))}
        </div>
      ) : (
        <Section title={`Official black spots · ${spots.length}`}>
          {sorted.map((loc) => (
            <SpotRow key={loc.slug} loc={loc} snap={snaps[loc.blackspot.id]} selected={loc.slug === selectedSlug} onSelect={onSelect} />
          ))}
        </Section>
      )}
    </>
  );

  const areas = (stat?.areas.features ?? []).map((f) => f.properties);
  const spotCount = (id) => spots.filter((s) => s.blackspot.area === id).length;
  const rankedAreas = [...areas].sort((a, b) => (risk?.areas?.[b.id]?.modelMean ?? -1) - (risk?.areas?.[a.id]?.modelMean ?? -1));
  const areasBody = (
    <>
      <div className="px-2.5 pt-1">
        <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">MMR · {areas.length} areas</div>
        <div className="mt-1 text-[15px] leading-snug font-medium">Where the road layout is riskiest</div>
        <div className="t2 mt-1 text-[12px] leading-snug">
          BMC wards, city corporations and the rest of each taluka, ranked by how risky the road layout is on average. This is the model's view of the roads, not a count of crashes: an area with few road stretches or no black spots can still rank high.
        </div>
      </div>
      <div className="line mx-2.5 mt-3 border-t" />
      <div className="mt-2">
        {rankedAreas.map((a) => (
          <AreaRow key={a.id} a={a} st={risk?.areas?.[a.id]} spots={spotCount(a.id)} selected={a.id === selectedArea} onSelect={onAreaSelect} />
        ))}
      </div>
    </>
  );

  const body = view === 'areas' ? areasBody : liveBody;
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
          {view === 'areas' ? (
            <span className="t2">{areas.length} areas</span>
          ) : (
            <>
              <span className="mono">{multiple ? (risk?.now ? `×${risk.now.factor.toFixed(1)}` : '–') : avg == null ? '–' : Math.round(avg)}</span>
              <span className="t2">· {spots.length} black spots</span>
            </>
          )}
        </motion.button>
      )}
    </AnimatePresence>
  );
}

