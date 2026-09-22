import L from '../lib/leaflet';
import 'leaflet.heat';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, ImageOverlay, MapContainer, Marker, Pane, Polygon, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { levelFor, rampRGB, scoreFor } from '../lib/risk';
import { renderSurface } from '../lib/surface';
import { useIsDark } from '../hooks/useMedia';

// leaflet.heat bug: a redraw queued via requestAnimationFrame can fire after the
// layer is removed (StrictMode remount, fast zooms) and crash on a null map.
const redraw = L.HeatLayer.prototype._redraw;
L.HeatLayer.prototype._redraw = function guardedRedraw() {
  if (!this._map) return;
  return redraw.call(this);
};

export const MAHARASHTRA_BOUNDS = [
  [15.6, 72.6],
  [22.1, 80.9],
];
const WORLD = [
  [-85, -180],
  [85, -180],
  [85, 180],
  [-85, 180],
];

// Stadia "Alidade Smooth" (OSM data): works on localhost without a key;
// a deployed site needs a free Stadia account.
const TILES = {
  light: 'https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png',
  dark: 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png',
};
const ATTRIBUTION =
  '&copy; <a href="https://stadiamaps.com/">Stadia</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> · border: geoBoundaries';

const GLYPH = {
  Curve: '<path d="M7 21c0-3.5 10-2.5 10-6s-10-2.5-10-6 5-3.5 5-6"/>',
  Intersection: '<path d="M12 3v18M3 12h18"/>',
  Bridge: '<path d="M2 10h20M4 10v9M20 10v9M4 10c3 5 13 5 16 0"/>',
  'Straight Road': '<path d="M9 3 5 21M15 3l4 18M12 6v2M12 11v2M12 16v2"/>',
  mountain: '<path d="M2 20 9 8l4 6 2.5-3.5L22 20z"/>',
  cluster: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="16" r="3"/>',
};
const svg = (g) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${g}</svg>`;

const iconCache = new Map();
function pinIcon({ glyph, score, color, label, selected, dim }) {
  const key = [glyph, score == null ? '' : Math.round(score), color, label, selected, dim].join('|');
  if (!iconCache.has(key)) {
    const text = label ?? (score == null ? '–' : Math.round(score));
    iconCache.set(
      key,
      L.divIcon({
        className: '',
        iconSize: [60, 62],
        iconAnchor: [30, 17],
        html: `<div class="pin${selected ? ' is-selected' : ''}${dim ? ' is-dim' : ''}" style="--ring:${dim ? 'var(--line-2)' : color}">
          <div class="pin-disc">${svg(GLYPH[glyph] ?? GLYPH['Straight Road'])}</div>
          <div class="pin-pill"><span class="pin-dot" style="background:${color}"></span>${text}</div>
        </div>`,
      }),
    );
  }
  return iconCache.get(key);
}

// Landslide mode: glow around the 6 ghat zones (Leaflet.heat).
function LandslideHeat({ points }) {
  const map = useMap();
  const layer = useRef(null);
  useEffect(() => {
    const gradient = {};
    [0.2, 0.4, 0.6, 0.8, 1].forEach((t) => (gradient[t] = `rgb(${rampRGB(t * 100).join(',')})`));
    layer.current = L.heatLayer([], { radius: 60, blur: 45, max: 1, minOpacity: 0.35, gradient });
    layer.current.addTo(map);
    return () => layer.current.remove();
  }, [map]);
  useEffect(() => {
    layer.current?.setLatLngs(points);
  }, [points]);
  return null;
}

function Camera({ selected, heatOnly, pad }) {
  const map = useMap();
  const first = useRef(true);
  useEffect(() => {
    const opts = { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom] };
    if (selected && !heatOnly) {
      const z = Math.max(map.getZoom(), 9);
      map.flyTo([selected.lat, selected.lng], z, { duration: 0.8, easeLinearity: 0.2 });
    } else if (first.current) {
      map.fitBounds(MAHARASHTRA_BOUNDS, opts);
    } else if (!selected) {
      map.flyToBounds(MAHARASHTRA_BOUNDS, { ...opts, duration: 0.8 });
    }
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selected, heatOnly, pad.left, pad.right, pad.bottom]);
  return null;
}

// Pins are ~56px wide and ~60px tall (disc + score pill).
const CLUSTER_X = 58;
const CLUSTER_Y = 64;

/** Pins with light clustering; memoised so pan/zoom never rebuilds the DOM. */
const Pins = memo(function Pins({ items, mode, selectedSlug, onSelect }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const groups = useMemo(() => {
    const visible = (it) => !(mode === 'landslide' && !it.location.isLandslideZone);
    const pts = items
      .map((item) => ({ item, score: visible(item) ? scoreFor(item, mode) : null, p: map.project([item.location.lat, item.location.lng], zoom) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const out = [];
    for (const pt of pts) {
      const isSel = pt.item.location.slug === selectedSlug;
      const g = !isSel && out.find((grp) => !grp.locked && Math.abs(grp.p.x - pt.p.x) < CLUSTER_X && Math.abs(grp.p.y - pt.p.y) < CLUSTER_Y);
      if (g) g.members.push(pt);
      else out.push({ p: pt.p, members: [pt], locked: isSel });
    }
    return out;
  }, [items, mode, zoom, map, selectedSlug]);

  return groups.map(({ members }) => {
    const lead = members[0];
    const loc = lead.item.location;
    if (members.length === 1) {
      const dim = mode === 'landslide' && !loc.isLandslideZone;
      const lvl = levelFor(lead.score, mode);
      return (
        <Marker
          key={loc.slug}
          position={[loc.lat, loc.lng]}
          icon={pinIcon({
            glyph: mode === 'landslide' && loc.isLandslideZone ? 'mountain' : loc.locationDetail,
            score: lead.score,
            color: dim ? '#71717a' : lvl.color,
            selected: loc.slug === selectedSlug,
            dim,
          })}
          zIndexOffset={loc.slug === selectedSlug ? 1000 : Math.round(lead.score ?? 0)}
          eventHandlers={{ click: () => onSelect(loc.slug) }}
        >
          {loc.slug !== selectedSlug && (
            <Tooltip direction="top" offset={[0, -20]} className="tip" opacity={1}>
              {loc.name}
            </Tooltip>
          )}
        </Marker>
      );
    }
    const lats = members.map((m) => m.item.location.lat);
    const lngs = members.map((m) => m.item.location.lng);
    const center = [lats.reduce((a, b) => a + b) / lats.length, lngs.reduce((a, b) => a + b) / lngs.length];
    const top = lead.score;
    return (
      <Marker
        key={`c-${members.map((m) => m.item.location.slug).join('|')}`}
        position={center}
        icon={pinIcon({ glyph: 'cluster', score: top, color: top == null ? '#71717a' : levelFor(top, mode).color, label: `${top == null ? '–' : Math.round(top)}<span style="opacity:.5">+${members.length - 1}</span>` })}
        zIndexOffset={Math.round(top ?? 0)}
        eventHandlers={{
          click: () =>
            map.flyToBounds(
              [
                [Math.min(...lats), Math.min(...lngs)],
                [Math.max(...lats), Math.max(...lngs)],
              ],
              { padding: [110, 110], maxZoom: 12, duration: 0.8 },
            ),
        }}
      >
        <Tooltip direction="top" offset={[0, -20]} className="tip" opacity={1}>
          {members.map((m) => m.item.location.name.split(' (')[0]).join(' · ')}
        </Tooltip>
      </Marker>
    );
  });
});

export default function RiskMap({ items, grid, boundary, mode, selectedSlug, onSelect, onPopupClose, popup, hidePopup, heatOnly, pad }) {
  const dark = useIsDark();
  const rings = useMemo(() => boundary?.geometry.coordinates.map((p) => p[0]) ?? null, [boundary]);

  // Statewide IDW surface: live grid cells + the 18 scored locations.
  const surface = useMemo(() => {
    if (!rings || mode !== 'accident') return null;
    const points = [
      ...grid.map((c) => ({ lat: c.lat, lng: c.lng, value: c.score })),
      ...items.filter((i) => i.snapshot?.riskScore != null).map((i) => ({ lat: i.location.lat, lng: i.location.lng, value: i.snapshot.riskScore })),
    ];
    if (points.length < 3) return null;
    // Map view: calm areas fade out so only hotspots tint the map.
    // Heatmap view: the full continuous surface.
    const alphaFor = heatOnly ? (v) => Math.min(1, 0.4 + (v / 70) * 0.6) : (v) => Math.min(1, Math.max(0.05, (v - 20) / 40));
    return renderSurface({ points, rings, alphaFor });
  }, [rings, grid, items, mode, heatOnly]);

  const landslidePoints = useMemo(
    () =>
      items
        .filter((i) => i.location.isLandslideZone && i.snapshot?.landslideScore != null)
        .map((i) => [i.location.lat, i.location.lng, Math.max(0.25, i.snapshot.landslideScore / 100)]),
    [items],
  );

  const holes = useMemo(() => (rings ? rings.map((r) => r.map(([x, y]) => [y, x])) : []), [rings]);
  const selected = items.find((i) => i.location.slug === selectedSlug) ?? null;

  return (
    <MapContainer
      bounds={MAHARASHTRA_BOUNDS}
      zoomControl={false}
      attributionControl
      className="absolute inset-0 z-0"
      minZoom={5.5}
      maxZoom={14}
      zoomSnap={0.25}
      zoomDelta={0.5}
      wheelPxPerZoomLevel={110}
      wheelDebounceTime={20}
      inertiaDeceleration={2400}
      maxBounds={[
        [10, 66],
        [28, 87],
      ]}
    >
      <TileLayer key={dark ? 'd' : 'l'} url={dark ? TILES.dark : TILES.light} attribution={ATTRIBUTION} maxZoom={20} detectRetina={false} />

      <Pane name="surface" style={{ zIndex: 350 }}>
        {surface && (
          <ImageOverlay
            key={surface.url.length + surface.url.slice(-24)}
            url={surface.url}
            bounds={surface.bounds}
            opacity={heatOnly ? (dark ? 0.82 : 0.75) : dark ? 0.7 : 0.6}
            className="risk-surface"
          />
        )}
      </Pane>

      {rings && (
        <Pane name="mask" style={{ zIndex: 380 }}>
          <Polygon
            positions={[WORLD, ...holes]}
            pathOptions={{ stroke: false, fillColor: dark ? '#141416' : '#f4f4f5', fillOpacity: dark ? 0.55 : 0.6 }}
            interactive={false}
          />
          <GeoJSON
            key={dark ? 'd' : 'l'}
            data={boundary}
            style={{ color: dark ? '#e4e4e7' : '#27272a', weight: 1.2, opacity: dark ? 0.35 : 0.3, fill: false }}
            interactive={false}
          />
        </Pane>
      )}

      {mode === 'landslide' && <LandslideHeat points={landslidePoints} />}
      <Camera selected={selected?.location ?? null} heatOnly={heatOnly} pad={pad} />

      {!heatOnly && <Pins items={items} mode={mode} selectedSlug={selectedSlug} onSelect={onSelect} />}

      {!heatOnly && selected && !hidePopup && (
        <Popup
          key={selected.location.slug}
          position={[selected.location.lat, selected.location.lng]}
          className="risk-popup"
          closeButton={false}
          offset={[0, -26]}
          autoPanPaddingTopLeft={[pad.left + 16, 90]}
          autoPanPaddingBottomRight={[pad.right + 16, pad.bottom + 16]}
          maxWidth={320}
          minWidth={300}
          eventHandlers={{ remove: () => onPopupClose(selected.location.slug) }}
        >
          {popup}
        </Popup>
      )}
    </MapContainer>
  );
}
