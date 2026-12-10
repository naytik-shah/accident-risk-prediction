import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import Icon from './Icon';

const ease = { type: 'spring', stiffness: 380, damping: 38 };

/**
 * v3 dialog shell (login, report form, trip notice). Same card, radius, shadow and spring as the
 * existing drawer: a bottom sheet on a phone, a centred card on desktop. Escape or a tap outside closes.
 */
export default function Modal({ open, onClose, desktop, title, caption, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal"
          className={`absolute inset-0 z-[700] flex ${desktop ? 'items-center justify-center' : 'items-end'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/25" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={desktop ? { opacity: 0, y: 12, scale: 0.98 } : { y: '100%' }}
            animate={desktop ? { opacity: 1, y: 0, scale: 1 } : { y: 0 }}
            exit={desktop ? { opacity: 0, y: 12, scale: 0.98 } : { y: '100%' }}
            transition={ease}
            className={`card no-scrollbar relative overflow-y-auto ${
              desktop ? 'max-h-[86vh] w-[384px] rounded-[22px]' : 'max-h-[88vh] w-full rounded-t-[24px] pb-[max(12px,env(safe-area-inset-bottom))]'
            }`}
          >
            {!desktop && <div className="mx-auto mt-2 h-[5px] w-10 rounded-full bg-[var(--line-2)]" />}
            <div className="flex items-start gap-3 px-5 pt-4">
              <div className="min-w-0 flex-1">
                {caption && <div className="t3 text-[10.5px] font-medium tracking-[0.12em] uppercase">{caption}</div>}
                <div className="text-[17px] leading-tight font-semibold">{title}</div>
              </div>
              <button type="button" onClick={onClose} aria-label="Close" className="hover-row t3 -mr-1 grid h-7 w-7 place-items-center rounded-full">
                <Icon name="close" size={14} stroke={2.2} />
              </button>
            </div>
            <div className="px-5 pt-3 pb-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Text field in the app's chip style. */
export function Field({ label, ...props }) {
  return (
    <label className="block">
      <span className="t2 mb-1 block text-[12px] font-medium">{label}</span>
      <input
        {...props}
        className="chip w-full rounded-xl px-3 py-2.5 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)] focus:border-[var(--accent)]"
      />
    </label>
  );
}

/** Primary action: same dark pill as the active "Exit heatmap" button. */
export function PrimaryButton({ children, className = '', ...props }) {
  return (
    <button
      type="submit"
      {...props}
      className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--text)] text-[13px] font-medium text-[var(--card)] transition active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

/** Secondary action: same chip button as "More details". */
export function ChipButton({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      {...props}
      className={`chip flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-medium transition hover:border-[var(--line-2)] active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function FormError({ children }) {
  if (!children) return null;
  return (
    <p className="flex items-start gap-1.5 text-[12.5px] text-[#ff453a]">
      <Icon name="info" size={14} stroke={2.2} className="mt-[1px] shrink-0" /> {children}
    </p>
  );
}
