import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { IconButton, Segmented, Switch } from './Controls';
import Icon from './Icon';
import { timeAgo } from '../lib/risk';
import { useNow } from '../hooks/useMedia';
import { LIVE_INTERVAL_MS } from '../hooks/useRiskData';

const VIEWS = [
  { value: 'live', label: 'Map' },
  { value: 'districts', label: 'Districts' },
];
const MODES = [
  { value: 'accident', label: 'Accident' },
  { value: 'landslide', label: 'Landslide' },
];

function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const Divider = ({ className = 'mx-0.5' }) => <div className={`${className} h-5 w-px bg-[var(--line-2)]`} />;

/** One row of the ⋯ menu: icon, label (+ optional hint) and an optional control on the right. */
function MenuRow({ icon, label, hint, onClick, right, disabled }) {
  const body = (
    <>
      {typeof icon === 'string' ? <Icon name={icon} size={15} stroke={2} className="t2 shrink-0" /> : icon}
      <span className="min-w-0 flex-1 text-left leading-tight">
        <span className="block text-[12.5px] font-medium">{label}</span>
        {hint && <span className="t3 mono block text-[10.5px]">{hint}</span>}
      </span>
      {right}
    </>
  );
  const cls = 'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2';
  return onClick ? (
    <button type="button" onClick={onClick} disabled={disabled} className={`${cls} transition hover:bg-[var(--card-2)] active:scale-[0.98] disabled:opacity-50`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * Floating control strip. The bar keeps what people use most: view, mode, the live status and `extra`
 * (Report + account in MMR, Highways in the statewide view). Auto-refresh (TRD §8), Refresh now,
 * Heatmap and the region switch (`leading`) sit in the ⋯ menu. On a phone (`compact`) it stacks
 * into two rows so it fits 375 px.
 */
export default function Toolbar({ view, setView, mode, setMode, heatOnly, setHeatOnly, live, setLive, refresh, refreshing, updatedAt, nextRefreshAt, compact, views = VIEWS, leading = null, extra = null, spots = null }) {
  const now = useNow(1000);
  const [menu, setMenu] = useState(false);
  const wrap = useRef(null);

  // Close the menu on an outside tap or Escape (capture, so Escape doesn't also clear the map selection).
  useEffect(() => {
    if (!menu) return;
    const onDown = (e) => {
      if (!wrap.current?.contains(e.target)) setMenu(false);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenu(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  const status = refreshing
    ? 'Updating…'
    : live && nextRefreshAt
      ? `Next ${countdown(nextRefreshAt - now)}`
      : `Updated ${timeAgo(updatedAt, now)}`;

  const viewSwitch = !heatOnly && <Segmented id="view" options={views} value={view} onChange={setView} />;
  const modeSwitch = view === 'live' && <Segmented id="mode" options={MODES} value={mode} onChange={setMode} />;

  const liveDot = (
    <span className="relative grid h-[15px] w-[15px] shrink-0 place-items-center" style={{ color: live ? 'var(--accent)' : 'var(--text-3)' }}>
      <span className={`relative h-2 w-2 rounded-full bg-current ${live ? 'pulse-dot' : ''}`} />
    </span>
  );

  // Live status: the dot pulses while auto-refresh is on. Tapping it opens the menu, where the switch is.
  const liveStatus = !heatOnly && (
    <button
      type="button"
      onClick={() => setMenu(!menu)}
      aria-label={live ? `Live auto-refresh on, ${status}` : `Auto-refresh off, ${status}`}
      title="Live refresh"
      className={`flex items-center gap-2 rounded-full transition hover:bg-[var(--card-2)] active:scale-95 ${compact ? 'h-9 w-9 justify-center' : 'h-9 px-2.5'}`}
    >
      <span className="relative grid h-2 w-2 place-items-center" style={{ color: live ? 'var(--accent)' : 'var(--text-3)' }}>
        <span className={`relative h-2 w-2 rounded-full bg-current ${live ? 'pulse-dot' : ''}`} />
      </span>
      {!compact && (
        <span className="text-left leading-tight">
          <span className="block text-[12.5px] font-medium">{live ? 'Live' : 'Auto-refresh off'}</span>
          <span className="t3 mono block text-[10.5px]">{status}</span>
        </span>
      )}
    </button>
  );

  const exitHeat = heatOnly && (
    <button
      type="button"
      onClick={() => setHeatOnly(false)}
      className="flex h-9 items-center gap-1.5 rounded-full bg-[var(--text)] px-3 text-[12.5px] font-medium text-[var(--card)] transition active:scale-95"
    >
      <Icon name="close" size={15} stroke={2} />
      Exit heatmap
    </button>
  );

  const menuButton = !heatOnly && (
    <IconButton onClick={() => setMenu(!menu)} label="More options" active={menu}>
      <Icon name="more" size={16} stroke={3} />
    </IconButton>
  );

  const menuPanel = (
    <AnimatePresence>
      {menu && !heatOnly && (
        <motion.div
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.98 }}
          transition={{ duration: 0.16 }}
          role="menu"
          className={`card absolute top-[calc(100%+8px)] z-10 w-[250px] origin-top-right rounded-[20px] p-1.5 ${compact ? 'left-1/2' : 'right-0'}`}
          style={compact ? { marginLeft: -125 } : undefined}
        >
          <MenuRow
            icon={liveDot}
            label="Auto-refresh"
            hint={`every ${Math.round(LIVE_INTERVAL_MS / 60000)} min`}
            right={<Switch checked={live} onChange={setLive} label="Toggle live auto-refresh" />}
          />
          <MenuRow
            icon="refresh"
            label={refreshing ? 'Updating…' : 'Refresh now'}
            hint={`Updated ${timeAgo(updatedAt, now)}`}
            disabled={refreshing}
            onClick={() => {
              refresh();
              setMenu(false);
            }}
          />
          {view === 'live' && (
            <MenuRow
              icon="layers"
              label="Heatmap"
              hint="full-screen risk map"
              onClick={() => {
                setHeatOnly(true);
                setMenu(false);
              }}
            />
          )}
          {spots && (
            <MenuRow
              icon="warning"
              label="History: black spots 2021-23"
              hint="police list of deadly road stretches"
              right={<Switch checked={spots.on} onChange={spots.set} label="Show black spots" />}
            />
          )}
          {leading && (
            <>
              <div className="mx-2.5 my-1 h-px bg-[var(--line-2)]" />
              <div className="px-2.5 pt-1 pb-1.5">
                <div className="t3 mb-1.5 text-[10.5px] font-semibold tracking-[0.08em] uppercase">Region</div>
                {leading}
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (compact) {
    return (
      <div ref={wrap} data-toolbar className="card relative flex max-w-full flex-col items-center gap-1.5 rounded-[26px] p-1.5">
        {viewSwitch}
        <div className="flex items-center gap-1">
          {modeSwitch}
          {liveStatus}
          {!heatOnly && extra}
          {menuButton}
          {exitHeat}
        </div>
        {menuPanel}
      </div>
    );
  }

  return (
    <div ref={wrap} data-toolbar className="card relative flex items-center gap-1.5 rounded-full p-1.5 pl-2">
      {viewSwitch}
      {modeSwitch}
      {!heatOnly && <Divider className="mx-1" />}
      {liveStatus}
      {!heatOnly && extra}
      {menuButton}
      {exitHeat}
      {menuPanel}
    </div>
  );
}
