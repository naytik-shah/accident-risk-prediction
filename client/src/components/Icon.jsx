// Small SF-Symbols-style line icons (24×24, stroke-based).
const PATHS = {
  rain: (
    <>
      <path d="M7 15a4.5 4.5 0 1 1 .9-8.9A6 6 0 0 1 19 8.5a3.5 3.5 0 0 1-.5 6.5H7z" />
      <path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" />
    </>
  ),
  drop: <path d="M12 3.5s-6 6.6-6 10.5a6 6 0 0 0 12 0c0-3.9-6-10.5-6-10.5z" />,
  fog: (
    <>
      <path d="M7 12a4.5 4.5 0 1 1 .9-8.9A6 6 0 0 1 19 5.5" />
      <path d="M4 15h16M6 18.5h12M8 22h8" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
    </>
  ),
  sunset: (
    <>
      <path d="M7 16a5 5 0 0 1 10 0" />
      <path d="M3 16h18M3 20h18M12 4v5M9.5 6.5 12 4l2.5 2.5" />
    </>
  ),
  storm: (
    <>
      <path d="M7 14a4.5 4.5 0 1 1 .9-8.9A6 6 0 0 1 19 7.5a3.5 3.5 0 0 1-.5 6.5" />
      <path d="M12.5 12 10 16.5h4L11.5 21" />
    </>
  ),
  wind: <path d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h6" />,
  cloud: <path d="M7 18a4.5 4.5 0 1 1 .9-8.9A6 6 0 0 1 19 11.5a3.5 3.5 0 0 1-.5 6.5H7z" />,
  car: (
    <>
      <path d="M5 16V11.5L7 6.5h10l2 5V16" />
      <path d="M3.5 16h17v2.5h-17zM6.5 18.5V20M17.5 18.5V20" />
      <circle cx="8" cy="13.5" r=".6" fill="currentColor" />
      <circle cx="16" cy="13.5" r=".6" fill="currentColor" />
    </>
  ),
  road: <path d="M9 3 5 21M15 3l4 18M12 5v2.5M12 11v2.5M12 17v2.5" />,
  curve: <path d="M7 21c0-3.5 10-2.5 10-6s-10-2.5-10-6 5-3.5 5-6" />,
  junction: <path d="M12 3v18M3 12h18" />,
  bridge: <path d="M2 10h20M4 10v9M20 10v9M4 10c3 5 13 5 16 0M9 12.7V19M15 12.7V19" />,
  gauge: (
    <>
      <path d="M4.2 17a9 9 0 1 1 15.6 0" />
      <path d="M12 13l4-4" />
      <circle cx="12" cy="13" r="1.2" fill="currentColor" />
    </>
  ),
  truck: (
    <>
      <path d="M2.5 6h11v10h-11zM13.5 10h4l3 3v3h-7" />
      <circle cx="6.5" cy="17.5" r="1.6" />
      <circle cx="17" cy="17.5" r="1.6" />
    </>
  ),
  walk: (
    <>
      <circle cx="13" cy="4.5" r="1.8" />
      <path d="M9 21l2.5-6 2.5 2.5V21M11.5 15l1-6.5L9 10v3.5M12.5 8.5l2.5 3 3 1" />
    </>
  ),
  mountain: <path d="M2 20 9 8l4 6 2.5-3.5L22 20z" />,
  cone: <path d="M10 4h4l4 15H6zM4 19h16M8.5 10.5h7M7.5 14.5h9" />,
  brain: (
    <>
      <path d="M9 4.5A3 3 0 0 0 6 7.5 3 3 0 0 0 4 12a3 3 0 0 0 2 5 3 3 0 0 0 6 .5V6a1.5 1.5 0 0 0-3-1.5z" />
      <path d="M15 4.5A3 3 0 0 1 18 7.5a3 3 0 0 1 2 4.5 3 3 0 0 1-2 5 3 3 0 0 1-6 .5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  thermo: <path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z" />,
  chart: <path d="M3 20h18M6 16l4-5 3.5 3L19 7" />,
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  mapPin: (
    <>
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 1 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  warning: <path d="M12 4 2.5 20h19zM12 10v4.5M12 17.4v.1" />,
  tap: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    </>
  ),
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  arrowR: <path d="M5 12h14M13 6l6 6-6 6" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  more: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" />,
  chevronL: <path d="M15 5l-7 7 7 7" />,
  chevronR: <path d="M9 5l7 7-7 7" />,
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.7" />
      <path d="M20 4v5h-5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.6v.1" />
    </>
  ),
  layers: <path d="M12 3 2.5 8 12 13l9.5-5zM2.5 12.5 12 17.5l9.5-5M2.5 16.5 12 21.5l9.5-5" />,
  // v3 (accounts, live reports, trip sharing)
  user: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20.5c.8-3.8 3.9-6 7.5-6s6.7 2.2 7.5 6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  logout: <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l-4 4 4 4M6 12h10" />,
  nav: <path d="M12 2.5 19.5 21 12 17l-7.5 4z" />,
  megaphone: <path d="M4 10v4h3l8 4.5V5.5L7 10H4zM18 9.5a3.5 3.5 0 0 1 0 5M7.5 14.5 9 20h2.5l-1-5" />,
};

export default function Icon({ name, size = 18, stroke = 1.8, className = '', style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
    >
      {PATHS[name] ?? PATHS.info}
    </svg>
  );
}

export function weatherIcon(w) {
  if (!w || w.error) return 'info';
  if (w.weatherCode >= 95) return 'storm';
  if (w.condition === 'Rainy' || w.precipitationRate > 0) return 'rain';
  if (w.condition === 'Foggy' || w.condition === 'Hazy') return 'fog';
  if (w.lighting === 'Dark') return 'moon';
  if (w.lighting === 'Dawn' || w.lighting === 'Dusk') return 'sunset';
  return 'sun';
}
