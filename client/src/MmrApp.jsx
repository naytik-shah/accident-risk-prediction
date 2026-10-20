import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MmrMap from './components/MmrMap';
import MmrRail from './components/MmrRail';
import Toolbar from './components/Toolbar';
import RegionToggle from './components/RegionToggle';
import Popover, { PopoverError, PopoverLoading } from './components/Popover';
import AreaCard from './components/AreaCard';
import DetailDrawer from './components/DetailDrawer';
import BottomSheet from './components/BottomSheet';
import InsightsPanel from './components/InsightsPanel';
import Legend from './components/Legend';
import Icon from './components/Icon';
import { useMmrData } from './hooks/useMmrData';
import { useIsDesktop } from './hooks/useMedia';
import { getMmrSpot, getMmrSpotHistory, probeAtRegion } from './api/client';
import { MMR_PARTS } from './lib/risk';

// MMR view (PRD §3, TRD §18): the project's main screen.
const ease = { type: 'spring', stiffness: 380, damping: 38 };
const VIEWS = [
  { value: 'live', label: 'Live' },
  { value: 'areas', label: 'Areas' },
  { value: 'why', label: 'Why' },
];
const isProbe = (key) => typeof key === 'string' && key.startsWith('probe:');
const QUERY = new URLSearchParams(window.location.search);

