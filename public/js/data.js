// Everything that touches the network.
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const DATA = LOCAL ? 'data' : 'https://raw.githubusercontent.com/attila-mur/motorido/data';

const HOURLY = ['temperature_2m', 'precipitation', 'precipitation_probability', 'weather_code', 'wind_gusts_10m', 'visibility',
  'et0_fao_evapotranspiration', 'snow_depth', 'soil_moisture_3_to_9cm', 'soil_temperature_0cm', 'soil_temperature_6cm',
  'sunshine_duration'];

// European forecasts only, each computed independently: German, European Centre, French, British, Danish and Dutch.
// MET Norway is left out: over Hungary it repeats the European Centre.
const MODELS = ['icon_seamless', 'ecmwf_ifs', 'meteofrance_seamless', 'ukmo_seamless', 'dmi_seamless', 'knmi_seamless'];
const COMPARED = { temp: 'temperature_2m', rain: 'precipitation', gust: 'wind_gusts_10m', vis: 'visibility', code: 'weather_code', sun: 'sunshine_duration' };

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
    models: 'icon_seamless', // the default would mix in American data
    past_days: '7',
    forecast_days: '3',
    timezone: 'Europe/Budapest',
    timeformat: 'unixtime',
  });
  return json(`https://api.open-meteo.com/v1/forecast?${query}`);
}

/** Several forecasts to weigh against each other. Optional: without them the main forecast decides alone. */
export async function loadModels({ lat, lon }) {
  const query = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    hourly: Object.values(COMPARED).join(','),
    models: MODELS.join(','),
    past_days: '1',
    forecast_days: '3',
    timezone: 'Europe/Budapest',
    timeformat: 'unixtime',
  });
  try {
    const { hourly } = await json(`https://api.open-meteo.com/v1/forecast?${query}`, 8000);
    const pick = (model) => Object.fromEntries(Object.entries(COMPARED).map(([key, name]) => [key, hourly[`${name}_${model}`] ?? []]));
    return { time: hourly.time, list: MODELS.map(pick).filter((m) => m.rain.some((v) => v != null)) };
  } catch (error) {
    console.warn('No model comparison, using one forecast only:', error);
    return null;
  }
}

/** HungaroMet's own model for this spot: 2.5 km, 48 hours ahead. Optional as well. */
export async function loadHungarian({ lat, lon }) {
  const cell = [lat, lon].map((v) => Math.round(v * 10));
  try {
    const tile = await json(`${DATA}/arome/${cell.map((v) => Math.floor(v / 10)).join('_')}.json`, 6000);
    const found = tile.cells[cell.join('_')];
    const ageHours = (Date.now() / 1000 - tile.start) / 3600;
    return found && ageHours < 24 ? { start: tile.start, ...found } : null;
  } catch (error) {
    console.warn('No Hungarian model:', error);
    return null;
  }
}

/** Measurements improve the verdict but must never block it. */
export async function loadMeasurements() {
  try {
    const met = await json(`${DATA}/measurements.json`, 6000);
    const ageHours = (Date.now() / 1000 - met.generated) / 3600;
    if (ageHours > 24) return null;
    // Live alerts expire quickly, and the file is only refreshed every two hours.
    if (ageHours > 1.5) met.warnings.now = [];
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
