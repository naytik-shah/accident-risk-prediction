import { fetchJson } from './http.js';

// Open-Meteo accepts comma-separated coordinates, so all 18 locations are
// fetched in a single request (TRD §6).
const BASE = 'https://api.open-meteo.com/v1/forecast';
const CURRENT = 'temperature_2m,precipitation,rain,weather_code,visibility,wind_gusts_10m,is_day,cloud_cover';

// WMO weather code → dataset "Weather Conditions" category.
function weatherCategory(code, visibility) {
  if (code >= 95) return 'Stormy';
  if ((code >= 51 && code <= 67) || (code >= 71 && code <= 86)) return 'Rainy';
  if (code === 45 || code === 48 || visibility < 1000) return 'Foggy';
  if (code === 3 || visibility < 4000) return 'Hazy';
  return 'Clear';
}

const WMO_LABELS = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow',
  77: 'Snow grains', 80: 'Rain showers', 81: 'Heavy showers', 82: 'Violent showers',
  85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail',
  99: 'Thunderstorm, heavy hail',
};

// is_day + sunrise/sunset → dataset "Lighting Conditions" category.
// Open-Meteo returns local (Asia/Kolkata) times without offset, so they are
// compared against each other only, never against the server clock.
function lightingCategory(isDay, nowIso, sunriseIso, sunsetIso) {
  if (!isDay) return 'Dark';
  const t = Date.parse(nowIso);
  const minsSinceSunrise = (t - Date.parse(sunriseIso)) / 60000;
  const minsToSunset = (Date.parse(sunsetIso) - t) / 60000;
  if (minsSinceSunrise >= 0 && minsSinceSunrise < 60) return 'Dawn';
  if (minsToSunset >= 0 && minsToSunset < 60) return 'Dusk';
  return 'Daylight';
}

function parse(entry) {
  const c = entry.current;
  const hourly = entry.hourly?.precipitation ?? [];
  const rainfall24h = hourly.reduce((s, v) => s + (v ?? 0), 0);
  const last3h = hourly.slice(-3).reduce((s, v) => s + (v ?? 0), 0);
  const condition = weatherCategory(c.weather_code, c.visibility);
  const lighting = lightingCategory(c.is_day, c.time, entry.daily.sunrise[0], entry.daily.sunset[0]);
  const wet = c.precipitation > 0 || last3h >= 0.5 || condition === 'Rainy' || condition === 'Stormy';

  return {
    observedAt: c.time,
    temperature: c.temperature_2m,
    precipitation: c.precipitation,        // mm in the current 15-min interval
    precipitationRate: Math.round(c.precipitation * (3600 / (c.interval || 900)) * 10) / 10, // mm/h
    rainLast3h: Math.round(last3h * 10) / 10,
    rainfall24h: Math.round(rainfall24h * 10) / 10,
    visibility: c.visibility,              // metres
    windGusts: c.wind_gusts_10m,           // km/h
    cloudCover: c.cloud_cover,
    isDay: Boolean(c.is_day),
    weatherCode: c.weather_code,
    weatherLabel: WMO_LABELS[c.weather_code] ?? `WMO ${c.weather_code}`,
    sunrise: entry.daily.sunrise[0],
    sunset: entry.daily.sunset[0],
    // Categories aligned with the training dataset:
    condition,
    lighting,
    roadCondition: wet ? 'Wet' : 'Dry',
  };
}

/**
 * Returns an array aligned with `locations`: each item is parsed weather or
 * { error } if that location could not be fetched.
 */
export async function fetchWeatherForAll(locations) {
  if (!locations.length) return [];
  const params = new URLSearchParams({
    latitude: locations.map((l) => l.lat).join(','),
    longitude: locations.map((l) => l.lng).join(','),
    current: CURRENT,
    hourly: 'precipitation',
    past_hours: '24',
    forecast_hours: '0',
    daily: 'sunrise,sunset',
    forecast_days: '1',
    timezone: 'Asia/Kolkata',
  });
  try {
    const url = `${BASE}?${params}`;
    // One retry: a single network blip would otherwise blank all 18 locations.
    const data = await fetchJson(url, { timeoutMs: 12000 }).catch(async () => {
      await new Promise((r) => setTimeout(r, 1000));
      return fetchJson(url, { timeoutMs: 12000 });
    });
    const list = Array.isArray(data) ? data : [data];
    return locations.map((_, i) => {
      try {
        return parse(list[i]);
      } catch (err) {
        return { error: `Unparseable weather: ${err.message}` };
      }
    });
  } catch (err) {
    console.error(`Weather fetch failed (${locations.length} points): ${err.cause?.code ?? ''} ${err.message}`);
    // Open-Meteo's free limit is per IP, and Render's free servers share their IP with other apps,
    // so it can refuse us even when we made few calls. MET Norway (no key) is the fallback.
    const backup = await fetchMetNorway(locations).catch((e) => {
      console.error(`MET Norway fallback failed: ${e.message}`);
      return null;
    });
    if (backup && backup.some((w) => !w.error)) return backup;
    return locations.map(() => ({ error: err.message }));
  }
}

