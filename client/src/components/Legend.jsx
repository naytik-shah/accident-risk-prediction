import { rampCss } from '../lib/risk';

const TICKS = {
  accident: [
    [0, 'Low'],
    [30, 'Mod'],
    [50, 'High'],
    [70, 'Severe'],
  ],
  landslide: [
    [0, 'Low'],
    [25, 'Mod'],
    [50, 'High'],
    [75, 'Severe'],
  ],
};

export default function Legend({ mode, className = '' }) {
  return (
    <div className={`glass pointer-events-none z-[500] w-56 rounded-2xl px-3.5 pt-2.5 pb-2 ${className}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[12.5px] font-semibold">{mode === 'landslide' ? 'Landslide risk' : 'Accident risk'}</span>
        <span className="text-label-2 text-[10.5px] font-medium">{mode === 'landslide' ? '6 ghat zones' : 'live · statewide'}</span>
      </div>
      <div className="mt-2 h-[6px] rounded-full" style={{ background: rampCss() }} />
      <div className="text-label-2 relative mt-1 h-3 text-[10px] font-medium tnum">
        {TICKS[mode].map(([v, label]) => (
          <span key={v} className="absolute -translate-x-0" style={{ left: `${v}%` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
