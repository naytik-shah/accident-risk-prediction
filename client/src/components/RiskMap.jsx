import L from '../lib/leaflet';
import 'leaflet.heat';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, ImageOverlay, MapContainer, Marker, Pane, Polygon, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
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

const MAHARASHTRA_BOUNDS = [
  [15.6, 72.6],
  [22.1, 80.9],
];
const WORLD = [
  [-85, -180],
  [85, -180],
  [85, 180],
  [-85, 180],
];

// Standard OpenStreetMap tiles (no key). Styling is a CSS filter on the tile pane (index.css).
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · border: geoBoundaries (CC BY)';

// Landslide mode: glow around the 6 ghat zones (Leaflet.heat).
function LandslideHeat({ points }) {
  const map = useMap();
  const layer = useRef(null);
  useEffect(() => {
    const gradient = {};
    [0.2, 0.4, 0.6, 0.8, 1].forEach((t) => (gradient[t] = `rgb(${rampRGB(t * 100).join(',')})`));
    layer.current = L.heatLayer([], { radius: 55, blur: 40, max: 1, minOpacity: 0.35, gradient });
    layer.current.addTo(map);
    return () => layer.current.remove();
  }, [map]);
  useEffect(() => {
    layer.current?.setLatLngs(points);
  }, [points]);
  return null;
}

// Pans so the selected point isn't hidden behind the floating panel.
function Camera({ selected, padLeft, padBottom }) {
  const map = useMap();
  const first = useRef(true);
  useEffect(() => {
    const opts = { paddingTopLeft: [padLeft, 24], paddingBottomRight: [24, padBottom] };
    if (selected) {
      map.flyToBounds(L.latLng(selected.lat, selected.lng).toBounds(30000), { ...opts, duration: 0.9, maxZoom: 10 });
    } else if (first.current) {
      map.fitBounds(MAHARASHTRA_BOUNDS, opts);
    } else {
      map.flyToBounds(MAHARASHTRA_BOUNDS, { ...opts, duration: 0.9 });
    }
    first.current = false;
  }, [map, selected, padLeft, padBottom]);
  return null;
}

function pinIcon(score, level, { selected, dim, count = 1 }) {
  const dark = level.key === 'low' || level.key === 'moderate';
  const size = count > 1 ? 34 : 30;
  const badge = count > 1 ? `<span class="count">${count}</span>` : '';
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div class="pin${selected ? ' is-selected' : ''}${dim ? ' is-dim' : ''}" style="width:${size}px;height:${size}px;background:${level.color};color:${dark ? '#12141a' : '#fff'}">${score == null ? '–' : Math.round(score)}${badge}</div>`,
  });
}

const CLUSTER_PX = 30;

// Score pins with light clustering: pins closer than CLUSTER_PX at the current
// zoom merge into one pin showing the worst score and a count; tapping it zooms in.
function Pins({ items, mode, selectedSlug, onSelect }) {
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
      const g = !isSel && out.find((grp) => !grp.locked && grp.p.distanceTo(pt.p) < CLUSTER_PX);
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
      const isSel = loc.slug === selectedSlug;
      return (
        <Marker
          key={`${loc.slug}-${mode}`}
          position={[loc.lat, loc.lng]}
          icon={pinIcon(lead.score, dim ? { key: 'none', color: '#8e8e93' } : levelFor(lead.score, mode), { selected: isSel, dim })}
          zIndexOffset={isSel ? 1000 : Math.round(lead.score ?? 0)}
          eventHandlers={{ click: () => onSelect(loc.slug) }}
        >
          <Tooltip direction="top" offset={[0, -18]} className="ios-tip" opacity={1}>
            {loc.name}
          </Tooltip>
        </Marker>
      );
    }
    const lats = members.map((m) => m.item.location.lat);
    const lngs = members.map((m) => m.item.location.lng);
    const center = [lats.reduce((a, b) => a + b) / lats.length, lngs.reduce((a, b) => a + b) / lngs.length];
    const top = lead.score;
    return (
      <Marker
        key={`c-${members.map((m) => m.item.location.slug).join('|')}-${mode}`}
        position={center}
        icon={pinIcon(top, top == null ? { key: 'none', color: '#8e8e93' } : levelFor(top, mode), { count: members.length, dim: top == null })}
        zIndexOffset={Math.round(top ?? 0)}
        eventHandlers={{
          click: () =>
            map.flyToBounds(
              [
                [Math.min(...lats), Math.min(...lngs)],
                [Math.max(...lats), Math.max(...lngs)],
              ],
              { padding: [90, 90], maxZoom: 12, duration: 0.8 },
            ),
        }}
      >
        <Tooltip direction="top" offset={[0, -20]} className="ios-tip" opacity={1}>
          {members.map((m) => m.item.location.name.split(' (')[0]).join(' · ')}
        </Tooltip>
      </Marker>
    );
  });
}

export default function RiskMap({ items, grid, boundary, mode, selectedSlug, onSelect, padLeft = 24, padBottom = 24 }) {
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
    return renderSurface({ points, rings });
  }, [rings, grid, items, mode]);

  const landslidePoints = useMemo(
    () =>
      items
        .filter((i) => i.location.isLandslideZone && i.snapshot?.landslideScore != null)
        .map((i) => [i.location.lat, i.location.lng, Math.max(0.25, i.snapshot.landslideScore / 100)]),
    [items],
  );

  const holes = useMemo(() => (rings ? rings.map((r) => r.map(([x, y]) => [y, x])) : []), [rings]);
  const selected = items.find((i) => i.location.slug === selectedSlug)?.location ?? null;

  return (
    <MapContainer
      bounds={MAHARASHTRA_BOUNDS}
      zoomControl={false}
      attributionControl
      className="absolute inset-0 z-0"
      minZoom={6}
      maxZoom={13}
      zoomSnap={0.25}
      maxBounds={[
        [11, 67],
        [27, 86],
      ]}
    >
      <TileLayer url={TILE_URL} attribution={ATTRIBUTION} maxZoom={18} />

      <Pane name="surface" style={{ zIndex: 350 }}>
        {surface && (
          <ImageOverlay
            key={surface.url.length + surface.url.slice(-24)}
            url={surface.url}
            bounds={surface.bounds}
            opacity={dark ? 0.42 : 0.62}
            className="risk-surface"
          />
        )}
      </Pane>

      {rings && (
        <Pane name="mask" style={{ zIndex: 380 }}>
          <Polygon
            positions={[WORLD, ...holes]}
            pathOptions={{ stroke: false, fillColor: dark ? '#04060a' : '#eef1f6', fillOpacity: dark ? 0.62 : 0.7 }}
            interactive={false}
          />
          <GeoJSON
            key={dark ? 'd' : 'l'}
            data={boundary}
            style={{ color: dark ? '#ffffff' : '#0b1428', weight: 1.4, opacity: dark ? 0.55 : 0.45, fill: false }}
            interactive={false}
          />
        </Pane>
      )}

      {mode === 'landslide' && <LandslideHeat points={landslidePoints} />}
      <Camera selected={selected} padLeft={padLeft} padBottom={padBottom} />

      <Pins items={items} mode={mode} selectedSlug={selectedSlug} onSelect={onSelect} />
    </MapContainer>
  );
}