// ---- Fallback: MET Norway (api.met.no), shaped like an Open-Meteo entry so parse() handles it ----

const MET_BASE = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';
const MET_UA = 'margsuraksha-road-risk/1.0'; // MET Norway requires an identifying User-Agent
const IST_MS = 5.5 * 3600 * 1000;
const istIso = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 16); // local time, no offset (like Open-Meteo)

// MET symbol_code (without _day/_night) → nearest WMO weather code.
function metToWmo(symbol, fog) {
  const s = symbol.replace(/_(day|night|polartwilight)$/, '');
  if (s.includes('thunder')) return 95;
  if (s.includes('heavyrain')) return s.includes('showers') ? 82 : 65;
  if (s.includes('lightrain')) return s.includes('showers') ? 80 : 61;
  if (s.includes('rain') || s.includes('sleet')) return s.includes('showers') ? 81 : 63;
  if (s.includes('snow')) return 73;
  if (s === 'fog' || fog > 50) return 45;
  if (s === 'cloudy') return 3;
  if (s === 'partlycloudy') return 2;
  if (s === 'fair') return 1;
  return 0;
}

// Sunrise / sunset (NOAA approximation, good to a few minutes) as UTC ms.
function sunTimes(lat, lng, nowMs) {
  const rad = Math.PI / 180;
  const day = new Date(nowMs + IST_MS);
  const midnightUtc = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - IST_MS;
  const n = Math.floor((midnightUtc - Date.UTC(day.getUTCFullYear(), 0, 0)) / 86400000) + 1;
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
  const dayUtc = midnightUtc + IST_MS; // 00:00 UTC of the local date
  return {
    rise: dayUtc + (720 - 4 * (lng + ha) - eqt) * 60000,
    set: dayUtc + (720 - 4 * (lng - ha) - eqt) * 60000,
  };
}

async function metOne(loc, nowMs) {
  const url = `${MET_BASE}?lat=${loc.lat.toFixed(3)}&lon=${loc.lng.toFixed(3)}`;
  const res = await fetch(url, { headers: { 'User-Agent': MET_UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from api.met.no`);
  const ts = (await res.json()).properties.timeseries;
  const cur = ts.reduce((best, t) => (Math.abs(Date.parse(t.time) - nowMs) < Math.abs(Date.parse(best.time) - nowMs) ? t : best), ts[0]);
  const d = cur.data.instant.details;
  const next = cur.data.next_1_hours ?? cur.data.next_6_hours ?? {};
  const symbol = next.summary?.symbol_code ?? 'clearsky_day';
  const precipHour = next.details?.precipitation_amount ?? 0;
  const fog = d.fog_area_fraction ?? 0;
  const { rise, set } = sunTimes(loc.lat, loc.lng, nowMs);
  return parse({
    current: {
      time: istIso(nowMs),
      interval: 3600,
      temperature_2m: d.air_temperature,
      precipitation: precipHour,
      rain: precipHour,
      weather_code: metToWmo(symbol, fog),
      visibility: fog > 50 ? 500 : fog > 10 ? 3000 : 10000, // MET gives fog cover, not visibility
      wind_gusts_10m: Math.round((d.wind_speed_of_gust ?? d.wind_speed * 1.5) * 3.6 * 10) / 10,
      is_day: nowMs > rise && nowMs < set ? 1 : 0,
      cloud_cover: d.cloud_area_fraction,
    },
    hourly: { precipitation: [precipHour] }, // MET has no past rain: use the coming hour's
    daily: { sunrise: [istIso(rise)], sunset: [istIso(set)] },
  });
}

async function fetchMetNorway(locations) {
  const nowMs = Date.now();
  const out = [];
  for (let i = 0; i < locations.length; i += 10) { // 10 at a time: MET Norway asks for gentle traffic
    const batch = await Promise.all(
      locations.slice(i, i + 10).map((l) => metOne(l, nowMs).catch((e) => ({ error: e.message }))),
    );
    out.push(...batch);
  }
  console.log(`Weather: used MET Norway fallback (${out.filter((w) => !w.error).length}/${locations.length} points)`);
  return out;
}
