import { animate, motion, useDragControls, useMotionValue } from 'motion/react';
import { useEffect, useState } from 'react';

/** Mobile two-stop bottom sheet; drag from the handle so inner content still scrolls. */
export default function BottomSheet({ expanded, setExpanded, peek = 0.34, children }) {
  const controls = useDragControls();
  const [vh, setVh] = useState(window.innerHeight);
  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const height = Math.round(vh * 0.88);
  const collapsedY = height - Math.round(vh * peek);
  const y = useMotionValue(collapsedY);

  useEffect(() => {
    const a = animate(y, expanded ? 0 : collapsedY, { type: 'spring', stiffness: 400, damping: 42 });
    return () => a.stop();
  }, [expanded, collapsedY, y]);

  return (
    <motion.aside
      drag="y"
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: collapsedY }}
      dragElastic={0.06}
      onDragEnd={(_, info) => {
        const goUp = info.velocity.y < -300 || (info.velocity.y <= 300 && y.get() < collapsedY / 2);
        if (goUp === expanded) animate(y, expanded ? 0 : collapsedY, { type: 'spring', stiffness: 400, damping: 42 });
        setExpanded(goUp);
      }}
      style={{ y, height }}
      className="card absolute right-0 bottom-0 left-0 z-[500] flex flex-col overflow-hidden rounded-t-[24px]"
    >
      <div className="touch-none pt-2 pb-1" onPointerDown={(e) => controls.start(e)}>
        <button
          type="button"
          aria-label={expanded ? 'Collapse' : 'Expand'}
          onClick={() => setExpanded(!expanded)}
          className="mx-auto block h-[5px] w-10 rounded-full bg-[var(--line-2)]"
        />
      </div>
      <div className="no-scrollbar flex-1 overflow-y-auto px-2 pb-[max(16px,env(safe-area-inset-bottom))]">{children}</div>
    </motion.aside>
  );
}
