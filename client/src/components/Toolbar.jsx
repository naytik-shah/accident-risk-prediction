import { IconButton, Segmented, Switch } from './Controls';
import Icon from './Icon';
import { timeAgo } from '../lib/risk';
import { useNow } from '../hooks/useMedia';

const VIEWS = [
  { value: 'live', label: 'Live' },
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

/**
 * Floating control strip: region, view, mode, live refresh (TRD §8), refresh, heatmap view.
 * On desktop it is one pill; on a phone (`compact`) it stacks into two rows so it fits 375 px.
 */
export default function Toolbar({ view, setView, mode, setMode, heatOnly, setHeatOnly, live, setLive, refresh, refreshing, updatedAt, nextRefreshAt, compact, views = VIEWS, leading = null, extra = null }) {
  const now = useNow(1000);
  const status = refreshing
    ? 'Updating…'
    : live && nextRefreshAt
      ? `Next ${countdown(nextRefreshAt - now)}`
      : `Updated ${timeAgo(updatedAt, now)}`;

  const viewSwitch = !heatOnly && <Segmented id="view" options={views} value={view} onChange={setView} />;
  const modeSwitch = view === 'live' && <Segmented id="mode" options={MODES} value={mode} onChange={setMode} />;
  const liveControls = !heatOnly && (
    <>
      <div className="flex items-center gap-2 pl-1">
        <span className="relative grid h-2 w-2 place-items-center" style={{ color: live ? 'var(--accent)' : 'var(--text-3)' }}>
          <span className={`relative h-2 w-2 rounded-full bg-current ${live ? 'pulse-dot' : ''}`} />
        </span>
        {!compact && (
          <div className="leading-tight">
            <div className="text-[12.5px] font-medium">Live</div>
            <div className="t3 mono text-[10.5px]">{status}</div>
          </div>
        )}
        <Switch checked={live} onChange={setLive} label="Toggle live auto-refresh" />
      </div>
      <IconButton onClick={refresh} label="Refresh now" disabled={refreshing}>
        <Icon name="refresh" size={16} stroke={2} className={refreshing ? 'animate-spin' : ''} />
      </IconButton>
    </>
  );
  const heat = view === 'live' && (
    <button
      type="button"
      onClick={() => setHeatOnly(!heatOnly)}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition active:scale-95 ${
        heatOnly ? 'bg-[var(--text)] text-[var(--card)]' : 'hover:bg-[var(--card-2)]'
      }`}
    >
      <Icon name={heatOnly ? 'close' : 'layers'} size={15} stroke={2} />
      {heatOnly ? 'Exit heatmap' : compact ? '' : 'Heatmap'}
    </button>
  );

  if (compact) {
    return (
      <div className="card flex max-w-full flex-col items-center gap-1.5 rounded-[26px] p-1.5">
        {!heatOnly && (
          <div className="flex items-center gap-1.5">
            {leading}
            {viewSwitch}
          </div>
        )}
        <div className="flex items-center gap-1">
          {modeSwitch}
          {liveControls}
          {!heatOnly && extra}
          {heat}
        </div>
      </div>
    );
  }

  return (
    <div className="card flex items-center gap-1.5 rounded-full p-1.5 pl-2">
      {!heatOnly && leading}
      {!heatOnly && leading && <Divider />}
      {viewSwitch}
      {modeSwitch}
      {!heatOnly && <Divider className="mx-1" />}
      {liveControls}
      {!heatOnly && extra}
      {view === 'live' && <Divider />}
      {heat}
    </div>
  );
}
