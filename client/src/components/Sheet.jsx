import { animate, motion, useDragControls, useMotionValue } from 'motion/react';
import { useEffect, useState } from 'react';

/**
 * Floating container: a left sidebar card on desktop, a draggable two-stop
 * bottom sheet on mobile (drag from the header only, so the content inside
 * still scrolls). `background` paints the whole sheet (the detail view's sky).
 */
export default function Sheet({ desktop, expanded, setExpanded, header, background, children }) {
  const skin = background ? { background } : undefined;
  const cls = background ? 'shadow-[var(--shadow)]' : 'glass';

  if (desktop) {
    return (
      <aside
        className={`${cls} absolute top-4 bottom-4 left-4 z-[500] flex w-[400px] flex-col overflow-hidden rounded-[32px] transition-[background] duration-500`}
        style={skin}
      >
        <div className="px-4 pt-4 pb-2">{header}</div>
        <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-4">{children}</div>
      </aside>
    );
  }
  return (
    <MobileSheet expanded={expanded} setExpanded={setExpanded} header={header} cls={cls} skin={skin}>
      {children}
    </MobileSheet>
  );
}

function MobileSheet({ expanded, setExpanded, header, cls, skin, children }) {
  const controls = useDragControls();
  const [vh, setVh] = useState(window.innerHeight);
  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const height = Math.round(vh * 0.9);
  const collapsedY = height - Math.round(vh * 0.44);
  const y = useMotionValue(collapsedY);

  useEffect(() => {
    const a = animate(y, expanded ? 0 : collapsedY, { type: 'spring', stiffness: 380, damping: 40 });
    return () => a.stop();
  }, [expanded, collapsedY, y]);

  return (
    <motion.aside
      drag="y"
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: collapsedY }}
      dragElastic={0.08}
      onDragEnd={(_, info) => {
        const goUp = info.velocity.y < -300 || (info.velocity.y <= 300 && y.get() < collapsedY / 2);
        if (goUp === expanded) animate(y, expanded ? 0 : collapsedY, { type: 'spring', stiffness: 380, damping: 40 });
        setExpanded(goUp);
      }}
      style={{ y, height, ...skin }}
      className={`${cls} absolute right-0 bottom-0 left-0 z-[500] flex flex-col overflow-hidden rounded-t-[30px]`}
    >
      <div className="touch-none px-4 pt-2 pb-2" onPointerDown={(e) => controls.start(e)}>
        <button
          type="button"
          aria-label={expanded ? 'Collapse panel' : 'Expand panel'}
          onClick={() => setExpanded(!expanded)}
          className="mx-auto mb-2 block h-[5px] w-10 rounded-full bg-[var(--label-3)]"
          style={skin ? { background: 'rgba(255,255,255,.45)' } : undefined}
        />
        {header}
      </div>
      <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-[max(16px,env(safe-area-inset-bottom))]">{children}</div>
    </motion.aside>
  );
}
