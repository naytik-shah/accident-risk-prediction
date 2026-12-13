import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RiskMap from './components/RiskMap';
import Rail from './components/Rail';
import Toolbar from './components/Toolbar';
import Popover, { PopoverError, PopoverLoading } from './components/Popover';
import DistrictCard from './components/DistrictCard';
import DetailDrawer from './components/DetailDrawer';
import BottomSheet from './components/BottomSheet';
import Legend from './components/Legend';
import Icon from './components/Icon';
import { useRiskData } from './hooks/useRiskData';
import { useIsDesktop } from './hooks/useMedia';
import RegionToggle from './components/RegionToggle';
import HighwayCard from './components/HighwayCard';
import { getBoundary, getDistricts, getHighways, probeAt } from './api/client';

const ease = { type: 'spring', stiffness: 380, damping: 38 };
const STATE_VIEWS = [
  { value: 'live', label: 'Overview' },
  { value: 'districts', label: 'Districts' },
];
const isProbe = (key) => typeof key === 'string' && key.startsWith('probe:');
// Demo links, read once: ?view=heat | ?view=districts[&district=Nashik] | ?probe=lat,lng
const QUERY = new URLSearchParams(window.location.search);

function StatusPill({ health, error }) {
  let msg = null;
  if (error) msg = `Backend unreachable — ${error}`;
  else if (health && health.mongo !== 'up') msg = 'Database offline';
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

export default function StateApp({ region, setRegion }) {
  const desktop = useIsDesktop();
  const data = useRiskData();
  const { items, grid, updatedAt, health, error } = data;
  const [mode, setMode] = useState('accident');
  const [view, setViewState] = useState(() => (QUERY.get('view') === 'districts' ? 'districts' : 'live'));
  const [boundary, setBoundary] = useState(null);
  const [districts, setDistricts] = useState(null);
  const [heatOnly, setHeatOnlyState] = useState(() => QUERY.get('view') === 'heat');
  const [railOpen, setRailOpen] = useState(true);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  // Selection: a fixed location slug, or "probe:<n>" for a tapped road.
  // Mirrors the URL hash (#malshej-ghat, #malshej-ghat/details) for demos.
  const [selectedSlug, setSelectedSlug] = useState(() => window.location.hash.slice(1).split('/')[0] || null);
  const [detailsOpen, setDetailsOpen] = useState(() => window.location.hash.endsWith('/details'));
  const [probe, setProbe] = useState(null); // { key, tapped, item?, error? }
  const [district, setDistrict] = useState(null); // { props, latlng }
  // Major highways layer (TRD §4d) — the only v2 addition to the statewide view.
  const [highways, setHighways] = useState(null);
  const [showHighways, setShowHighways] = useState(true);
  const [showSpots, setShowSpots] = useState(false); // black-spot history: off in the live view (it is old data)
  const [highwayPick, setHighwayPick] = useState(null); // { kind: 'segment' | 'blackspot', data, latlng }
  const probeSeq = useRef(0);

  useEffect(() => {
    getBoundary().then(setBoundary).catch(() => setBoundary(null));
    getDistricts().then(setDistricts).catch(() => setDistricts(null));
  }, []);

  // Segment scores follow the statewide refresh (they reuse the grid's weather).
  useEffect(() => {
    // A failed fetch keeps the last highways on screen (it used to blank the whole layer); a reply with no scores yet
    // (server still starting) is asked for again a few seconds later.
    let alive = true;
    let retry;
    const load = () =>
      getHighways()
        .then((h) => {
          if (!alive) return;
          setHighways((cur) => (Object.keys(h.scores ?? {}).length || !cur ? h : cur));
          if (!Object.keys(h.scores ?? {}).length) retry = setTimeout(load, 5000);
        })
        .catch(() => alive && (retry = setTimeout(load, 5000)));
    load();
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [updatedAt]);

  useEffect(() => {
    const hash = selectedSlug && !isProbe(selectedSlug) ? `#${selectedSlug}${detailsOpen ? '/details' : ''}` : '';
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  }, [selectedSlug, detailsOpen]);

  const selected = isProbe(selectedSlug)
    ? probe?.key === selectedSlug
      ? probe.item ?? null
      : null
    : items.find((i) => i.location.slug === selectedSlug) ?? null;

  const clearSelection = useCallback(() => {
    setSelectedSlug(null);
    setDetailsOpen(false);
    setProbe(null);
    setHighwayPick(null);
  }, [setDetailsOpen]);

  const select = useCallback(
    (slug) => {
      setProbe(null);
      setHighwayPick(null);
      setSelectedSlug(slug);
      if (!desktop) setSheetExpanded(false);
    },
    [desktop],
  );

  // Tap anywhere (Live view): score the road under the tap on demand.
  const onTap = useCallback(
    async (latlng) => {
      const key = `probe:${++probeSeq.current}`;
      setDetailsOpen(false);
      setHighwayPick(null);
      setProbe({ key, tapped: { lat: latlng.lat, lng: latlng.lng } });
      setSelectedSlug(key);
      if (!desktop) setSheetExpanded(false);
      try {
        const item = await probeAt(latlng.lat, latlng.lng);
        setProbe((p) => (p?.key === key ? { ...p, item } : p));
      } catch (err) {
        setProbe((p) => (p?.key === key ? { ...p, error: err.message } : p));
      }
    },
    [desktop, setDetailsOpen],
  );

  // Demo link: /?probe=19.34,73.79 scores that point on load.
  const demoProbed = useRef(false);
  useEffect(() => {
    if (demoProbed.current) return;
    demoProbed.current = true;
    const q = QUERY.get('probe');
    const [lat, lng] = (q ?? '').split(',').map(Number);
    if (Number.isFinite(lat) && Number.isFinite(lng)) onTap({ lat, lng });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Demo link: /?view=districts&district=Nashik opens that district's card.
  const demoDistrict = useRef(false);
  useEffect(() => {
    const name = QUERY.get('district');
    if (!districts || !name || demoDistrict.current) return;
    demoDistrict.current = true;
    const f = districts.features.find((x) => x.properties.name.toLowerCase() === name.toLowerCase());
    if (f) onDistrictSelect(f.properties, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [districts]);

  const onDistrictSelect = useCallback(
    (props, latlng) => {
      // From the list there's no click point: use the district's own centre.
      let at = latlng;
      let bounds = null;
      if (!at && districts) {
        const f = districts.features.find((x) => x.properties.name === props.name);
        const pts = f.geometry.coordinates.flatMap((p) => p[0]);
        at = { lat: pts.reduce((s, p) => s + p[1], 0) / pts.length, lng: pts.reduce((s, p) => s + p[0], 0) / pts.length };
        const ys = pts.map((p) => p[1]);
        const xs = pts.map((p) => p[0]);
        bounds = [
          [Math.min(...ys), Math.min(...xs)],
          [Math.max(...ys), Math.max(...xs)],
        ];
      }
      setDistrict({ props, latlng: at, fly: !latlng, bounds });
      if (!desktop) setSheetExpanded(false);
    },
    [districts, desktop],
  );

  useEffect(() => {
    if (!selectedSlug) setDetailsOpen(false);
  }, [selectedSlug, setDetailsOpen]);

  const setHeatOnly = (on) => {
    setHeatOnlyState(on);
    if (on) clearSelection();
  };
  const setView = (v) => {
    setViewState(v);
    clearSelection();
    setDistrict(null);
    setHeatOnlyState(false);
  };
  const openDetails = () => {
    setDetailsOpen(true);
    if (!desktop) setSheetExpanded(true);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (detailsOpen) setDetailsOpen(false);
      else if (selectedSlug || highwayPick) clearSelection();
      else if (district) setDistrict(null);
      else if (heatOnly) setHeatOnlyState(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailsOpen, selectedSlug, district, heatOnly, clearSelection, setDetailsOpen, highwayPick]);

  const showDrawer = Boolean(detailsOpen && selected && !heatOnly && view === 'live');
  const pad = useMemo(
    () =>
      desktop
        ? { left: railOpen && !heatOnly ? 336 : 24, right: showDrawer ? 420 : 24, top: 80, bottom: 24 }
        : { left: 16, right: 16, top: 120, bottom: heatOnly ? 90 : Math.round(window.innerHeight * 0.36) },
    [desktop, railOpen, heatOnly, showDrawer],
  );

  // What the map should anchor its popover to, and what goes in it.
  let focus = null;
  let popup = null;
  if (view === 'live' && highwayPick) {
    focus = { key: `hw:${highwayPick.data.id}`, kind: 'highway', ...highwayPick.latlng, fly: false, ready: true };
    popup = <HighwayCard pick={highwayPick} highways={highways} onClose={() => setHighwayPick(null)} />;
  } else if (view === 'districts' && district) {
    focus = { key: `district:${district.props.name}`, kind: 'district', ...district.latlng, fly: district.fly, bounds: district.bounds };
    popup = <DistrictCard district={district.props} onClose={() => setDistrict(null)} />;
  } else if (view === 'live' && isProbe(selectedSlug) && probe?.key === selectedSlug) {
    const at = probe.item?.location ?? probe.tapped;
    // `ready` re-keys the popover when the result lands so it auto-pans into view at full size.
    focus = { key: probe.key, kind: 'probe', lat: at.lat, lng: at.lng, fly: false, ready: Boolean(probe.item || probe.error) };
    popup = probe.error ? (
      <PopoverError message={probe.error} onClose={clearSelection} />
    ) : probe.item ? (
      <Popover item={probe.item} mode={mode} onDetails={openDetails} onClose={clearSelection} />
    ) : (
      <PopoverLoading onClose={clearSelection} />
    );
  } else if (view === 'live' && selected) {
    focus = { key: selected.location.slug, kind: 'location', lat: selected.location.lat, lng: selected.location.lng, fly: true };
    popup = <Popover item={selected} mode={mode} onDetails={openDetails} onClose={clearSelection} />;
  }

  const railProps = {
    items,
    mode,
    selectedSlug,
    onSelect: select,
    view,
    districts,
    selectedDistrict: district?.props.name,
    onDistrictSelect: (d) => onDistrictSelect(d, null),
  };

  return (
    <main className="relative h-full w-full overflow-hidden">
      <RiskMap
        items={items}
        grid={grid}
        boundary={boundary}
        districts={districts}
        view={view}
        mode={mode}
        selectedSlug={selectedSlug}
        onSelect={select}
        onTap={onTap}
        onBlankClick={() => setDistrict(null)}
        onDistrictSelect={onDistrictSelect}
        selectedDistrict={district?.props.name}
        probe={view === 'live' ? probe : null}
        focus={focus}
        popup={popup}
        hidePopup={showDrawer}
        heatOnly={heatOnly}
        pad={pad}
        highways={showHighways && view === 'live' ? highways : null}
        spots={showSpots && view === 'live' ? highways?.blackspots ?? null : null}
        onHighwayPick={(pick) => {
          setSelectedSlug(null);
          setProbe(null);
          setDetailsOpen(false);
          setHighwayPick(pick);
        }}
      />

      <div className={`absolute z-[600] ${desktop ? 'top-4 right-4' : 'top-3 right-3 left-3 flex justify-center'}`}>
        <Toolbar
          {...data}
          view={view}
          setView={setView}
          views={STATE_VIEWS}
          mode={mode}
          setMode={setMode}
          heatOnly={heatOnly}
          setHeatOnly={setHeatOnly}
          compact={!desktop}
          leading={<RegionToggle region={region} setRegion={setRegion} />}
          spots={view === 'live' && mode === 'accident' ? { on: showSpots, set: setShowSpots } : null}
          extra={
            view === 'live' && mode === 'accident' ? (
              <button
                type="button"
                onClick={() => setShowHighways(!showHighways)}
                aria-pressed={showHighways}
                title="Major highways: live risk by 10 km stretch, with official black spots"
                className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition active:scale-95 ${showHighways ? 'bg-[var(--card-2)]' : 't2 hover:bg-[var(--card-2)]'}`}
              >
                <Icon name="truck" size={15} stroke={2} />
                {desktop && 'Highways'}
              </button>
            ) : null
          }
        />
      </div>

      <StatusPill health={health} error={error} />

      <AnimatePresence>
        {(desktop || heatOnly) && (
          <motion.div
            key={heatOnly ? 'legend-heat' : 'legend'}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={ease}
            className={
              heatOnly
                ? 'absolute bottom-6 left-1/2 z-[500] -translate-x-1/2'
                : `absolute bottom-6 z-[500] transition-[right] duration-300 ${showDrawer ? 'right-[482px]' : 'right-[62px]'}`
            }
          >
            <Legend mode={view === 'districts' ? 'districts' : mode} large={heatOnly} rows={showSpots && view === 'live' && mode === 'accident' ? ['blackspot'] : []} />
          </motion.div>
        )}
      </AnimatePresence>

      {desktop && !heatOnly && <Rail {...railProps} open={railOpen} setOpen={setRailOpen} />}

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
              <DetailDrawer item={selected} updatedAt={updatedAt} onClose={() => setDetailsOpen(false)} />
            </motion.aside>
          )}
        </AnimatePresence>
      )}

      {!desktop && !heatOnly && (
        <BottomSheet expanded={sheetExpanded} setExpanded={setSheetExpanded}>
          {showDrawer ? (
            <DetailDrawer item={selected} updatedAt={updatedAt} onClose={() => setDetailsOpen(false)} />
          ) : (
            <Rail {...railProps} mobile />
          )}
        </BottomSheet>
      )}
    </main>
  );
}
