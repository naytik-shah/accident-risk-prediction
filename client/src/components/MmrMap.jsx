import L from '../lib/leaflet';
import 'leaflet.heat';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, ImageOverlay, MapContainer, Marker, Pane, Polygon, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { levelFor, rampRGB } from '../lib/risk';
import { renderCells } from '../lib/surface';
import { useIsDark } from '../hooks/useMedia';
import { ATTRIBUTION, PopupClear, PopupPan, STADIA_OK, TILES, TapHandler, WORLD, isolatePopup, markInPopup, pinIcon, probeIcon } from './RiskMap';
import { ReportPins, TripDots } from './LiveLayers';
import { useNow } from '../hooks/useMedia';

// The MMR map (TRD §18): ~500 m cell surface from the hotspot model + live weather + time,
// official black-spot pins, area choropleth, landslide glow on hill roads, tap-to-score.

function Camera({ bounds, fly, resetKey, pad, flownRef }) {
  const map = useMap();
  const first = useRef(true);
  const opts = { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom] };
  useEffect(() => {
    if (!bounds) return;
    if (first.current) map.fitBounds(bounds, opts);
    else map.flyToBounds(bounds, { ...opts, duration: 0.8 });
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, resetKey, Boolean(bounds)]);
  useEffect(() => {
    if (!fly) return;
    // A "soft" fly (taps) leaves a map that is already zoomed in alone; PopupPan nudges the card into view.
    if (fly.soft && map.getZoom() >= (fly.zoom ?? 13)) return;
    const z = Math.max(map.getZoom(), fly.zoom ?? 13);
    // Land the point low and clear of the side panels so the card above it (`cardH` px) fits on screen.
    const size = map.getSize();
    // Phones dock the card at the bottom of the screen: land the point in the middle of the map left above it.
    const dy = pad.dock
      ? (pad.top - (fly.cardH ? Math.max(pad.bottom, size.y * 0.5) : pad.bottom)) / 2
      : fly.cardH
        ? Math.min(Math.max(0, pad.top + fly.cardH + 26 - size.y / 2), size.y / 2 - pad.bottom - 70)
        : 0;
    const dx = (pad.left - pad.right) / 2;
    const target = map.unproject(map.project([fly.lat, fly.lng], z).subtract([dx, dy]), z);
    if (flownRef) flownRef.current = fly.forKey ?? null;
    map.flyTo(target, z, { duration: 0.8, easeLinearity: 0.2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fly?.key]);
  return null;
}

// Phones: the card is docked at the bottom of the screen, not on the map. Once the map stops moving, keep
// the tapped point (and its pin) in the map area left between the toolbar and the card. Stops when the
// user drags or zooms the map.
function DockPan({ focus, pad }) {
  const map = useMap();
  useEffect(() => {
    if (!focus) return undefined;
    let stopped = false;
    let last = '';
    let quietSince = Date.now();
    const started = Date.now();
    const container = map.getContainer();
    const stop = () => {
      stopped = true;
      clearInterval(timer);
    };
    const check = () => {
      if (stopped) return;
      const now = Date.now();
      if (now - started > 8000) return stop();
      const p = map.latLngToContainerPoint([focus.lat, focus.lng]);
      const shape = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (shape !== last) {
        last = shape;
        quietSince = now;
        return;
      }
      const size = map.getSize();
      const top = pad.top + 56; // room for the pin above the point
      const bottom = size.y - pad.bottom - 16;
      const left = pad.left + 24;
      const right = size.x - pad.right - 24;
      const dx = p.x < left ? left - p.x : p.x > right ? right - p.x : 0;
      const dy = bottom - top < 0 ? 0 : p.y < top ? top - p.y : p.y > bottom ? bottom - p.y : 0;
      if (dx || dy) map.panBy([-dx, -dy], { duration: 0.25 });
      else if (now - quietSince > 1500) stop();
    };
    const timer = setInterval(check, 150);
    map.on('dragstart', stop);
    container.addEventListener('touchmove', stop, { passive: true });
    return () => {
      stop();
      map.off('dragstart', stop);
      container.removeEventListener('touchmove', stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focus?.key, pad.bottom]);
  return null;
}

// v3: crosshair cursor while the user picks where a report goes.
function PickCursor({ on }) {
  const map = useMap();
  useEffect(() => {
    map.getContainer().classList.toggle('picking', on);
  }, [map, on]);
  return null;
}

function HillHeat({ points }) {
  const map = useMap();
  const layer = useRef(null);
  useEffect(() => {
    const gradient = {};
    [0.2, 0.4, 0.6, 0.8, 1].forEach((t) => (gradient[t] = `rgb(${rampRGB(t * 100).join(',')})`));
    layer.current = L.heatLayer([], { radius: 22, blur: 18, max: 1, minOpacity: 0.3, gradient });
    layer.current.addTo(map);
    return () => layer.current.remove();
  }, [map]);
  useEffect(() => {
    layer.current?.setLatLngs(points);
  }, [points]);
  return null;
}

const CLUSTER_X = 58;
const CLUSTER_Y = 64;

/** Black-spot pins with light clustering (same look as the statewide pins). */
const SpotPins = memo(function SpotPins({ spots, scores, selectedSlug, onSelect }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  const groups = useMemo(() => {
    const pts = spots
      .map((loc) => ({ loc, score: scores?.[loc.blackspot.id]?.riskScore ?? null, p: map.project([loc.lat, loc.lng], zoom) }))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const out = [];
    for (const pt of pts) {
      const isSel = pt.loc.slug === selectedSlug;
      const g = !isSel && out.find((grp) => !grp.locked && Math.abs(grp.p.x - pt.p.x) < CLUSTER_X && Math.abs(grp.p.y - pt.p.y) < CLUSTER_Y);
      if (g) g.members.push(pt);
      else out.push({ p: pt.p, members: [pt], locked: isSel });
    }
    return out;
  }, [spots, scores, zoom, map, selectedSlug]);

  return groups.map(({ members }) => {
    const lead = members[0];
    const loc = lead.loc;
    if (members.length === 1) {
      return (
        <Marker
          key={loc.slug}
          position={[loc.lat, loc.lng]}
          icon={pinIcon({ glyph: 'warning', score: lead.score, color: levelFor(lead.score, 'accident').color, selected: loc.slug === selectedSlug, dim: loc.blackspot.approx })}
          zIndexOffset={loc.slug === selectedSlug ? 1000 : Math.round(lead.score ?? 0)}
          eventHandlers={{ click: () => onSelect(loc.slug) }}
        >
          {loc.slug !== selectedSlug && (
            <Tooltip direction="top" offset={[0, -20]} className="tip" opacity={1}>
              {loc.name} · {loc.blackspot.deaths} deaths{loc.blackspot.approx ? ' · location approximate' : ''}
            </Tooltip>
          )}
        </Marker>
      );
    }
    const lats = members.map((m) => m.loc.lat);
    const lngs = members.map((m) => m.loc.lng);
    const center = [lats.reduce((a, b) => a + b) / lats.length, lngs.reduce((a, b) => a + b) / lngs.length];
    const top = lead.score;
    return (
      <Marker
        key={`c-${members.map((m) => m.loc.slug).join('|')}`}
        position={center}
        icon={pinIcon({ glyph: 'cluster', score: top, color: levelFor(top, 'accident').color, label: `${top == null ? '–' : Math.round(top)}<span style="opacity:.5">+${members.length - 1}</span>` })}
        zIndexOffset={Math.round(top ?? 0)}
        eventHandlers={{
          click: () => map.flyToBounds([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]], { padding: [110, 110], maxZoom: 15, duration: 0.8 }),
        }}
      >
        <Tooltip direction="top" offset={[0, -20]} className="tip" opacity={1}>
          {members.length} black spots · tap to zoom in
        </Tooltip>
      </Marker>
    );
  });
});

function Areas({ data, stats, selectedId, onSelect, dark }) {
  const value = (id) => stats?.[id]?.modelMean ?? null;
  const style = (f) => {
    const sel = f.properties.id === selectedId;
    const v = value(f.properties.id);
    return {
      fillColor: v == null ? '#8e8e93' : `rgb(${rampRGB(v).join(',')})`,
      fillOpacity: sel ? 0.8 : 0.55,
      color: sel ? (dark ? '#ffffff' : '#111113') : dark ? '#1b1b1d' : '#ffffff',
      weight: sel ? 2.2 : 1,
    };
  };
  return (
    <GeoJSON
      key={`${selectedId}-${dark}-${stats ? 1 : 0}`}
      data={data}
      style={style}
      bubblingMouseEvents={false}
      eventHandlers={{
        click: (e) => onSelect(e.propagatedFrom.feature.properties, e.latlng),
        mouseover: (e) => e.propagatedFrom.setStyle({ fillOpacity: 0.8 }),
        mouseout: (e) => e.propagatedFrom.setStyle({ fillOpacity: e.propagatedFrom.feature.properties.id === selectedId ? 0.8 : 0.55 }),
      }}
      onEachFeature={(f, layer) => {
        const v = value(f.properties.id);
        layer.bindTooltip(`${f.properties.name}${v == null ? '' : ` · ${Math.round(v)}`}`, { sticky: true, className: 'tip', opacity: 1 });
      }}
    />
  );
}

export default function MmrMap({ stat, risk, view, mode, selectedSlug, onSelect, onTap, onBlankClick, onAreaSelect, selectedArea, probe, focus, fly, popup, hidePopup, docked, heatOnly, pad,
  reports = [], selectedReport = null, onReportSelect, tripDots = [], picking = false }) {
  const dark = useIsDark();
  const now = useNow(60000);
  const flownRef = useRef(null);
  const rings = useMemo(() => {
    const g = stat?.border.geometry;
    if (!g) return null;
    return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p[0]);
  }, [stat]);
  const bounds = stat?.bounds ?? null;
  const live = view === 'live';

  const surface = useMemo(() => {
    if (!rings || !risk?.scores || mode !== 'accident' || !live) return null;
    const alphaFor = heatOnly ? (v) => Math.min(1, 0.35 + (v / 70) * 0.65) : (v) => Math.min(0.95, Math.max(0, (v - 28) / 30));
    return renderCells({ lat: stat.cells.lat, lng: stat.cells.lng, values: risk.scores, cellDeg: stat.cells.cellDeg, rings, alphaFor });
  }, [rings, risk, stat, mode, heatOnly, live]);

  const hillPoints = useMemo(
    // The live scores can arrive before the static layers on a slow link; wait for both.
    () => (stat ? risk?.landslides ?? [] : []).map(([i, sc]) => [stat.cells.lat[i], stat.cells.lng[i], Math.max(0.15, sc / 100)]),
    [risk, stat],
  );
  const holes = useMemo(() => (rings ? rings.map((r) => r.map(([x, y]) => [y, x])) : []), [rings]);
  const ps = probe?.item?.snapshot;
  const probeScore = ps ? (mode === 'landslide' && ps.landslideScore != null ? ps.landslideScore : ps.riskScore) : null;
  const probeMode = ps && mode === 'landslide' && ps.landslideScore != null ? 'landslide' : 'accident';

  return (
    <MapContainer
      bounds={bounds ?? [[18.6, 72.75], [19.95, 73.5]]}
      zoomControl={false}
      attributionControl
      className="absolute inset-0 z-0"
      minZoom={8.5}
      maxZoom={17}
      zoomSnap={0.25}
      zoomDelta={0.5}
      wheelPxPerZoomLevel={110}
      wheelDebounceTime={20}
      inertiaDeceleration={2400}
      maxBounds={[[17.6, 71.8], [20.9, 74.6]]}
    >
      <TileLayer key={dark ? 'd' : 'l'} url={dark ? TILES.dark : TILES.light} attribution={`${ATTRIBUTION.replace(' · border: geoBoundaries', '')} · MMR border & areas: OSM`} maxZoom={STADIA_OK ? 20 : 19} className={STADIA_OK ? '' : 'osm-fallback'} />

      <Pane name="surface" style={{ zIndex: 350 }}>
        {surface && (
          <ImageOverlay key={surface.url.length + surface.url.slice(-24)} url={surface.url} bounds={surface.bounds}
            opacity={heatOnly ? (dark ? 0.85 : 0.8) : dark ? 0.75 : 0.7} className="risk-surface" />
        )}
      </Pane>

      {rings && (
        <Pane name="mask" style={{ zIndex: 380 }}>
          <Polygon positions={[WORLD, ...holes]} pathOptions={{ stroke: false, fillColor: dark ? '#141416' : '#f4f4f5', fillOpacity: dark ? 0.5 : 0.55 }} interactive={false} />
          <GeoJSON key={dark ? 'd' : 'l'} data={stat.border} style={{ color: dark ? '#e4e4e7' : '#27272a', weight: 1.3, opacity: dark ? 0.4 : 0.35, fill: false }} interactive={false} />
        </Pane>
      )}

      {view === 'areas' && stat && (
        <Pane name="areas" style={{ zIndex: 390 }}>
          <Areas data={stat.areas} stats={risk?.areas} selectedId={selectedArea} onSelect={onAreaSelect} dark={dark} />
        </Pane>
      )}

      {live && mode === 'landslide' && <HillHeat points={hillPoints} />}
      <Camera bounds={bounds} fly={fly} resetKey={`${view}-${heatOnly}`} pad={pad} flownRef={flownRef} />
      <PickCursor on={picking} />
      {!heatOnly && <TapHandler onTap={live || picking ? onTap : onBlankClick} />}
      {!heatOnly && focus && !hidePopup && !docked && <PopupPan focus={focus} pad={pad} flownRef={flownRef} />}
      {!heatOnly && focus && popup && !hidePopup && !docked && <PopupClear cardKey={`${focus.key}${focus.ready ? ':ready' : ''}`} lat={focus.lat} lng={focus.lng} />}
      {!heatOnly && focus && docked && <DockPan focus={focus} pad={pad} />}

      {live && !heatOnly && mode === 'accident' && stat && (
        <SpotPins spots={stat.blackspots} scores={risk?.blackspots} selectedSlug={selectedSlug} onSelect={onSelect} />
      )}

      {live && !heatOnly && <ReportPins reports={reports} selectedId={selectedReport} onSelect={onReportSelect} now={now} />}
      {live && !heatOnly && <TripDots dots={tripDots} />}

      {live && !heatOnly && probe && (
        <Marker
          position={probe.item ? [probe.item.location.lat, probe.item.location.lng] : [probe.tapped.lat, probe.tapped.lng]}
          icon={probeIcon(!probe.item, probeScore == null ? '#71717a' : levelFor(probeScore, probeMode).color, probeScore)}
          zIndexOffset={2000}
          interactive={false}
        />
      )}

      {!heatOnly && focus && popup && !hidePopup && !docked && (
        <Popup
          key={`${focus.key}${focus.ready ? ':ready' : ''}`}
          position={[focus.lat, focus.lng]}
          className="risk-popup"
          closeButton={false}
          offset={[0, focus.kind === 'area' ? 0 : -26]}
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
