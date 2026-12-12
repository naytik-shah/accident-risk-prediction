import { rampRGB } from './risk';

// Inverse-distance-weighted surface over the state, rendered to a canvas in
// Web-Mercator rows (so it lines up with an L.imageOverlay) and clipped to
// the Maharashtra border.

const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const unmerc = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

export function boundsOf(rings) {
  let s = 90, n = -90, w = 180, e = -180;
  for (const r of rings)
    for (const [x, y] of r) {
      s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x);
    }
  return [[s, w], [n, e]];
}

const LUT = Array.from({ length: 101 }, (_, i) => rampRGB(i));

// `alphaFor(v)` → 0..1 opacity per pixel, so calm areas stay quiet and hotspots pop.
export function renderSurface({ points, rings, width = 420, power = 2, smoothing = 0.12, alphaFor = () => 1 }) {
  const [[s, w], [n, e]] = boundsOf(rings);
  const yN = merc(n);
  const yS = merc(s);
  const height = Math.round((width * (yN - yS)) / (((e - w) * Math.PI) / 180));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const eps = smoothing * smoothing;
  const P = points.map((p) => [p.lat, p.lng, p.value]);

  for (let row = 0; row < height; row++) {
    const lat = unmerc(yN - ((row + 0.5) / height) * (yN - yS));
    const kx = Math.cos((lat * Math.PI) / 180);
    for (let col = 0; col < width; col++) {
      const lng = w + ((col + 0.5) / width) * (e - w);
      let num = 0;
      let den = 0;
      for (let i = 0; i < P.length; i++) {
        const dy = P[i][0] - lat;
        const dx = (P[i][1] - lng) * kx;
        const d2 = dx * dx + dy * dy + eps;
        const wt = power === 2 ? 1 / d2 : 1 / Math.pow(d2, power / 2);
        num += wt * P[i][2];
        den += wt;
      }
      const v = Math.max(0, Math.min(100, Math.round(num / den)));
      const [r, g, b] = LUT[v];
      const o = (row * width + col) * 4;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = 255 * alphaFor(v);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Clip to the state outline.
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  for (const r of rings) {
    r.forEach(([x, y], i) => {
      const px = ((x - w) / (e - w)) * width;
      const py = ((yN - merc(y)) / (yN - yS)) * height;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  }
  ctx.fill();
  return { url: canvas.toDataURL('image/png'), bounds: [[s, w], [n, e]] };
}

/**
 * MMR surface (TRD §18): each ~500 m road cell drawn as its own square, coloured by score,
 * clipped to the border. `values[i]` aligns with `lat[i]`/`lng[i]` (cell centres).
 */
export function renderCells({ lat, lng, values, cellDeg, rings, alphaFor = () => 1, colorOf = null, pxPerCell = 4 }) {
  const [[s, w], [n, e]] = boundsOf(rings);
  const yN = merc(n);
  const yS = merc(s);
  const width = Math.round(((e - w) / cellDeg) * pxPerCell);
  const height = Math.round((width * (yN - yS)) / (((e - w) * Math.PI) / 180));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const half = cellDeg / 2;
  const X = (x) => ((x - w) / (e - w)) * width;
  const Y = (y) => ((yN - merc(y)) / (yN - yS)) * height;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    // colorOf(v) → [r, g, b, alpha] lets the new road-colour system use four flat colours instead of the 0–100 ramp.
    const a = colorOf ? colorOf(v)[3] : alphaFor(v);
    if (a <= 0.01) continue;
    const [r, g, b] = colorOf ? colorOf(v) : LUT[Math.max(0, Math.min(100, Math.round(v)))];
    ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
    const x0 = X(lng[i] - half);
    const y0 = Y(lat[i] + half);
    ctx.fillRect(x0, y0, X(lng[i] + half) - x0 + 0.5, Y(lat[i] - half) - y0 + 0.5);
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  for (const r of rings) {
    r.forEach(([x, y], k) => (k === 0 ? ctx.moveTo(X(x), Y(y)) : ctx.lineTo(X(x), Y(y))));
    ctx.closePath();
  }
  ctx.fill();
  return { url: canvas.toDataURL('image/png'), bounds: [[s, w], [n, e]] };
}
