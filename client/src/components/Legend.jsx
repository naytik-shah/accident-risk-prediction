import { rampCss } from '../lib/risk';

const TICKS = {
  districts: ['0', '5', '10', '15', '20+'],
  accident: ['0', '30', '50', '70', '100'],
  landslide: ['0', '25', '50', '75', '100'],
  areas: ['0', '25', '50', '75', '100'],
};

export default function Legend({ mode, large, className = '', scope }) {
  return (
    <div className={`card pointer-events-none z-[500] rounded-2xl px-3.5 py-2.5 ${large ? 'w-[340px]' : 'w-[230px]'} ${className}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[12px] font-medium">
          {mode === 'districts' ? 'Road deaths per lakh' : mode === 'areas' ? 'Road-layout risk (model)' : mode === 'landslide' ? 'Landslide risk' : 'Accident risk'}
        </span>
        <span className="t3 text-[10.5px]">
          {scope ?? (mode === 'districts' ? 'official' : mode === 'landslide' ? 'ghat zones + tapped hills' : 'live · statewide')}
        </span>
      </div>
      {/* District colours use deaths-per-lakh × 4, so 0–20/lakh spans ramp 0–80. */}
      <div className="mt-2 h-[5px] rounded-full" style={{ background: rampCss(mode === 'districts' ? 80 : 100) }} />
      <div className="t3 mono mt-1 flex justify-between text-[10px]">
        {TICKS[mode].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </div>
  );
}
