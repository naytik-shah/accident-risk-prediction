import { useEffect, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';
import L from '../lib/leaflet';

/**
 * Zoom in / out buttons at the bottom-right of a map. The + and - keys do the same (when you are
 * not typing in a box). `pad` is the map's usual padding, so the buttons stay clear of the side
 * panel, the open card and, on a phone, the sheet at the bottom.
 */
export default function ZoomButtons({ pad }) {
  const map = useMap();
  const box = useRef(null);
  const [limit, setLimit] = useState({ min: false, max: false });

  useEffect(() => {
    if (box.current) {
      L.DomEvent.disableClickPropagation(box.current);
      L.DomEvent.disableScrollPropagation(box.current);
    }
    const update = () => setLimit({ min: map.getZoom() <= map.getMinZoom(), max: map.getZoom() >= map.getMaxZoom() });
    update();
    map.on('zoomend', update);
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (map.getContainer().contains(t)) return; // Leaflet's own keyboard zoom already handles a focused map
      if (e.key === '+' || e.key === '=') map.zoomIn();
      else if (e.key === '-' || e.key === '_') map.zoomOut();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      map.off('zoomend', update);
      document.removeEventListener('keydown', onKey);
    };
  }, [map]);

  const bottom = pad.bottom > 24 ? pad.bottom + 8 : 24;
  const right = Math.max(12, pad.right - 8);
  const btn = 'grid h-10 w-10 place-items-center text-[20px] leading-none font-medium transition hover:bg-[var(--card-2)] active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent';
  return (
    <div ref={box} className="card absolute z-[1000] flex flex-col overflow-hidden rounded-2xl transition-[right,bottom] duration-300" style={{ right, bottom }}>
      <button type="button" className={btn} onClick={() => map.zoomIn()} disabled={limit.max} aria-label="Zoom in" title="Zoom in (+)">
        +
      </button>
      <div className="h-px bg-[var(--line-2)]" />
      <button type="button" className={btn} onClick={() => map.zoomOut()} disabled={limit.min} aria-label="Zoom out" title="Zoom out (-)">
        −
      </button>
    </div>
  );
}