function StatusPill({ health, error, weatherDown }) {
  let msg = null;
  if (error) msg = `Backend unreachable — ${error}`;
  else if (health && health.mongo !== 'up') msg = 'Database offline';
  else if (health && health.ml?.up && !health.ml.mmr) msg = 'MMR model not trained yet';
  else if (weatherDown) msg = 'Live weather unavailable. Scores use road layout and time of day only.';
  else if (health && !health.ml?.up) msg = 'Model service offline';
  return (
    <AnimatePresence>
      {msg && (
        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -20, opacity: 0 }}
          className="card absolute bottom-6 left-1/2 z-[600] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-medium text-[#ff453a]"
        >
          <Icon name="info" size={14} stroke={2.2} /> {msg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Black-spot record shown on its card and in its drawer. */
function SpotRecord({ b, compact }) {
  const ys = ['2021', '2022', '2023'];
  return (
    <div className={compact ? 'mt-3' : 'line border-t px-5 py-4'}>
      {!compact && <h3 className="t3 mb-2.5 text-[10.5px] font-medium tracking-[0.12em] uppercase">Official black spot</h3>}
      <div className="chip grid grid-cols-4 gap-x-2 rounded-xl px-3 py-2 text-[11.5px]">
        <span className="t3" />
        {ys.map((y) => (
          <span key={y} className="t3 mono text-right">
            {y}
          </span>
        ))}
        <span className="t2">Crashes</span>
        {ys.map((y) => (
          <span key={y} className="mono text-right">
            {b.years[y]?.crashes ?? '–'}
          </span>
        ))}
        <span className="t2">Deaths</span>
        {ys.map((y) => (
          <span key={y} className="mono text-right">
            {b.years[y]?.deaths ?? '–'}
          </span>
        ))}
      </div>
      <p className="t3 mt-1.5 text-[10.5px] leading-snug">
        Highway Police black-spot list 2021–23 · {b.policeStation} police station · {b.unit.toLowerCase()}.
        {b.totals2122Only && ' This unit printed totals for 2021–22 only; its third year column is unreliable, so it is left blank.'}
        {b.approx && ' Location approximate (no coordinates in the source).'}
        {!compact && ' Black spots train the hotspot model, so this stretch scores high on road layout by construction.'}
      </p>
    </div>
  );
}

export default function MmrApp({ region, setRegion }) {
  const desktop = useIsDesktop();
  const data = useMmrData();
  const { stat, risk, updatedAt, health, error } = data;
  const [mode, setMode] = useState('accident');
  const [view, setViewState] = useState(() => (['areas', 'why'].includes(QUERY.get('view')) ? QUERY.get('view') : 'live'));
  const [heatOnly, setHeatOnlyState] = useState(() => QUERY.get('view') === 'heat');
  const [railOpen, setRailOpen] = useState(true);
  const [sheetExpanded, setSheetExpanded] = useState(() => QUERY.get('view') === 'why');
  const [selectedSlug, setSelectedSlug] = useState(() => (window.location.hash.startsWith('#bs-') ? window.location.hash.slice(1).split('/')[0] : null));
  const [detailsOpen, setDetailsOpen] = useState(() => window.location.hash.endsWith('/details'));
  const [probe, setProbe] = useState(null); // { key, tapped, item?, error? }
  const [spotLive, setSpotLive] = useState(null); // { slug, item } with live traffic
  const [area, setArea] = useState(null); // { props, latlng }
  const [fly, setFly] = useState(null);
  const probeSeq = useRef(0);

  useEffect(() => {
    const hash = selectedSlug && !isProbe(selectedSlug) ? `#${selectedSlug}${detailsOpen ? '/details' : ''}` : '';
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  }, [selectedSlug, detailsOpen]);

  const spotLoc = useMemo(() => stat?.blackspots.find((b) => b.slug === selectedSlug) ?? null, [stat, selectedSlug]);

  // A selected black spot shows the refresh snapshot at once, then the live-traffic version.
  useEffect(() => {
    if (!spotLoc) return undefined;
    let alive = true;
    getMmrSpot(spotLoc.blackspot.id)
      .then((item) => alive && setSpotLive({ slug: spotLoc.slug, item }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [spotLoc, updatedAt]);

  const selected = isProbe(selectedSlug)
    ? probe?.key === selectedSlug
      ? probe.item ?? null
      : null
    : spotLoc
      ? spotLive?.slug === spotLoc.slug
        ? { location: { ...spotLive.item.location, ...spotLoc }, snapshot: spotLive.item.snapshot }
        : risk?.blackspots?.[spotLoc.blackspot.id]
          ? { location: spotLoc, snapshot: risk.blackspots[spotLoc.blackspot.id] }
          : null
      : null;

  const clearSelection = useCallback(() => {
    setSelectedSlug(null);
    setDetailsOpen(false);
    setProbe(null);
  }, []);

  const select = useCallback(
    (slug) => {
      setProbe(null);
      setSelectedSlug(slug);
      if (!desktop) setSheetExpanded(false);
    },
    [desktop],
  );

  const onTap = useCallback(
    async (latlng) => {
      const key = `probe:${++probeSeq.current}`;
      setDetailsOpen(false);
      setProbe({ key, tapped: { lat: latlng.lat, lng: latlng.lng } });
      // At overview zoom a tap also zooms in; once zoomed in the card is just nudged into view.
      setFly({ key: `${key}:fly`, forKey: key, lat: latlng.lat, lng: latlng.lng, zoom: 12.5, soft: true, cardH: 480 });
      setSelectedSlug(key);
      if (!desktop) setSheetExpanded(false);
      try {
        const item = await probeAtRegion(latlng.lat, latlng.lng, 'mmr');
        setProbe((p) => (p?.key === key ? { ...p, item } : p));
      } catch (err) {
        setProbe((p) => (p?.key === key ? { ...p, error: err.message } : p));
      }
    },
    [desktop],
  );

  // Deep link: /?probe=19.07,72.88 scores that point on load.
  const demoProbed = useRef(false);
  useEffect(() => {
    if (demoProbed.current) return;
    demoProbed.current = true;
    const [lat, lng] = (QUERY.get('probe') ?? '').split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) onTap({ lat, lng });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const centreOf = useCallback(
    (props) => {
      const f = stat?.areas.features.find((x) => x.properties.id === props.id);
      if (!f) return null;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      const pts = polys.flatMap((p) => p[0]);
      return { lat: pts.reduce((s, p) => s + p[1], 0) / pts.length, lng: pts.reduce((s, p) => s + p[0], 0) / pts.length };
    },
    [stat],
  );

  const onAreaSelect = useCallback(
    (props, latlng) => {
      const at = latlng ?? centreOf(props);
      setArea({ props, latlng: at });
      if (!latlng && at) setFly({ key: `area:${props.id}:${Date.now()}`, forKey: `area:${props.id}`, ...at, zoom: 11, cardH: 440 });
      if (!desktop) setSheetExpanded(false);
    },
    [centreOf, desktop],
  );

  useEffect(() => {
    if (!selectedSlug) setDetailsOpen(false);
  }, [selectedSlug]);

  const setHeatOnly = (on) => {
    setHeatOnlyState(on);
    if (on) clearSelection();
  };
  const setView = (v) => {
    setViewState(v);
    clearSelection();
    setArea(null);
    setHeatOnlyState(false);
    if (!desktop) setSheetExpanded(v === 'why');
  };
  const openDetails = () => {
    setDetailsOpen(true);
    if (!desktop) setSheetExpanded(true);
  };
  // From the why-panel or an area card: fly there (and open the black spot if there is one).
  const focusOn = ({ lat, lng, spot }) => {
    if (view !== 'live') {
      setViewState('live');
      setArea(null);
    }
    if (spot) select(`bs-${spot}`);
    else clearSelection();
    setFly({ key: `${lat},${lng}:${Date.now()}`, forKey: spot ? `bs-${spot}` : null, lat, lng, zoom: 14, cardH: spot ? 500 : 0 });
    if (!desktop) setSheetExpanded(false);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (detailsOpen) setDetailsOpen(false);
      else if (selectedSlug) clearSelection();
      else if (area) setArea(null);
      else if (heatOnly) setHeatOnlyState(false);
      else if (view === 'why') setView('live');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const showDrawer = Boolean(detailsOpen && selected && !heatOnly && view === 'live');
  const whyDesktop = desktop && view === 'why';
  const pad = useMemo(
    () =>
      desktop
        ? { left: whyDesktop ? 480 : railOpen && !heatOnly ? 336 : 24, right: showDrawer ? 420 : 24, top: 80, bottom: 24 }
        : { left: 16, right: 16, top: 120, bottom: heatOnly ? 90 : Math.round(window.innerHeight * 0.36) },
    [desktop, railOpen, heatOnly, showDrawer, whyDesktop],
  );

  let focus = null;
  let popup = null;
  if (view === 'areas' && area?.latlng) {
    const spots = stat.blackspots.filter((b) => b.blackspot.area === area.props.id);
    focus = { key: `area:${area.props.id}`, kind: 'area', ...area.latlng, ready: true, cardH: 440 };
    popup = (
      <AreaCard area={area.props} stats={risk?.areas?.[area.props.id]} spots={spots} onClose={() => setArea(null)} onSpot={(b) => focusOn({ lat: b.lat, lng: b.lng, spot: b.blackspot.id })} />
    );
  } else if (view === 'live' && isProbe(selectedSlug) && probe?.key === selectedSlug) {
    const at = probe.item?.location ?? probe.tapped;
    focus = { key: probe.key, kind: 'probe', lat: at.lat, lng: at.lng, ready: Boolean(probe.item || probe.error), cardH: 480 };
    const near = probe.item?.location.mmr?.nearestBlackspot;
    popup = probe.error ? (
      <PopoverError message={probe.error} onClose={clearSelection} />
    ) : probe.item ? (
      <Popover
        item={probe.item}
        mode={mode}
        onDetails={openDetails}
        onClose={clearSelection}
        extra={
          near ? (
            <p className="t2 mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-snug">
              <Icon name="warning" size={13} stroke={2} className="mt-[1px] shrink-0" />
              <span>
                {near.distanceM} m from the official black spot <span className="text-[var(--text)]">{near.place}</span> ({near.deaths} deaths).
              </span>
            </p>
          ) : null
        }
      />
    ) : (
      <PopoverLoading onClose={clearSelection} />
    );
  } else if (view === 'live' && spotLoc) {
    focus = { key: spotLoc.slug, kind: 'location', lat: spotLoc.lat, lng: spotLoc.lng, ready: Boolean(selected), cardH: 500 };
    popup = selected ? (
      <Popover item={selected} mode="accident" onDetails={openDetails} onClose={clearSelection} extra={<SpotRecord b={spotLoc.blackspot} compact />} />
    ) : (
      <PopoverLoading onClose={clearSelection} />
    );
  }

  // Fly to a deep-linked black spot once the static data arrives.
  const flewToHash = useRef(false);
  useEffect(() => {
    if (flewToHash.current || !spotLoc) return;
    flewToHash.current = true;
    setFly({ key: `hash:${spotLoc.slug}`, forKey: spotLoc.slug, lat: spotLoc.lat, lng: spotLoc.lng, zoom: 14, cardH: 500 });
  }, [spotLoc]);

  const railProps = {
    stat,
    risk,
    mode,
    view,
    selectedSlug,
    onSelect: (slug) => {
      select(slug);
      const loc = stat?.blackspots.find((b) => b.slug === slug);
      if (loc) setFly({ key: `${slug}:${Date.now()}`, forKey: slug, lat: loc.lat, lng: loc.lng, zoom: 14, cardH: 500 });
    },
    selectedArea: area?.props.id,
    onAreaSelect: (a) => onAreaSelect(a, null),
  };

  const drawer = selected && (
    <DetailDrawer
      item={selected}
      updatedAt={updatedAt}
      onClose={() => setDetailsOpen(false)}
      parts={MMR_PARTS}
      fetchHistory={getMmrSpotHistory}
      historyKey={spotLoc?.blackspot.id}
      extra={spotLoc ? <SpotRecord b={spotLoc.blackspot} /> : null}
    />
  );

  const legendMode = view === 'areas' ? 'areas' : mode;
  const legendScope = view === 'areas' ? 'hotspot model · average per area' : mode === 'landslide' ? 'hill roads · rain × slope' : 'live · 500 m road stretches';

  return (
    <main className="relative h-full w-full overflow-hidden">
      <MmrMap
        stat={stat}
        risk={risk}
        view={view === 'why' ? 'live' : view}
        mode={mode}
        selectedSlug={selectedSlug}
        onSelect={(slug) => {
          if (view !== 'live') setViewState('live');
          railProps.onSelect(slug);
        }}
        onTap={(latlng) => {
          if (view !== 'live') setViewState('live');
          onTap(latlng);
        }}
        onBlankClick={() => setArea(null)}
        onAreaSelect={onAreaSelect}
        selectedArea={area?.props.id}
        probe={view === 'live' ? probe : null}
        focus={focus}
        fly={fly}
        popup={popup}
        hidePopup={showDrawer}
        heatOnly={heatOnly}
        pad={pad}
      />

      <div className={`absolute z-[600] ${desktop ? 'top-4 right-4' : 'top-3 right-3 left-3 flex justify-center'}`}>
        <Toolbar
          {...data}
          view={view}
          setView={setView}
          views={VIEWS}
          mode={mode}
          setMode={setMode}
          heatOnly={heatOnly}
          setHeatOnly={setHeatOnly}
          compact={!desktop}
          leading={<RegionToggle region={region} setRegion={setRegion} compact={!desktop} />}
        />
      </div>

      <StatusPill health={health} error={error} weatherDown={risk?.weatherAvailable === false} />

      <AnimatePresence>
        {(desktop || heatOnly) && view !== 'why' && (
          <motion.div
            key={heatOnly ? 'legend-heat' : 'legend'}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={ease}
            className={
              heatOnly
                ? 'absolute bottom-6 left-1/2 z-[500] -translate-x-1/2'
                : `absolute bottom-6 z-[500] transition-[right] duration-300 ${showDrawer ? 'right-[436px]' : 'right-4'}`
            }
          >
            <Legend mode={legendMode} scope={legendScope} large={heatOnly} />
          </motion.div>
        )}
      </AnimatePresence>

      {desktop && !heatOnly && view !== 'why' && <MmrRail {...railProps} open={railOpen} setOpen={setRailOpen} />}

      {whyDesktop && (
        <motion.aside
          key="why"
          initial={{ opacity: 0, x: -16 }}
          animate={{ opacity: 1, x: 0 }}
          transition={ease}
          className="card no-scrollbar absolute top-4 bottom-4 left-4 z-[500] w-[448px] overflow-y-auto rounded-[22px]"
        >
          <InsightsPanel onClose={() => setView('live')} onFocus={focusOn} />
        </motion.aside>
      )}

      {desktop && (
        <AnimatePresence>
          {showDrawer && (
            <motion.aside
              key="drawer"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={ease}
              className="card no-scrollbar absolute top-[76px] right-4 bottom-4 z-[500] w-[388px] overflow-y-auto rounded-[22px]"
            >
              {drawer}
            </motion.aside>
          )}
        </AnimatePresence>
      )}

      {!desktop && !heatOnly && (
        <BottomSheet expanded={sheetExpanded} setExpanded={setSheetExpanded}>
          {view === 'why' ? <InsightsPanel onFocus={focusOn} /> : showDrawer ? drawer : <MmrRail {...railProps} mobile />}
        </BottomSheet>
      )}
    </main>
  );
}
