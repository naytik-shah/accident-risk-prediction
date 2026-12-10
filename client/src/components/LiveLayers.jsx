import { memo } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import L from '../lib/leaflet';
import { svg } from './RiskMap';

// v3 map layers (TRD §22, §24): live user reports as pins (same pin look as black spots) and
// shared trips as anonymous moving dots.

export const REPORT_COLOR = {
  accident: '#ff453a',
  landslide: '#a2845e',
  waterlogging: '#2a78d6',
  traffic: '#eda100',
  roadwork: '#eb6834',
  pothole: '#8c8c95',
};

const GLYPH = {
  warning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17.4v.1"/>',
  mountain: '<path d="M2 20 9 8l4 6 2.5-3.5L22 20z"/>',
  drop: '<path d="M12 3.5s-6 6.6-6 10.5a6 6 0 0 0 12 0c0-3.9-6-10.5-6-10.5z"/>',
  car: '<path d="M5 16V11.5L7 6.5h10l2 5V16"/><path d="M3.5 16h17v2.5h-17zM6.5 18.5V20M17.5 18.5V20"/>',
  cone: '<path d="M10 4h4l4 15H6zM4 19h16M8.5 10.5h7M7.5 14.5h9"/>',
  road: '<path d="M9 3 5 21M15 3l4 18M12 5v2.5M12 11v2.5M12 17v2.5"/>',
};

export const ago = (ms) => {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
};

const iconCache = new Map();
function reportIcon(r, selected, now) {
  const age = ago(now - r.createdAt);
  const key = [r.type, age, selected, r.still].join('|');
  if (!iconCache.has(key)) {
    const color = REPORT_COLOR[r.type] ?? '#8c8c95';
    iconCache.set(
      key,
      L.divIcon({
        className: '',
        iconSize: [60, 62],
        iconAnchor: [30, 17],
        html: `<div class="pin report-pin${selected ? ' is-selected' : ''}" style="--ring:${color}">
          <div class="pin-disc">${svg(GLYPH[r.icon] ?? GLYPH.warning)}</div>
          <div class="pin-pill"><span class="pin-dot" style="background:${color}"></span>${age}${r.still ? `<span style="opacity:.5">✓${r.still}</span>` : ''}</div>
        </div>`,
      }),
    );
  }
  return iconCache.get(key);
}

export const ReportPins = memo(function ReportPins({ reports, selectedId, onSelect, now }) {
  return reports.map((r) => (
    <Marker
      key={r.id}
      position={[r.lat, r.lng]}
      icon={reportIcon(r, r.id === selectedId, now)}
      zIndexOffset={r.id === selectedId ? 1500 : 1200}
      eventHandlers={{ click: () => onSelect(r.id) }}
    >
      {r.id !== selectedId && (
        <Tooltip direction="top" offset={[0, -20]} className="tip" opacity={1}>
          {r.label} · reported by a user{r.still ? ` · ${r.still} confirmed` : ''}
        </Tooltip>
      )}
    </Marker>
  ));
});

const dotCache = new Map();
function tripIcon(d) {
  const text = `${d.simulated ? 'Simulated · ' : d.mine ? 'You · ' : ''}${d.speedKmh == null ? '…' : `${d.speedKmh} km/h`}`;
  const key = [text, d.simulated, d.mine].join('|');
  if (!dotCache.has(key)) {
    dotCache.set(
      key,
      L.divIcon({
        className: '',
        iconSize: [120, 44],
        iconAnchor: [60, 9],
        html: `<div class="trip-dot${d.simulated ? ' is-sim' : ''}${d.mine ? ' is-mine' : ''}"><span class="trip-dot-core"></span><div class="pin-pill">${text}</div></div>`,
      }),
    );
  }
  return dotCache.get(key);
}

export function TripDots({ dots }) {
  return dots.map((d) => (
    <Marker key={d.id} position={[d.lat, d.lng]} icon={tripIcon(d)} zIndexOffset={1800} interactive={false} />
  ));
}
