import L from '../lib/leaflet';
import 'leaflet.heat';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, ImageOverlay, MapContainer, Marker, Pane, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { districtValue, levelFor, rampRGB, scoreFor } from '../lib/risk';
import { renderSurface } from '../lib/surface';
import { useIsDark } from '../hooks/useMedia';
import ZoomButtons from './ZoomButtons';
import { BlackSpotLayer } from './BlackSpotLayer';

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
export const WORLD = [
  [-85, -180],
  [85, -180],
  [85, 180],
  [-85, 180],
];

// Stadia "Alidade Smooth" (OSM data) works without a key only on localhost or
// a registered domain. Anywhere else (e.g. a Cloudflare quick tunnel) fall back
// to standard OpenStreetMap tiles, muted by a CSS filter (.osm-fallback).
export const STADIA_OK = ['localhost', '127.0.0.1'].includes(window.location.hostname) || Boolean(import.meta.env.VITE_STADIA_API_KEY);
const stadiaKey = import.meta.env.VITE_STADIA_API_KEY ? `?api_key=${import.meta.env.VITE_STADIA_API_KEY}` : '';
export const TILES = STADIA_OK
  ? {
      light: `https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png${stadiaKey}`,
      dark: `https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png${stadiaKey}`,
    }
  : { light: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', dark: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' };
export const ATTRIBUTION = STADIA_OK
  ? '&copy; <a href="https://stadiamaps.com/">Stadia</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> · border: geoBoundaries'
  : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · border: geoBoundaries';

