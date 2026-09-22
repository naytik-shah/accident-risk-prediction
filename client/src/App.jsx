import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RiskMap from './components/RiskMap';
import Rail from './components/Rail';
import Toolbar from './components/Toolbar';
import Popover from './components/Popover';
import DetailDrawer from './components/DetailDrawer';
import BottomSheet from './components/BottomSheet';
import Legend from './components/Legend';
import Icon from './components/Icon';
import { useRiskData } from './hooks/useRiskData';
import { useIsDesktop } from './hooks/useMedia';
import { getBoundary } from './api/client';

const ease = { type: 'spring', stiffness: 380, damping: 38 };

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

export default function App() {
  const desktop = useIsDesktop();
  const data = useRiskData();
  const { items, grid, updatedAt, health, error } = data;
  const [mode, setMode] = useState('accident');
  const [boundary, setBoundary] = useState(null);
  const [heatOnly, setHeatOnlyState] = useState(() => new URLSearchParams(window.location.search).get('view') === 'heat');
  const [railOpen, setRailOpen] = useState(true);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  // Selection mirrors the URL hash (#malshej-ghat) so a location can be deep-linked during a demo.
  // `#slug/details` also opens the details panel.
  const [selectedSlug, setSelectedSlug] = useState(() => window.location.hash.slice(1).split('/')[0] || null);
  const [detailsOpen, setDetailsOpen] = useState(() => window.location.hash.endsWith('/details'));

  useEffect(() => {
    getBoundary().then(setBoundary).catch(() => setBoundary(null));
  }, []);

  useEffect(() => {
    window.history.replaceState(null, '', selectedSlug ? `#${selectedSlug}${detailsOpen ? '/details' : ''}` : window.location.pathname);
  }, [selectedSlug, detailsOpen]);

  const selected = items.find((i) => i.location.slug === selectedSlug) ?? null;

  const select = useCallback(
    (slug) => {
      setSelectedSlug(slug);
      if (!desktop) setSheetExpanded(false);
    },
    [desktop],
  );
  const clearSelection = useCallback(() => {
    setSelectedSlug(null);
    setDetailsOpen(false);
  }, []);
  // A popup closing (map click, switching pins) only clears if it's still the
  // current one — and not when it was hidden because the details drawer opened.
  const detailsRef = useRef(detailsOpen);
  detailsRef.current = detailsOpen;
  const onPopupClose = useCallback((slug) => {
    if (detailsRef.current) return;
    setSelectedSlug((cur) => (cur === slug ? null : cur));
  }, []);
  useEffect(() => {
    if (!selectedSlug) setDetailsOpen(false);
  }, [selectedSlug]);

  const setHeatOnly = (on) => {
    setHeatOnlyState(on);
    if (on) clearSelection();
  };
  const openDetails = () => {
    setDetailsOpen(true);
    if (!desktop) setSheetExpanded(true);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (detailsOpen) setDetailsOpen(false);
      else if (selectedSlug) clearSelection();
      else if (heatOnly) setHeatOnlyState(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailsOpen, selectedSlug, heatOnly, clearSelection]);

  const showDrawer = Boolean(detailsOpen && selected && !heatOnly);
  const pad = useMemo(
    () =>
      desktop
        ? { left: railOpen && !heatOnly ? 336 : 24, right: showDrawer ? 420 : 24, top: 80, bottom: 24 }
        : { left: 16, right: 16, top: 80, bottom: heatOnly ? 90 : Math.round(window.innerHeight * 0.36) },
    [desktop, railOpen, heatOnly, showDrawer],
  );

  const popup = selected ? <Popover item={selected} mode={mode} onDetails={openDetails} onClose={clearSelection} /> : null;

  return (
    <main className="relative h-full w-full overflow-hidden">
      <RiskMap
        items={items}
        grid={grid}
        boundary={boundary}
        mode={mode}
        selectedSlug={selectedSlug}
        onSelect={select}
        onPopupClose={onPopupClose}
        popup={popup}
        hidePopup={showDrawer}
        heatOnly={heatOnly}
        pad={pad}
      />

      <div className={`absolute z-[600] ${desktop ? 'top-4 right-4' : 'top-3 right-3 left-3 flex justify-center'}`}>
        <Toolbar {...data} mode={mode} setMode={setMode} heatOnly={heatOnly} setHeatOnly={setHeatOnly} compact={!desktop} />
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
                : `absolute bottom-6 z-[500] transition-[right] duration-300 ${showDrawer ? 'right-[436px]' : 'right-4'}`
            }
          >
            <Legend mode={mode} large={heatOnly} />
          </motion.div>
        )}
      </AnimatePresence>

      {desktop && !heatOnly && (
        <Rail items={items} mode={mode} selectedSlug={selectedSlug} onSelect={select} open={railOpen} setOpen={setRailOpen} />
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
            <Rail items={items} mode={mode} selectedSlug={selectedSlug} onSelect={select} mobile />
          )}
        </BottomSheet>
      )}
    </main>
  );
}
