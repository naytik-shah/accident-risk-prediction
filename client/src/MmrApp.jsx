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
import { getMmrSpot, getMmrSpotHistory, probeAtRegion, removeReport, simulateTrip, stopSimulatedTrip, voteReport } from './api/client';
import { MMR_PARTS, REPORTS_PART } from './lib/risk';
import { IconButton } from './components/Controls';
import AuthDialog from './components/AuthDialog';
import AccountSheet from './components/AccountSheet';
import ReportSheet from './components/ReportSheet';
import ReportCard from './components/ReportCard';
import { useAuth } from './hooks/useAuth';
import { useLive } from './hooks/useLive';
import { useTrip } from './hooks/useTrip';

// MMR view (PRD §3, TRD §18): the project's main screen.
const ease = { type: 'spring', stiffness: 380, damping: 38 };
const VIEWS = [
  { value: 'live', label: 'Map' },
  { value: 'areas', label: 'Areas' },
  { value: 'why', label: 'Why' },
];
const SHEET_PEEK = 0.24; // phone sheet at rest: just the region score, so the map gets the room
const isProbe = (key) => typeof key === 'string' && key.startsWith('probe:');
const QUERY = new URLSearchParams(window.location.search);

function StatusPill({ health, error, weatherDown }) {
  let msg = null;
  if (error) msg = "We can't reach the server right now. Try again in a minute.";
  else if (health && health.mongo !== 'up') msg = 'Saved data is not available right now.';
  else if (health && health.ml?.up && !health.ml.mmr) msg = 'The risk model is not ready yet.';
  else if (weatherDown) msg = 'Live weather is not available, so scores use only the road layout and the time of day.';
  else if (health && !health.ml?.up) msg = 'The risk model is switched off right now, so some scores may be missing.';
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

/** v3 notices (new report, trip sharing, pick a spot): same pill as StatusPill, under the toolbar. */
function LiveNotices({ items, desktop }) {
  return (
    <div className={`pointer-events-none absolute left-1/2 z-[650] flex -translate-x-1/2 flex-col items-center gap-1.5 ${desktop ? 'top-[76px]' : 'top-[112px]'}`}>
      <AnimatePresence>
        {items.map((n) => (
          <motion.div
            key={n.key}
            layout
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -12, opacity: 0 }}
            className="card pointer-events-auto flex max-w-[92vw] items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-medium"
          >
            <Icon name={n.icon} size={14} stroke={2.2} className="shrink-0" style={n.color ? { color: n.color } : undefined} />
            <span className="truncate">{n.text}</span>
            {n.action && (
              <button type="button" onClick={n.action.onClick} className="chip -my-1 -mr-2 ml-1 shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium">
                {n.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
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
        {!compact && ' The road-layout model learns from black spots, so a black spot always scores high on road layout.'}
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
  const [liveLayer, setLiveLayer] = useState(false); // new colour system: colour roads by the live multiple instead of the road alone
  const [heatOnly, setHeatOnlyState] = useState(() => QUERY.get('view') === 'heat');
  const [railOpen, setRailOpen] = useState(true);
  const [sheetExpanded, setSheetExpanded] = useState(() => QUERY.get('view') === 'why');
  const [selectedSlug, setSelectedSlug] = useState(() => (window.location.hash.startsWith('#bs-') ? window.location.hash.slice(1).split('/')[0] : null));
  const [detailsOpen, setDetailsOpen] = useState(() => window.location.hash.endsWith('/details'));
  const [probe, setProbe] = useState(null); // { key, tapped, item?, error? }
  const [spotLive, setSpotLive] = useState(null); // { slug, item } with live traffic
  const [area, setArea] = useState(null); // { props, latlng }
  const [fly, setFly] = useState(null);
  // Black-spot history (old data): off in the live view, on in Areas and Why. One switch per view.
  const [spotsByView, setSpotsByView] = useState({ live: false, areas: true, why: true });
  const probeSeq = useRef(0);

  // ---- v3: accounts, live reports, shared trips (TRD §21–§25) ----
  const auth = useAuth();
  const trip = useTrip();
  const [reportId, setReportId] = useState(null);
  const [dialog, setDialog] = useState(null); // 'auth' | 'account' | 'report'
  const [authReason, setAuthReason] = useState(null);
  const [afterAuth, setAfterAuth] = useState(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(null);
  const [toast, setToast] = useState(null); // { key, icon, text, color? }
  const sentByMe = useRef(new Set());
  const showToast = useCallback((t) => setToast({ key: Date.now(), ...t }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  const feed = useLive({
    user: auth.user,
    onPatch: data.applyPatch,
    onNewReport: (r) => {
      if (sentByMe.current.has(r.id)) return;
      showToast({ icon: r.icon, text: `New report: ${r.label}${r.area ? ` · ${r.area}` : ''}` });
    },
  });
  // Reports you said are gone leave your own map at once; for everyone else they go after enough "Gone" votes.
  const shownReports = useMemo(() => feed.reports.filter((r) => r.myVote !== 'gone'), [feed.reports]);
  const report = reportId ? feed.reports.find((r) => r.id === reportId) ?? null : null;
  const simulating = feed.trips.dots.some((d) => d.simulated);
  const tripDots = feed.trips.dots.map((d) => (d.id === trip.tripId ? { ...d, mine: true } : d));
  const needLogin = useCallback((reason, then = null) => {
    setAuthReason(reason);
    setAfterAuth(() => then);
    setDialog('auth');
  }, []);
  const openReport = () => (auth.user ? setDialog('report') : needLogin('to send a live report', () => setDialog('report')));
  const openAccount = () => (auth.user ? setDialog('account') : needLogin(null));

  useEffect(() => {
    const hash = selectedSlug && !isProbe(selectedSlug) ? `#${selectedSlug}${detailsOpen ? '/details' : ''}` : '';
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
  }, [selectedSlug, detailsOpen]);

  const spotLoc = useMemo(() => stat?.blackspots.find((b) => b.slug === selectedSlug) ?? null, [stat, selectedSlug]);

  // A selected black spot shows the refresh snapshot at once, then the live-traffic version.
  // v3: it is re-fetched when a live report changes, so its card and breakdown stay current.
  useEffect(() => {
    if (!spotLoc) return undefined;
    let alive = true;
    getMmrSpot(spotLoc.blackspot.id)
      .then((item) => alive && setSpotLive({ slug: spotLoc.slug, item }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [spotLoc, updatedAt, feed.version]);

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
    setReportId(null);
  }, []);

  const select = useCallback(
    (slug) => {
      setProbe(null);
      setReportId(null);
      setSelectedSlug(slug);
      if (!desktop) setSheetExpanded(false);
    },
    [desktop],
  );

  const onTap = useCallback(
    async (latlng) => {
      const key = `probe:${++probeSeq.current}`;
      setReportId(null);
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

  // v3: an open road card is re-scored (cheaply, from the server's cached inputs) when a report
  // changes, and every 15 s while shared trips are reporting speeds.
  const probeRef = useRef(probe);
  probeRef.current = probe;
  const rescoreProbe = useCallback(async () => {
    const p = probeRef.current;
    if (!p?.item) return;
    try {
      const item = await probeAtRegion(p.tapped.lat, p.tapped.lng, 'mmr');
      setProbe((cur) => (cur?.key === p.key ? { ...cur, item } : cur));
    } catch {
      // keep the card as it is
    }
  }, []);
  useEffect(() => {
    if (feed.version > 1) rescoreProbe();
  }, [feed.version, rescoreProbe]);
  const tripsActive = feed.trips.cells.length > 0;
  useEffect(() => {
    if (!tripsActive) return undefined;
    const id = setInterval(rescoreProbe, 15000);
    return () => clearInterval(id);
  }, [tripsActive, rescoreProbe]);

  const selectReport = useCallback(
    (id) => {
      setProbe(null);
      setSelectedSlug(null);
      setDetailsOpen(false);
      setReportId(id);
      if (!desktop) setSheetExpanded(false);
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
      if (picking) {
        setPicking(false);
        setDialog('report');
      } else if (reportId) setReportId(null);
      else if (detailsOpen) setDetailsOpen(false);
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
  // Phones: a card docks at the bottom of the screen (in place of the sheet), so the map keeps the
  // space above it; `dockH` is that card's measured height.
  const [dockH, setDockH] = useState(0);
  const dockObserver = useRef(null);
  const dockRef = useCallback((el) => {
    dockObserver.current?.disconnect();
    if (!el) return setDockH(0);
    dockObserver.current = new ResizeObserver(() => setDockH(Math.round(el.getBoundingClientRect().height)));
    dockObserver.current.observe(el);
  }, []);
  const pad = useMemo(
    () =>
      desktop
        ? { left: whyDesktop ? 480 : railOpen && !heatOnly ? 336 : 24, right: showDrawer ? 420 : 24, top: 80, bottom: 24 }
        : { left: 16, right: 16, top: 120, bottom: heatOnly ? 90 : dockH ? dockH + 8 : Math.round(window.innerHeight * SHEET_PEEK), dock: true },
    [desktop, railOpen, heatOnly, showDrawer, whyDesktop, dockH],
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
  } else if (view === 'live' && report) {
    focus = { key: `report:${report.id}`, kind: 'location', lat: report.lat, lng: report.lng, ready: true, cardH: 300 };
    popup = (
      <ReportCard
        report={report}
        user={auth.user}
        onClose={() => setReportId(null)}
        onNeedLogin={() => needLogin('to confirm or dismiss reports')}
        onVote={async (value) => {
          const res = await voteReport(report.id, value);
          setReportId(null);
          await feed.reloadReports();
          if (value === 'still') showToast({ icon: 'check', text: `Thanks. Marked as still there (${res.report.still} ${res.report.still === 1 ? 'person says' : 'people say'} so)` });
          else if (res.hidden) showToast({ icon: 'check', text: 'Report removed from the map' });
          else showToast({ icon: 'check', text: `Hidden on your map. It leaves everyone's map after ${res.goneNeeded} people say it is gone.` });
        }}
        onRemove={async () => {
          await removeReport(report.id);
          setReportId(null);
          await feed.reloadReports();
          showToast({ icon: 'check', text: 'Report removed' });
        }}
      />
    );
  } else if (view === 'live' && spotLoc) {
    focus = { key: spotLoc.slug, kind: 'location', lat: spotLoc.lat, lng: spotLoc.lng, ready: Boolean(selected), cardH: 500 };
    popup = selected ? (
      <Popover item={selected} mode="accident" onDetails={openDetails} onClose={clearSelection} extra={<SpotRecord b={spotLoc.blackspot} compact />} />
    ) : (
      <PopoverLoading onClose={clearSelection} />
    );
  }

  const docked = !desktop && Boolean(popup) && !showDrawer && !heatOnly;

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
      parts={selected.snapshot?.components?.reports ? [...MMR_PARTS, REPORTS_PART] : MMR_PARTS}
      fetchHistory={getMmrSpotHistory}
      historyKey={spotLoc?.blackspot.id}
      extra={spotLoc ? <SpotRecord b={spotLoc.blackspot} /> : null}
    />
  );

  const legendMode = view === 'areas' ? 'areas' : mode;
  const legendRows = [
    mode === 'accident' && !heatOnly && spotsByView[view] ? 'blackspot' : null,
    view === 'live' && !heatOnly && shownReports.length ? 'report' : null,
    view === 'live' && !heatOnly && tripDots.length ? 'trip' : null,
  ].filter(Boolean);
  const legendScope = view === 'areas' ? 'average per area' : mode === 'landslide' ? 'hill roads · rain × slope' : data.risk?.calibration === 'multiple' ? 'every 500 m of road' : 'live · 500 m road stretches';

  return (
    <main className="relative h-full w-full overflow-hidden">
      <MmrMap
        stat={stat}
        risk={risk}
        liveLayer={liveLayer}
        view={view === 'why' ? 'live' : view}
        mode={mode}
        selectedSlug={selectedSlug}
        onSelect={(slug) => {
          if (view !== 'live') setViewState('live');
          railProps.onSelect(slug);
        }}
        onTap={(latlng) => {
          if (picking) {
            setPicking(false);
            setPicked({ lat: latlng.lat, lng: latlng.lng, at: Date.now() });
            setDialog('report');
            return;
          }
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
        docked={!desktop}
        heatOnly={heatOnly}
        pad={pad}
        reports={shownReports}
        selectedReport={reportId}
        onReportSelect={(id) => {
          if (view !== 'live') setViewState('live');
          selectReport(id);
        }}
        tripDots={tripDots}
        picking={picking}
        showSpots={spotsByView[view] ?? false}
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
          spots={mode === 'accident' ? { on: spotsByView[view] ?? false, set: (on) => setSpotsByView((s) => ({ ...s, [view]: on })) } : null}
          leading={<RegionToggle region={region} setRegion={setRegion} />}
          extra={
            <>
              {desktop ? (
                <button
                  type="button"
                  onClick={openReport}
                  className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition hover:bg-[var(--card-2)] active:scale-95"
                >
                  <Icon name="megaphone" size={15} stroke={2} />
                  Report
                </button>
              ) : (
                <IconButton onClick={openReport} label="Send a live report">
                  <Icon name="megaphone" size={16} stroke={2} />
                </IconButton>
              )}
              <IconButton onClick={openAccount} label={auth.user ? `Account: ${auth.user.name}` : 'Log in'} active={trip.sharing}>
                <Icon name={trip.sharing ? 'nav' : 'user'} size={16} stroke={2} />
              </IconButton>
            </>
          }
        />
      </div>

      <LiveNotices
        desktop={desktop}
        items={[
          picking && {
            key: 'picking',
            icon: 'tap',
            text: 'Tap the road where it is',
            action: { label: 'Cancel', onClick: () => { setPicking(false); setDialog('report'); } },
          },
          trip.sharing && {
            key: 'trip',
            icon: 'nav',
            color: '#2a78d6',
            text: trip.error ?? (trip.fix ? `Sharing your trip · location accurate to ${trip.fix.accuracy} m · ${trip.sent} updates sent` : 'Sharing your trip · finding your location…'),
            action: { label: 'Stop', onClick: () => trip.stop() },
          },
          simulating && !picking && { key: 'sim', icon: 'car', color: '#8c8c95', text: 'Simulated trip running (demo data)' },
          toast,
        ].filter(Boolean)}
      />

      <AuthDialog
        open={dialog === 'auth'}
        onClose={() => setDialog(null)}
        desktop={desktop}
        auth={auth}
        reason={authReason}
        onDone={() => {
          if (afterAuth) afterAuth();
          setAfterAuth(null);
        }}
      />
      <AccountSheet
        open={dialog === 'account'}
        onClose={() => setDialog(null)}
        desktop={desktop}
        auth={auth}
        trip={trip}
        simulating={simulating}
        myReports={feed.reports.filter((r) => r.mine).length}
        onSimulate={async () => {
          await simulateTrip();
          if (view !== 'live') setView('live');
          setFly({ key: `sim:${Date.now()}`, lat: 19.12, lng: 72.93, zoom: 12.5 });
          showToast({ icon: 'car', text: 'Simulated trip started: Thane → Sion' });
        }}
        onStopSimulation={stopSimulatedTrip}
      />
      <ReportSheet
        open={dialog === 'report'}
        onClose={() => setDialog(null)}
        desktop={desktop}
        types={feed.types}
        picked={picked}
        onPick={() => {
          setDialog(null);
          clearSelection();
          if (view !== 'live') setView('live');
          setHeatOnlyState(false);
          setPicking(true);
          if (!desktop) setSheetExpanded(false);
        }}
        onSent={(r) => {
          sentByMe.current.add(r.id);
          feed.reloadReports();
          showToast({ icon: 'check', text: `Report sent: ${r.label}. Others can see it now.` });
        }}
      />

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
                : `absolute bottom-6 z-[500] transition-[right] duration-300 ${showDrawer ? 'right-[482px]' : 'right-[62px]'}`
            }
          >
            <Legend mode={legendMode} scope={legendScope} large={heatOnly} rows={legendRows} multiple={data.risk?.calibration === 'multiple'} liveLayer={liveLayer} onLiveLayer={data.risk?.liveScores ? setLiveLayer : null} />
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

      {!desktop && !heatOnly && !docked && (
        <BottomSheet expanded={sheetExpanded} setExpanded={setSheetExpanded} peek={SHEET_PEEK}>
          {view === 'why' ? <InsightsPanel onFocus={focusOn} /> : showDrawer ? drawer : <MmrRail {...railProps} mobile />}
        </BottomSheet>
      )}

      {/* Phones: the road / spot / report / area card docks at the bottom (like a maps app) instead of
          floating over the small map, so the map above stays free to pinch and drag. */}
      <AnimatePresence>
        {docked && (
          <motion.div
            key="dock"
            ref={dockRef}
            initial={{ y: 48, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 48, opacity: 0 }}
            transition={ease}
            className="card no-scrollbar absolute right-0 bottom-0 left-0 z-[560] max-h-[58%] overflow-y-auto rounded-t-[24px] pb-[env(safe-area-inset-bottom)] text-[13px] leading-[1.4]"
          >
            <div className="mx-auto mt-2 h-[5px] w-10 rounded-full bg-[var(--line-2)]" />
            {popup}
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
