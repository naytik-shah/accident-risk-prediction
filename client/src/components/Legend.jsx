import { rampCss } from '../lib/risk';

const TICKS = {
  accident: ['0', '30', '50', '70', '100'],
  landslide: ['0', '25', '50', '75', '100'],
};

export default function Legend({ mode, large, className = '' }) {
  return (
    <div className={`card pointer-events-none z-[500] rounded-2xl px-3.5 py-2.5 ${large ? 'w-[340px]' : 'w-[230px]'} ${className}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-medium">{mode === 'landslide' ? 'Landslide risk' : 'Accident risk'}</span>
        <span className="t3 text-[10.5px]">{mode === 'landslide' ? '6 ghat zones' : 'live · statewide'}</span>
      </div>
      <div className="mt-2 h-[5px] rounded-full" style={{ background: rampCss() }} />
      <div className="t3 mono mt-1 flex justify-between text-[10px]">
        {TICKS[mode].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </div>
  );
}
