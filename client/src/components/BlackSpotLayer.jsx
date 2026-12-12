import { memo, useMemo, useState } from 'react';
import { Marker, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from '../lib/leaflet';

// Black spots (official police list, 2021–23) on both maps. One neutral symbol: a dark grey diamond
// with a white "!". It is never drawn in a risk colour, so it can't be mistaken for a risk level.
// At low zoom, spots close together become one numbered diamond; tap it to zoom in.

const NEAR_X = 34; // px: spots closer than this on screen share one diamond
const NEAR_Y = 34;

const cache = new Map();
function spotIcon({ selected, dim, count }) {
  const key = `${selected}|${dim}|${count}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      L.divIcon({
        className: '',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `<div class="bs-pin${selected ? ' is-selected' : ''}${dim ? ' is-dim' : ''}${count ? ' is-cluster' : ''}"><span>${count ? count : '!'}</span></div>`,
      }),
    );
  }
  return cache.get(key);
}

/**
 * `spots`: [{ id, lat, lng, name, deaths, approx }]. `selectedId` stays a single spot even in a crowd.
 * `onSelect(spot, latlng)` is called when a single spot is tapped.
 */
export const BlackSpotLayer = memo(function BlackSpotLayer({ spots, selectedId, onSelect }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const groups = useMemo(() => {
    const pts = spots.map((s) => ({ s, p: map.project([s.lat, s.lng], zoom) })).sort((a, b) => (b.s.deaths ?? 0) - (a.s.deaths ?? 0));
    const out = [];
    for (const pt of pts) {
      const sel = pt.s.id === selectedId;
      const g = !sel && out.find((grp) => !grp.locked && Math.abs(grp.p.x - pt.p.x) < NEAR_X && Math.abs(grp.p.y - pt.p.y) < NEAR_Y);
      if (g) g.members.push(pt);
      else out.push({ p: pt.p, members: [pt], locked: sel });
    }
    return out;
  }, [spots, zoom, map, selectedId]);

  return groups.map(({ members }) => {
    const lead = members[0].s;
    if (members.length === 1) {
      const sel = lead.id === selectedId;
      return (
        <Marker
          key={lead.id}
          position={[lead.lat, lead.lng]}
          icon={spotIcon({ selected: sel, dim: lead.approx, count: 0 })}
          zIndexOffset={sel ? 1000 : 100 + (lead.deaths ?? 0)}
          eventHandlers={{ click: (e) => onSelect?.(lead, e.latlng) }}
        >
          {!sel && (
            <Tooltip direction="top" offset={[0, -14]} className="tip" opacity={1}>
              Black spot · {lead.name} · {lead.deaths} deaths in 2021–23{lead.approx ? ' · place is approximate' : ''}
            </Tooltip>
          )}
        </Marker>
      );
    }
    const lats = members.map((m) => m.s.lat);
    const lngs = members.map((m) => m.s.lng);
    const deaths = members.reduce((t, m) => t + (m.s.deaths ?? 0), 0);
    return (
      <Marker
        key={`c-${members.map((m) => m.s.id).join('|')}`}
        position={[lats.reduce((a, b) => a + b) / lats.length, lngs.reduce((a, b) => a + b) / lngs.length]}
        icon={spotIcon({ selected: false, dim: false, count: members.length })}
        zIndexOffset={50 + members.length}
        eventHandlers={{
          click: () => map.flyToBounds([[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]], { padding: [110, 110], maxZoom: 15, duration: 0.8 }),
        }}
      >
        <Tooltip direction="top" offset={[0, -16]} className="tip" opacity={1}>
          {members.length} black spots · {deaths} deaths in 2021–23 · tap to zoom in
        </Tooltip>
      </Marker>
    );
  });
});
