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
    return locations.map(() => ({ error: err.message }));
  }
}
