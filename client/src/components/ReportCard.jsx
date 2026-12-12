import { useState } from 'react';
import Icon from './Icon';
import { ChipButton } from './Modal';
import { REPORT_COLOR } from './LiveLayers';
import { useNow } from '../hooks/useMedia';

const mins = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

function Chip({ icon, children }) {
  return (
    <span className="chip flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium">
      <Icon name={icon} size={13} stroke={2} className="t2 shrink-0" />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** v3 card for a live user report (same layout as the road card): age, trust, votes, actions. */
export default function ReportCard({ report: r, user, onVote, onRemove, onClose, onNeedLogin }) {
  const now = useNow(30000);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const color = REPORT_COLOR[r.type] ?? '#8c8c95';

  const act = async (what, fn) => {
    if (!user) return onNeedLogin();
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <span className="chip grid h-10 w-10 shrink-0 place-items-center rounded-full" style={{ borderColor: color }}>
          <Icon name={r.icon} size={18} stroke={2} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] leading-tight font-semibold">{r.label}</div>
          <div className="t2 mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]">
            <span className="truncate">{r.area ?? 'Mumbai Metropolitan Region'}</span>
            <span className="t3">•</span>
            <span className="shrink-0 font-medium whitespace-nowrap" style={{ color }}>
              Not checked
            </span>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mt-1 -mr-1 grid h-7 w-7 place-items-center rounded-full">
          <Icon name="close" size={14} stroke={2.2} />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Chip icon="refresh">{now - r.createdAt < 60000 ? 'Just now' : `${mins(now - r.createdAt)} ago`}</Chip>
        <Chip icon={r.gpsVerified ? 'nav' : 'tap'}>{r.gpsVerified ? 'Sent from the spot' : 'Placed on the map'}</Chip>
        <Chip icon="check">
          <span className="mono">{r.still}</span> say it is still there
        </Chip>
        {r.reporters > 1 && <Chip icon="user">Reported by {r.reporters} people</Chip>}
      </div>

      {r.note && <p className="mt-3 text-[13px] leading-snug">“{r.note}”</p>}
      <p className="t2 mt-2 text-[12px] leading-snug">
        An app user sent this{r.gpsVerified ? ' from the spot' : ''}. Nobody has checked it. {r.gone ? `${r.gone} said it's gone. ` : ''} How far we trust it: <span className="mono text-[var(--text)]">{Math.round(r.trust * 100)}%</span>. It disappears in{' '}
        {mins(r.expiresAt - now)}.{r.mine ? ' This is your report.' : ''}
      </p>

      {!r.mine && (
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <ChipButton onClick={() => act('still', () => onVote('still'))} disabled={busy != null} className={r.myVote === 'still' ? 'border-[var(--accent)]' : ''}>
            {busy === 'still' ? <span className="probe-spin" /> : <Icon name="check" size={14} stroke={2.2} />} Still there
          </ChipButton>
          <ChipButton onClick={() => act('gone', () => onVote('gone'))} disabled={busy != null} className={r.myVote === 'gone' ? 'border-[var(--accent)]' : ''}>
            {busy === 'gone' ? <span className="probe-spin" /> : <Icon name="close" size={14} stroke={2.2} />} Gone
          </ChipButton>
        </div>
      )}
      {!r.mine && (
        <p className="t3 mt-1.5 text-[11px] leading-snug">
          {user?.isAdmin ? '"Gone" removes it for everyone (admin).' : '"Gone" hides it on your map. If 3 people say "Gone", it leaves everyone\'s map.'}
        </p>
      )}
      {r.canRemove && (
        <ChipButton onClick={() => act('remove', onRemove)} disabled={busy != null} className="mt-1.5 w-full text-[#ff453a]">
          {busy === 'remove' ? <span className="probe-spin" /> : <Icon name="close" size={14} stroke={2.2} />} {r.mine ? 'Remove my report' : 'Remove (admin)'}
        </ChipButton>
      )}
      {error && <p className="mt-2 text-[12px] text-[#ff453a]">{error}</p>}
    </div>
  );
}