const GLYPH = {
  Curve: '<path d="M7 21c0-3.5 10-2.5 10-6s-10-2.5-10-6 5-3.5 5-6"/>',
  Intersection: '<path d="M12 3v18M3 12h18"/>',
  Bridge: '<path d="M2 10h20M4 10v9M20 10v9M4 10c3 5 13 5 16 0"/>',
  'Straight Road': '<path d="M9 3 5 21M15 3l4 18M12 6v2M12 11v2M12 16v2"/>',
  mountain: '<path d="M2 20 9 8l4 6 2.5-3.5L22 20z"/>',
  tap: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  cluster: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><circle cx="12" cy="16" r="3"/>',
  warning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17.4v.1"/>',
};
export const svg = (g) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${g}</svg>`;

const iconCache = new Map();
export function pinIcon({ glyph, score, color, label, selected, dim }) {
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

function Camera({ fly, resetKey, pad }) {
  const map = useMap();
  const first = useRef(true);
  const opts = { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom] };
  useEffect(() => {
    if (first.current) map.fitBounds(MAHARASHTRA_BOUNDS, opts);
    else map.flyToBounds(MAHARASHTRA_BOUNDS, { ...opts, duration: 0.8 });
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, resetKey]);
  useEffect(() => {
    if (!fly) return;
    if (fly.bounds) map.flyToBounds(fly.bounds, { ...opts, duration: 0.8 });
    else map.flyTo([fly.lat, fly.lng], Math.max(map.getZoom(), 9), { duration: 0.8, easeLinearity: 0.2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fly?.key]);
  return null;
}

// Keep the popover card on screen: pan so the anchor sits where a ~300×300 card
// above it fits inside the visible map (clear of the rail, drawer and sheet).
export function PopupPan({ focus, pad, flownRef }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return undefined;
    const t = setTimeout(() => {
      if (flownRef?.current === focus.key) return; // a camera fly is already placing this card
      map.panInside([focus.lat, focus.lng], {
        paddingTopLeft: [pad.left + 170, pad.top + (focus.kind === 'district' ? 180 : focus.cardH ?? 330)],
        paddingBottomRight: [pad.right + 170, pad.bottom + (focus.kind === 'district' ? 180 : 60)],
      });
    }, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focus?.key, focus?.ready]);
  return null;
}

// After a card is drawn, measure it: if it overlaps the floating toolbar or runs off the screen's side (its real height can be more
// than PopupPan's estimate, and a fly centres the point without room for the card), nudge the map down
// so the card sits just below the bar. Cards animate in and grow as their content loads, so this checks
// for a few seconds after the map settles, and stops as soon as the user drags or zooms the map.
export function PopupClear({ cardKey, lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (!cardKey) return undefined;
    let stopped = false;
    let tries = 0;
    let last = '';
    let quietSince = Date.now();
    const started = Date.now();
    const check = () => {
      if (stopped) return;
      const now = Date.now();
      if (now - started > 10000) return stop();
      const card = map.getContainer().querySelector('.risk-popup');
      const bar = document.querySelector('[data-toolbar]');
      if (!card || !bar) return;
      const c = card.getBoundingClientRect();
      const t = bar.getBoundingClientRect();
      // Wait until the card has stopped moving (fly, pan, entry animation, content loading).
      const shape = `${Math.round(c.top)},${Math.round(c.left)},${Math.round(c.height)}`;
      if (shape !== last) {
        last = shape;
        quietSince = now;
        return;
      }
      const gap = 12;
      const edge = 8;
      // dy: move the card down below the bar. dx: keep it inside the screen's left/right edges.
      const dy = c.top < t.bottom + gap - 1 && c.right > t.left - gap && c.left < t.right + gap ? Math.ceil(t.bottom + gap - c.top) : 0;
      const room = window.innerWidth - 2 * edge >= c.width;
      const dx = !room ? 0 : c.left < edge - 1 ? Math.ceil(edge - c.left) : c.right > window.innerWidth - edge + 1 ? Math.floor(window.innerWidth - edge - c.right) : 0;
      if (dx || dy) {
        tries += 1;
        if (tries === 1) map.panBy([-dx, -dy], { duration: 0.25 });
        else if (tries <= 3) {
          // The nudge didn't stick: the map is at its edge (maxBounds) when zoomed out. Zoom in a step
          // around the point, landing it (dx, dy) px over, so there is room for the card.
          const z = Math.min(map.getMaxZoom(), map.getZoom() + 1);
          const size = map.getSize();
          const pt = map.latLngToContainerPoint([lat, lng]);
          const centre = map.project([lat, lng], z).subtract([pt.x + dx - size.x / 2, pt.y + dy - size.y / 2]);
          map.flyTo(map.unproject(centre, z), z, { duration: 0.5 });
        } else stop();
      } else if (now - quietSince > 2500) stop();
    };
    const timer = setInterval(check, 150);
    const container = map.getContainer();
    function stop() {
      stopped = true;
      clearInterval(timer);
    }
    map.on('dragstart', stop);
    container.addEventListener('wheel', stop, { passive: true });
    container.addEventListener('touchmove', stop, { passive: true });
    return () => {
      stop();
      map.off('dragstart', stop);
      container.removeEventListener('wheel', stop);
      container.removeEventListener('touchmove', stop);
    };
    // lat/lng belong to cardKey; re-running on them alone would restart the checks mid-way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, cardKey]);
  return null;
}

// Map taps: in Live view they score the road under the finger; in Districts
// view a tap on empty map clears the selection. Popovers are opened/closed
// only through React state (Leaflet's own auto-close is disabled).
export function TapHandler({ onTap }) {
  useMapEvents({
    click: (e) => {
      // Taps on the popover card (e.g. "More details"), pins or controls must
      // not also count as a tap on the road underneath. The card is a React
      // portal, so React handles the click first and may already have removed
      // the card from the DOM — hence the flag set in capture phase below.
      if (e.originalEvent?.[IN_POPUP]) return;
      const t = e.originalEvent?.target;
      if (t?.closest?.('.leaflet-popup, .leaflet-marker-icon, .leaflet-control')) return;
      onTap?.(e.latlng);
    },
  });
  return null;
}

const IN_POPUP = Symbol('inPopup');
export const markInPopup = (e) => {
  e.nativeEvent[IN_POPUP] = true;
};

// Keep clicks/scrolls inside the popover card from reaching the map
// (React's own onClick still fires — only the map ignores them).
export const isolatePopup = {
  add: (e) => {
    const el = e.target.getElement();
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  },
};

function Districts({ data, onSelect, selectedName, dark }) {
  const base = (name) => (name === selectedName ? 0.85 : 0.62);
  const style = (f) => {
    const sel = f.properties.name === selectedName;
    return {
      fillColor: `rgb(${rampRGB(districtValue(f.properties.deathsPerLakh)).join(',')})`,
      fillOpacity: base(f.properties.name),
      color: sel ? (dark ? '#ffffff' : '#111113') : dark ? '#1b1b1d' : '#ffffff',
      weight: sel ? 2.2 : 1,
    };
  };
  return (
    <GeoJSON
      key={`${selectedName}-${dark}`}
      data={data}
      style={style}
      bubblingMouseEvents={false}
      eventHandlers={{
        click: (e) => onSelect(e.propagatedFrom.feature.properties, e.latlng),
        mouseover: (e) => e.propagatedFrom.setStyle({ fillOpacity: 0.85 }),
        mouseout: (e) => e.propagatedFrom.setStyle({ fillOpacity: base(e.propagatedFrom.feature.properties.name) }),
      }}
    />
  );
}

/** Statewide major highways (TRD §4d): route lines, ~10 km live-risk segments, official black spots. */
const Highways = memo(function Highways({ data, dark, onPick }) {
  const base = dark ? '#3f3f46' : '#a1a1aa';
  // One permanent name label per route, on its middle stretch.
  const labelAt = useMemo(() => {
    const byRoute = {};
    data.segments.forEach((sg) => (byRoute[sg.route] ??= []).push(sg.id));
    return Object.fromEntries(Object.entries(byRoute).map(([r, ids]) => [ids[Math.floor(ids.length / 2)], r]));
  }, [data.segments]);
  // About 3–6% of each route had no ~10 km stretch on top of it (short pieces, slip roads, the second
  // carriageway), so zooming in showed grey gaps. Every piece of the route line now takes the colour of the
  // nearest stretch on the same route, and tapping it opens that stretch.
  const pieces = useMemo(() => {
    const byRoute = {};
    data.segments.forEach((s) => (byRoute[s.route] ??= []).push(s));
    const out = [];
    data.features.forEach((f) => {
      const segs = byRoute[f.properties.id] ?? [];
      if (!segs.length) return;
      const g = f.geometry;
      const lines = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates];
      const near = (lng, lat) => {
        let best = segs[0];
        let bd = Infinity;
        for (const s of segs) {
          const d = (s.lat - lat) ** 2 + ((s.lng - lng) * 0.95) ** 2;
          if (d < bd) [bd, best] = [d, s];
        }
        return best;
      };
      lines.forEach((l, li) => {
        let cur = null;
        for (let i = 1; i < l.length; i++) {
          const s = near((l[i - 1][0] + l[i][0]) / 2, (l[i - 1][1] + l[i][1]) / 2);
          if (!cur || cur.seg !== s) {
            cur = { key: `${f.properties.id}-${li}-${i}`, seg: s, pts: [[l[i - 1][1], l[i - 1][0]]] };
            out.push(cur);
          }
          cur.pts.push([l[i][1], l[i][0]]);
        }
      });
    });
    return out;
  }, [data.features, data.segments]);
  const colorOf = (s) => {
    const sc = data.scores?.[s.id]?.score ?? null;
    return sc == null ? base : levelFor(sc, 'accident').color;
  };
  return (
    <>
      {pieces.map((p) => (
        <Polyline
          key={p.key}
          positions={p.pts}
          pathOptions={{ color: colorOf(p.seg), weight: p.seg.route === 'samruddhi' ? 8 : 5, opacity: 0.92, lineCap: 'round' }}
          bubblingMouseEvents={false}
          eventHandlers={{ click: (e) => onPick({ kind: 'segment', data: p.seg, latlng: e.latlng }) }}
        />
      ))}
      {data.segments.map((s) => {
        const sc = data.scores?.[s.id]?.score ?? null;
        const color = colorOf(s);
        return (
          <Polyline
            key={s.id}
            positions={s.coords.map(([x, y]) => [y, x])}
            pathOptions={{ color, weight: s.route === 'samruddhi' ? 8 : 5, opacity: 0.92, lineCap: 'round' }}
            bubblingMouseEvents={false}
            eventHandlers={{ click: (e) => onPick({ kind: 'segment', data: s, latlng: e.latlng }) }}
          >
            {labelAt[s.id] && (
              <Tooltip permanent direction="top" offset={[0, -6]} className="tip" opacity={1}>
                {s.route === 'samruddhi' ? 'Samruddhi Mahamarg' : data.features.find((x) => x.properties.id === s.route)?.properties.short}
              </Tooltip>
            )}
            <Tooltip sticky className="tip" opacity={1}>
              {data.features.find((x) => x.properties.id === s.route)?.properties.short} · {sc == null ? '–' : Math.round(sc)}
            </Tooltip>
          </Polyline>
        );
      })}
    </>
  );
});

export const probeIcon = (loading, color, score) =>
  L.divIcon({
    className: '',
    iconSize: [60, 62],
    iconAnchor: [30, 17],
    html: `<div class="pin is-selected">
      <div class="pin-disc">${loading ? '<span class="probe-spin"></span>' : svg(GLYPH.tap)}</div>
      <div class="pin-pill"><span class="pin-dot" style="background:${loading ? 'var(--text-3)' : color}"></span>${loading ? '…' : score == null ? '–' : typeof score === 'string' ? score : Math.round(score)}</div>
    </div>`,
  });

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

export default function RiskMap({
  spots = null, // statewide black spots (the history toggle), or null when hidden
  items,
  grid,
  boundary,
  districts,
  view,
  mode,
  selectedSlug,
  onSelect,
  onTap,
  onBlankClick,
  onDistrictSelect,
  selectedDistrict,
  probe,
  focus,
  popup,
  hidePopup,
  heatOnly,
  pad,
  highways = null,
  onHighwayPick,
}) {
  const dark = useIsDark();
  const rings = useMemo(() => boundary?.geometry.coordinates.map((p) => p[0]) ?? null, [boundary]);
  const live = view === 'live';

  // Statewide IDW surface: live grid cells + the 18 scored locations.
  const surface = useMemo(() => {
    if (!rings || mode !== 'accident' || !live) return null;
    const points = [
      ...grid.map((c) => ({ lat: c.lat, lng: c.lng, value: c.score })),
      ...items.filter((i) => i.snapshot?.riskScore != null).map((i) => ({ lat: i.location.lat, lng: i.location.lng, value: i.snapshot.riskScore })),
    ];
    if (points.length < 3) return null;
    // Map view: calm areas fade out so only hotspots tint the map.
    // Heatmap view: the full continuous surface.
    // Calm areas keep a light, visible green (it used to fade to almost clear, so the green seemed to vanish when
    // zooming into a calm place such as Mumbai); riskier areas get stronger.
    const alphaFor = heatOnly ? (v) => Math.min(1, 0.4 + (v / 70) * 0.6) : (v) => Math.min(1, Math.max(0.3, (v - 10) / 40));
    return renderSurface({ points, rings, alphaFor });
  }, [rings, grid, items, mode, heatOnly, live]);

  const landslidePoints = useMemo(
    () =>
      items
        .filter((i) => i.location.isLandslideZone && i.snapshot?.landslideScore != null)
        .map((i) => [i.location.lat, i.location.lng, Math.max(0.25, i.snapshot.landslideScore / 100)]),
    [items],
  );

  const holes = useMemo(() => (rings ? rings.map((r) => r.map(([x, y]) => [y, x])) : []), [rings]);
  const ps = probe?.item?.snapshot;
  const probeScore = ps ? (mode === 'landslide' && ps.landslideScore != null ? ps.landslideScore : ps.riskScore) : null;
  const probeMode = ps && mode === 'landslide' && ps.landslideScore != null ? 'landslide' : 'accident';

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
      wheelPxPerZoomLevel={60}
      wheelDebounceTime={20}
      inertiaDeceleration={2400}
      maxBounds={[
        [10, 66],
        [28, 87],
      ]}
    >
      <TileLayer
        key={dark ? 'd' : 'l'}
        url={dark ? TILES.dark : TILES.light}
        attribution={ATTRIBUTION}
        maxZoom={STADIA_OK ? 20 : 19}
        className={STADIA_OK ? '' : 'osm-fallback'}
      />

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

      {!live && districts && (
        <Pane name="districts" style={{ zIndex: 390 }}>
          <Districts data={districts} onSelect={onDistrictSelect} selectedName={selectedDistrict} dark={dark} />
        </Pane>
      )}

      {live && !heatOnly && mode === 'accident' && highways && (
        <Pane name="highways" style={{ zIndex: 395 }}>
          <Highways data={highways} dark={dark} onPick={onHighwayPick} />
        </Pane>
      )}

      {live && mode === 'landslide' && <LandslideHeat points={landslidePoints} />}
      <Camera fly={focus?.fly ? focus : null} resetKey={`${view}-${heatOnly}`} pad={pad} />
      <ZoomButtons pad={pad} />
      {!heatOnly && <TapHandler onTap={live ? onTap : onBlankClick} />}
      {!heatOnly && focus && !focus.fly && !hidePopup && <PopupPan focus={focus} pad={pad} />}
      {!heatOnly && focus && popup && !hidePopup && <PopupClear cardKey={`${focus.key}${focus.ready ? ':ready' : ''}`} lat={focus.lat} lng={focus.lng} />}

      {live && !heatOnly && <Pins items={items} mode={mode} selectedSlug={selectedSlug} onSelect={onSelect} />}

      {live && !heatOnly && mode === 'accident' && spots && (
        <BlackSpotLayer
          spots={spots.map((b) => ({ id: b.id, lat: b.lat, lng: b.lng, name: b.place, deaths: b.deaths, approx: false }))}
          selectedId={null}
          onSelect={(s, latlng) => onHighwayPick({ kind: 'blackspot', data: spots.find((b) => b.id === s.id), latlng })}
        />
      )}

      {live && !heatOnly && probe && (
        <Marker
          position={probe.item ? [probe.item.location.lat, probe.item.location.lng] : [probe.tapped.lat, probe.tapped.lng]}
          icon={probeIcon(!probe.item, probeScore == null ? '#71717a' : levelFor(probeScore, probeMode).color, probeScore)}
          zIndexOffset={2000}
          interactive={false}
        />
      )}

      {!heatOnly && focus && popup && !hidePopup && (
        <Popup
          key={`${focus.key}${focus.ready ? ':ready' : ''}`}
          position={[focus.lat, focus.lng]}
          className="risk-popup"
          closeButton={false}
          offset={[0, focus.kind === 'district' ? 0 : -26]}
          autoPanPaddingTopLeft={[pad.left + 16, 90]}
          autoPanPaddingBottomRight={[pad.right + 16, pad.bottom + 16]}
          maxWidth={320}
          minWidth={300}
          autoPan={false}
          eventHandlers={isolatePopup}
          autoClose={false}
          closeOnClick={false}
          closeOnEscapeKey={false}
        >
          <div onClickCapture={markInPopup}>{popup}</div>
        </Popup>
      )}
    </MapContainer>
  );
}
