import { fmtX, measured } from '../lib/risk';
import Icon from './Icon';

// "Road colour + live arrow" (TRD §14). `live` is the snapshot's `live` object from the server.

const x1 = (n) => `×${n.toFixed(1)}`;

/** "↑ ×1.4 now: night + rain", "↓ ×0.8 now: a quiet hour" or "normal right now". */
export function arrowText(live) {
  if (live.arrow === 'flat') return 'normal right now';
  const why = live.why.map((w) => w.label).join(' + ');
  return `${live.arrow === 'up' ? '↑' : '↓'} ${x1(live.factor)} now${why ? `: ${why}` : ''}`;
}

const dot = (color) => <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;

/** The three plain lines on a card: the road, what is different right now, and the two together. */
export function LiveLines({ live }) {
  const color = live.arrow === 'up' ? '#ff9f0a' : live.arrow === 'down' ? '#30d158' : undefined;
  return (
    <div className="space-y-1.5 text-[13px] leading-snug">
      <div className="flex items-center gap-2">
        {dot(live.band.color)}
        <span>
          Road risk: <span className="mono font-semibold">{fmtX(live.road)}</span> an average road
          <span className="t3"> · {live.band.label.toLowerCase()}</span>
        </span>
      </div>
      <div className="t2 flex items-center gap-2 pl-4" style={color ? { color } : undefined}>
        {arrowText(live)}
      </div>
      <div className="flex items-center gap-2">
        {dot(live.liveBand.color)}
        <span>
          Live risk now: <span className="mono font-semibold">{fmtX(live.live)}</span> an average road
        </span>
      </div>
    </div>
  );
}

const ROWS = [
  ['time', 'Time of day and month', 'clock', 'a normal time'],
  ['weather', 'Weather', 'cloud', 'dry, clear, good visibility'],
  ['traffic', 'Traffic', 'car', 'flowing freely'],
  ['reports', 'Reports from app users', 'warning', 'no accident reported close by'],
];

/** How the live risk adds up: the road, four "times" numbers, and the result. */
export function LiveBreakdown({ live, snap }) {
  return (
    <div className="space-y-2.5 text-[13px]">
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-2">
          <Icon name="road" size={14} stroke={2} className="t2" /> The road itself
        </span>
        <span className="mono t2 text-right text-[12px]">
          <span className="text-[var(--text)]">{fmtX(live.road)}</span> an average road
        </span>
      </div>
      {ROWS.map(([key, label, icon, zero]) => {
        const p = live.parts[key];
        const unknown = p.known === false;
        const seen = measured(key, snap); // the reading behind the number
        return (
          <div key={key} className={unknown ? 'opacity-70' : ''}>
            <div className="flex items-start justify-between gap-3">
              <span className="flex items-center gap-2">
                <Icon name={icon === 'clock' ? 'moon' : icon} size={14} stroke={2} className="t2" /> {label}
              </span>
              <span className="mono t2 text-right text-[12px]">
                {unknown ? (
                  <span className="t3">not checked (counts as ×1.0)</span>
                ) : p.x === 1 ? (
                  <>×1.0 · {seen ?? zero}</>
                ) : (
                  <>
                    <span className="text-[var(--text)]">{x1(p.x)}</span>
                    {seen ? ` · ${seen}` : p.label ? ` · ${p.label}` : ''}
                  </>
                )}
              </span>
            </div>
          </div>
        );
      })}
      <div className="line flex items-start justify-between gap-3 border-t pt-2.5 font-medium">
        <span>Live risk now</span>
        <span className="mono text-right text-[12.5px]">
          {fmtX(live.road)} × {live.factor.toFixed(2)} = {fmtX(live.live)}
        </span>
      </div>
      <p className="t3 text-[11px] leading-snug">
        Multipliers are research estimates, mostly from outside India.
      </p>
    </div>
  );
}
