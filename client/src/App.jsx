import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import RiskMap from './components/RiskMap';
import Sheet from './components/Sheet';
import Hero from './components/Hero';
import LocationList from './components/LocationList';
import LocationDetailPanel from './components/LocationDetailPanel';
import Legend from './components/Legend';
import Icon from './components/Icon';
import { SegmentedControl } from './components/Controls';
import { useRiskData } from './hooks/useRiskData';
import { useIsDesktop } from './hooks/useMedia';
import { getBoundary } from './api/client';
import { accidentLevel, landslideLevel, skyCss } from './lib/risk';

const MODES = [
  { value: 'accident', label: 'Accident' },
  { value: 'landslide', label: 'Landslide' },
];

const slide = {
  initial: (dir) => ({ x: dir * 36, opacity: 0 }),
  animate: { x: 0, opacity: 1 },
  exit: (dir) => ({ x: dir * -36, opacity: 0 }),
};

function StatusPill({ health, error }) {
  let msg = null;
  if (error) msg = `Backend unreachable — ${error}`;
  else if (health && !health.ml?.up) msg = 'Model service offline — scoring without it';
  else if (health && health.mongo !== 'up') msg = 'Database offline';
  return (
    <AnimatePresence>
      {msg && (
        <motion.div
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -40, opacity: 0 }}
          className="glass absolute top-4 left-1/2 z-[600] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold text-[#ff453a] md:left-[calc(50%+210px)]"
        >
          <Icon name="info" size={15} stroke={2.2} /> {msg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function App() {
  const desktop = useIsDesktop();
  const data = useRiskData();
  const { items, grid, updatedAt, health, error } = data;
  const [mode, setMode] = useState('accident');
  const [boundary, setBoundary] = useState(null);
  // Selection mirrors the URL hash (#malshej-ghat) so a location can be deep-linked during a demo.
  const [selectedSlug, setSelectedSlug] = useState(() => window.location.hash.slice(1) || null);
  const [expanded, setExpanded] = useState(() => Boolean(window.location.hash.slice(1)));

  useEffect(() => {
    getBoundary().then(setBoundary).catch(() => setBoundary(null));
  }, []);

  useEffect(() => {
    const url = selectedSlug ? `#${selectedSlug}` : window.location.pathname;
    window.history.replaceState(null, '', url);
  }, [selectedSlug]);

  const selected = items.find((i) => i.location.slug === selectedSlug) ?? null;
  const select = (slug) => {
    setSelectedSlug(slug);
    setExpanded(true);
  };
  const back = () => setSelectedSlug(null);
  const dir = selected ? 1 : -1;
  const ls = selected?.snapshot?.landslideScore;

  const header = selected ? (
    <motion.div key="detail-h" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="on-sky">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={back}
          className="-ml-1 flex items-center gap-0.5 rounded-full py-1 pr-3 pl-1 text-[16px] font-medium active:opacity-50"
        >
          <Icon name="chevronL" size={20} stroke={2.4} /> Map
        </button>
        {ls != null && (
          <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-semibold">
            <Icon name="mountain" size={13} stroke={2.2} /> Landslide {Math.round(ls)} · {landslideLevel(ls).label}
          </span>
        )}
      </div>
      <h2 className="font-display mt-2 text-center text-[26px] leading-tight font-semibold tracking-tight">{selected.location.name}</h2>
    </motion.div>
  ) : (
    <motion.div key="list-h" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <Hero {...data} mode={mode} />
      <div className="mt-3">
        <SegmentedControl id="mode" options={MODES} value={mode} onChange={setMode} />
      </div>
    </motion.div>
  );

  return (
    <main className="relative h-full w-full overflow-hidden">
      <RiskMap
        items={items}
        grid={grid}
        boundary={boundary}
        mode={mode}
        selectedSlug={selectedSlug}
        onSelect={select}
        padLeft={desktop ? 440 : 24}
        padBottom={desktop ? 24 : Math.round(window.innerHeight * 0.46)}
      />
      <StatusPill health={health} error={error} />
      <Legend mode={mode} className={desktop ? 'absolute right-4 bottom-7' : 'absolute top-3 right-3 scale-90 origin-top-right'} />

      <Sheet
        desktop={desktop}
        expanded={expanded}
        setExpanded={setExpanded}
        header={header}
        background={selected ? skyCss(selected.snapshot?.weather, 180, accidentLevel(selected.snapshot?.riskScore).color) : undefined}
      >
        {/* Enter-only transition: nothing waits on an exit animation, so the
            view can never get stuck blank if data lands mid-transition. */}
        <motion.div
          key={selected ? `d-${selected.location.slug}` : 'list'}
          custom={dir}
          variants={slide}
          initial="initial"
          animate="animate"
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {selected ? (
            <LocationDetailPanel item={selected} updatedAt={updatedAt} />
          ) : (
            <LocationList items={items} mode={mode} onSelect={select} health={health} loading={!items.length && !error} />
          )}
        </motion.div>
      </Sheet>
    </main>
  );
}
