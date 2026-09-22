import { motion } from 'motion/react';

const spring = { type: 'spring', stiffness: 500, damping: 38 };

/** iOS UISwitch */
export function IOSSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200"
      style={{ background: checked ? 'var(--color-ios-green)' : 'var(--fill)' }}
    >
      <motion.span
        layout
        transition={spring}
        className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)]"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );
}

/** iOS UISegmentedControl */
export function SegmentedControl({ options, value, onChange, id }) {
  return (
    <div className="bg-fill relative flex rounded-[9px] p-[2px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className="relative flex-1 px-3 py-[6px] text-[13px] font-semibold"
        >
          {value === o.value && (
            <motion.span
              layoutId={`seg-${id}`}
              transition={spring}
              className="absolute inset-0 rounded-[7px] bg-white shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]"
            />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function RefreshButton({ onClick, spinning }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={spinning}
      aria-label="Refresh now"
      className="bg-fill grid h-8 w-8 place-items-center rounded-full text-[var(--color-ios-blue)] transition active:scale-90 disabled:opacity-60"
    >
      <motion.svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        animate={spinning ? { rotate: 360 } : { rotate: 0 }}
        transition={spinning ? { repeat: Infinity, duration: 0.9, ease: 'linear' } : { duration: 0 }}
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </motion.svg>
    </button>
  );
}

export function Chevron({ dir = 'right', className = '' }) {
  return (
    <svg width="8" height="13" viewBox="0 0 8 13" className={className} style={{ transform: dir === 'left' ? 'scaleX(-1)' : undefined }}>
      <path d="M1.5 1.5 6.5 6.5 1.5 11.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
