// Everything that touches the network.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const MEASUREMENTS = LOCAL
  ? 'data/measurements.json'
  : 'https://raw.githubusercontent.com/attila-mur/motorido/data/measurements.json';

const HOURLY = ['temperature_2m', 'precipitation', 'precipitation_probability', 'weather_code', 'wind_gusts_10m', 'visibility',
  'et0_fao_evapotranspiration', 'snow_depth', 'soil_moisture_3_to_9cm', 'soil_temperature_0cm', 'soil_temperature_6cm',
  'shortwave_radiation'];

async function json(url, timeout = 12000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

export function loadForecast({ lat, lon }) {
  const query = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    hourly: HOURLY.join(','),
    daily: 'sunrise,sunset',
    past_days: '7',
    forecast_days: '3',
    timezone: 'Europe/Budapest',
    timeformat: 'unixtime',
  });
  return json(`https://api.open-meteo.com/v1/forecast?${query}`);
}

/** Measurements improve the verdict but must never block it. */
export async function loadMeasurements() {
  try {
    const met = await json(MEASUREMENTS, 6000);
    const ageHours = (Date.now() / 1000 - met.generated) / 3600;
    if (ageHours > 24) return null;
    if (ageHours > 6) met.warnings = { now: [], today: [], tomorrow: [] };
    return met;
  } catch (error) {
    console.warn('No measurements, using the model only:', error);
    return null;
  }
}

export async function searchPlaces(name) {
  const query = new URLSearchParams({ name, count: '12', language: 'hu', countryCode: 'HU' });
  const { results = [] } = await json(`https://geocoding-api.open-meteo.com/v1/search?${query}`);
  // Towns and villages only: the list also holds airports and hills under the same names.
  return results.filter((r) => r.feature_code?.startsWith('PPL')).slice(0, 6).map((r) => ({
    name: r.name,
    county: (r.admin1 ?? '').replace(/ (vár)?megye$/, ''),
    lat: r.latitude,
    lon: r.longitude,
    elevation: r.elevation,
  }));
}
