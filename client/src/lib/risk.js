// Vivid iOS system palette.
export const LEVEL_COLORS = {
  low: '#30d158',
  moderate: '#ffd60a',
  high: '#ff9f0a',
  severe: '#ff453a',
  none: '#8e8e93',
};

// Mirrors server/services/scoring.js
const ACCIDENT = [
  [70, 'severe', 'Severe'],
  [50, 'high', 'High'],
  [30, 'moderate', 'Moderate'],
  [-1, 'low', 'Low'],
];
const LANDSLIDE = [
  [75, 'severe', 'Severe'],
  [50, 'high', 'High'],
  [25, 'moderate', 'Moderate'],
  [-1, 'low', 'Low'],
];

function level(raw, table) {
  if (raw == null) return { key: 'none', label: 'Unavailable', color: LEVEL_COLORS.none };
  const s = Math.round(raw);
  const [, key, label] = table.find(([min]) => s >= min);
  return { key, label, color: LEVEL_COLORS[key] };
}
export const accidentLevel = (s) => level(s, ACCIDENT);
export const landslideLevel = (s) => level(s, LANDSLIDE);
export const levelFor = (s, mode) => (mode === 'landslide' ? landslideLevel(s) : accidentLevel(s));

export const scoreFor = (item, mode) =>
  mode === 'landslide' ? item.snapshot?.landslideScore ?? null : item.snapshot?.riskScore ?? null;

// Continuous colour ramp keyed to score, so the map surface and the level
// bands agree (green <30, yellow 30–50, orange 50–70, red 70+).
export const RAMP = [
  [0, '#30d158'],
  [22, '#30d158'],
  [38, '#ffd60a'],
  [58, '#ff9f0a'],
  [76, '#ff453a'],
  [100, '#bf5af2'],
];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function rampRGB(v) {
  const x = Math.max(0, Math.min(100, v));
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [a, ca] = RAMP[i - 1];
      const [b, cb] = RAMP[i];
      const t = (x - a) / (b - a || 1);
      const A = hex(ca);
      const B = hex(cb);
      return A.map((c, k) => Math.round(c + (B[k] - c) * t));
    }
  }
  return hex(RAMP[RAMP.length - 1][1]);
}
export const rampCss = () => `linear-gradient(90deg, ${RAMP.map(([s, c]) => `${c} ${s}%`).join(', ')})`;

// Apple-Weather-style sky gradient from live conditions.
export function skyFor(w) {
  if (!w || w.error) return { from: '#2c2c34', to: '#5a5a66', mood: 'Unavailable' };
  const night = w.lighting === 'Dark';
  const twilight = w.lighting === 'Dawn' || w.lighting === 'Dusk';
  if (w.weatherCode >= 95) return { from: '#1d0f45', to: '#6a3fc4', mood: 'Storm' };
  if (w.condition === 'Rainy' || w.precipitationRate > 0)
    return night ? { from: '#08142e', to: '#2a4f86', mood: 'Rain' } : { from: '#34598a', to: '#6e9bcc', mood: 'Rain' };
  if (w.condition === 'Foggy')
    return night ? { from: '#12172e', to: '#4d5a86', mood: 'Fog' } : { from: '#5f7596', to: '#a4b6d0', mood: 'Fog' };
  if (twilight) return { from: '#28307a', to: '#e8866a', mood: w.lighting };
  if (w.condition === 'Hazy')
    return night ? { from: '#0a1233', to: '#33498a', mood: 'Haze' } : { from: '#3f7fd0', to: '#8fc0ec', mood: 'Haze' };
  return night ? { from: '#050b2a', to: '#1f3a8f', mood: 'Clear night' } : { from: '#1167e0', to: '#4fb3f6', mood: 'Clear' };
}
export const skyCss = (w, angle = 165, accent) => {
  const s = skyFor(w);
  const base = `linear-gradient(${angle}deg, ${s.from} 0%, ${s.to} 100%)`;
  // Optional soft glow in the risk colour, like Apple Weather's sun/moon bloom.
  return accent ? `radial-gradient(120% 45% at 50% 0%, ${accent}40 0%, transparent 70%), ${base}` : base;
};

export function timeAgo(date, now = Date.now()) {
  if (!date) return '—';
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ago`;
}

export const COMPONENT_META = {
  weather: { label: 'Live weather', icon: 'cloud' },
  road: { label: 'Road & location', icon: 'road' },
  traffic: { label: 'Live traffic', icon: 'car' },
  model: { label: 'ML model', icon: 'brain' },
};
