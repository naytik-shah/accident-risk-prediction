import { motion } from 'motion/react';

const spring = { type: 'spring', stiffness: 520, damping: 40 };

export function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200"
      style={{ background: checked ? 'var(--accent)' : 'var(--line-2)' }}
    >
      <motion.span
        layout
        transition={spring}
        className="absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.3)]"
        style={{ left: checked ? 18 : 2 }}
      />
    </button>
  );
}

export function Segmented({ options, value, onChange, id }) {
  return (
    <div className="chip relative flex rounded-full p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`relative rounded-full px-3.5 py-[5px] text-[12.5px] font-medium transition-colors ${value === o.value ? '' : 't2 hover:text-[var(--text)]'}`}
        >
          {value === o.value && (
            <motion.span layoutId={`seg-${id}`} transition={spring} className="absolute inset-0 rounded-full bg-[var(--card)] shadow-[0_1px_3px_rgba(0,0,0,0.18)]" />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function IconButton({ onClick, label, active, children, className = '', disabled }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className={`grid h-9 w-9 place-items-center rounded-full transition active:scale-90 disabled:opacity-50 ${
        active ? 'bg-[var(--text)] text-[var(--card)]' : 'hover:bg-[var(--card-2)]'
      } ${className}`}
    >
      {children}
    </button>
  );
}
