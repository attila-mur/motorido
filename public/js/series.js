// Turns raw weather data into one hourly series the verdict logic can read.
// Pure functions only: no DOM, no network.

export const HOUR = 3600;
const RAIN_RADIUS_KM = 30;
const MAX_ELEVATION_GAP_M = 250;
const FRESH_SECONDS = 90 * 60;
const HUNGARIAN_VOTES = 3; // the local model counts as much as three others
const CORRECT_SECONDS = 5 * HOUR;

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371;
}

/** Stations that can speak for a place, nearest first. */
export function nearbyStations(met, place, radius = RAIN_RADIUS_KM) {
  if (!met) return [];
  return met.stations
    .map((s) => ({ ...s, km: distanceKm(place, s) }))
    .filter((s) => s.km <= radius)
    .filter((s) => place.elevation == null || Math.abs(s.el - place.elevation) <= MAX_ELEVATION_GAP_M)
    .sort((a, b) => a.km - b.km);
}

/** Inverse-distance mean over the three nearest stations that have a value. */
function blend(stations, read) {
  const usable = stations.filter((s) => read(s) != null).slice(0, 3);
  if (!usable.length) return null;
  let sum = 0;
  let weights = 0;
  for (const s of usable) {
    const w = 1 / Math.max(s.km, 1);
    sum += read(s) * w;
    weights += w;
  }
  return sum / weights;
}

/** Swaps modelled past rain for measured rain wherever stations cover it. */
export function applyMeasuredRain(hours, met, stations) {
  if (!met || !stations.length) return 0;
  const covered = new Set();

  for (const h of hours) {
    const back = Math.round((met.lastHour - h.t) / HOUR);
    if (back < 0 || back >= met.hourCount) continue;
    const value = blend(stations, (s) => s.hourly[met.hourCount - 1 - back]);
    if (value == null) continue;
    h.rain = value;
    covered.add(h.t);
  }

  // A daily total runs from 06 UTC to 06 UTC the next day.
  met.days.forEach((dayStart, i) => {
    const total = blend(stations, (s) => s.daily[i]);
    if (total == null) return;
    const inDay = hours.filter((h) => h.t > dayStart && h.t <= dayStart + 24 * HOUR);
    const open = inDay.filter((h) => !covered.has(h.t));
    if (inDay.length < 24 || !open.length) return;
    const known = inDay.filter((h) => covered.has(h.t)).reduce((a, h) => a + h.rain, 0);
    const left = Math.max(0, total - known);
    const modelled = open.reduce((a, h) => a + h.rain, 0);
    for (const h of open) {
      h.rain = modelled > 0 ? (h.rain / modelled) * left : left / open.length;
      covered.add(h.t);
    }
  });
  return covered.size;
}

/** Water film on asphalt (mm): rain fills it, evaporation and traffic dry it. */
export function simulateRoad(hours) {
  let film = 0;
  for (const h of hours) {
    film = Math.min(1.5, film + h.rain);
    film = Math.max(0, film - (0.05 + (h.et0 ?? 0) * 1.5));
    h.film = film;
  }
}

/** Water held in the topsoil (mm): drains about a quarter a day, plus evaporation. */
export function simulateSoil(hours) {
  const start = hours[0]?.soil;
  let mud = start == null ? 4 : Math.min(15, Math.max(0, (start - 0.2) * 100));
  for (const h of hours) {
    mud = Math.min(45, mud + h.rain);
    mud = Math.max(0, mud - (h.et0 ?? 0) - mud * 0.012);
    h.mud = mud;
  }
}

const present = (list) => list.filter((v) => v != null);
/** Mean without the highest and lowest value, once there are enough to spare them. */
const mean = (list) => {
  const kept = list.length < 4 ? list : [...list].sort((a, b) => a - b).slice(1, -1);
  return kept.reduce((a, b) => a + b, 0) / kept.length;
};
/** Middle value; of two middle values the lower one, so rain needs a majority. */
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)];

/** Lines up the Hungarian model with the others and gives it more votes. */
export function joinModels(models, hungarian) {
  if (!hungarian) return models;
  const { start, ...columns } = hungarian;
  const time = models?.time ?? columns.temp.map((_, i) => start + i * HOUR);
  const local = Object.fromEntries(Object.entries(columns).map(([key, column]) => [key, time.map((t) => column[(t - start) / HOUR] ?? null)]));
  return { time, list: [...(models?.list ?? []), ...Array(HUNGARIAN_VOTES).fill(local)] };
}

/** Shifts the forecast towards what Hungarian stations measured. The shift fades out over the next hours. */
export function correctTemperature(hours, met, stations, elevation) {
  const age = (h) => (h.t - met.observed) / HOUR;
  const near = hours.find((h) => Math.abs(age(h)) <= 0.5);
  if (!near) return 0;
  // Air cools about 0.65 degrees every 100 m up.
  const measured = blend(stations, (s) => (s.temp == null ? null : s.temp + (elevation == null ? 0 : (s.el - elevation) * 0.0065)));
  if (measured == null) return 0;
  const shift = measured - near.temp;
  for (const h of hours) if (age(h) >= -0.5) h.temp += shift * Math.exp(-Math.max(0, age(h)) / 6);
  return shift;
}

/** Replaces the single forecast by what the models say together. One outlier cannot swing it. */
export function applyModels(hours, models) {
  if (!models?.list.length) return 0;
  const index = new Map(models.time.map((t, i) => [t, i]));
  for (const h of hours) {
    const i = index.get(h.t);
    if (i === undefined) continue;
    h.models = models.list.map((m) => Object.fromEntries(Object.entries(m).map(([key, column]) => [key, column[i] ?? null])));
    for (const [key, combine] of [['temp', middle], ['gust', middle], ['vis', middle], ['ground', middle], ['sun', middle], ['rain', mean]]) {
      const said = present(h.models.map((m) => m[key]));
      if (said.length >= 2) h[key] = combine(said);
    }
  }
  return models.list.length;
}

const KINDS = [[95, 96, 99], [56, 57, 66, 67], [71, 73, 75, 77, 85, 86], [45, 48]]; // thunder, freezing rain, snow, fog

/**
 * Rain and weather type are compared over the whole window, because models often agree on a shower but not on its hour.
 * A danger counts when a third of the models see it.
 */
function agree(rows, wetRows) {
  const runs = (wetRows[0].models ?? [])
    .map((_, k) => ({ rain: wetRows.map((r) => r.models?.[k]?.rain), codes: present([...rows, ...wetRows].map((r) => r.models?.[k]?.code)) }))
    .filter((run) => run.rain.every((v) => v != null));
  if (runs.length < 2) return null;
  const total = (run) => run.rain.reduce((a, b) => a + b, 0);
  const codes = KINDS.flatMap((kind) => {
    const seen = runs.map((run) => run.codes.find((c) => kind.includes(c))).filter((c) => c !== undefined);
    // The Hungarian model has no weather type, so it does not vote here.
    const voters = runs.filter((run) => run.codes.length).length;
    return seen.length && seen.length >= Math.ceil(voters / 3) ? [seen[0]] : [];
  });
  return {
    rain: middle(runs.map(total)),
    rainPeak: middle(runs.map((run) => Math.max(...run.rain))),
    wetShare: runs.filter((run) => total(run) >= 0.2).length / runs.length,
    codes,
  };
}

export function buildSeries(om, met, place, now, models = null) {
  const H = om.hourly;
  const col = (name, i) => H[name]?.[i] ?? null;
  const hours = H.time.map((t, i) => ({
    t,
    temp: col('temperature_2m', i),
    rain: col('precipitation', i) ?? 0,
    prob: col('precipitation_probability', i),
    code: col('weather_code', i),
    gust: col('wind_gusts_10m', i),
    vis: col('visibility', i),
    et0: col('et0_fao_evapotranspiration', i),
    snow: col('snow_depth', i),
    soil: col('soil_moisture_3_to_9cm', i),
    ground: col('soil_temperature_0cm', i),
    ground6: col('soil_temperature_6cm', i),
    sun: col('sunshine_duration', i),
  })).filter((h) => h.temp != null);

  const modelCount = applyModels(hours, models);
  const at = { ...place, elevation: place.elevation ?? om.elevation };
  const stations = nearbyStations(met, at);
  const measuredHours = applyMeasuredRain(hours, met, stations);
  if (met && now - met.observed < CORRECT_SECONDS) correctTemperature(hours, met, stations, at.elevation);
  simulateRoad(hours);
  simulateSoil(hours);

  const live = {};
  if (met && now - met.observed < FRESH_SECONDS && now >= met.observed - HOUR) {
    const first = (key) => stations.find((s) => s[key] != null);
    for (const key of ['gust', 'vis', 'rain10']) live[key] = first(key)?.[key] ?? null;
  }

  return {
    hours,
    days: om.daily.sunrise.map((sunrise, i) => ({ sunrise, sunset: om.daily.sunset[i] })),
    live,
    station: stations[0] ?? null,
    measuredHours,
    modelCount,
  };
}

const values = (rows, key) => rows.map((r) => r[key]).filter((v) => v != null);
const max = (list) => (list.length ? Math.max(...list) : null);
const min = (list) => (list.length ? Math.min(...list) : null);
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** Hours of sunshine, and their share of the daylight in the window. Hourly values cover the hour before. */
function sunshine(rows, day, from, until) {
  const seconds = values(rows, 'sun');
  const light = day ? Math.max(0, Math.min(until, day.sunset) - Math.max(from, day.sunrise)) : 0;
  if (seconds.length < rows.length) return { sunHours: null, sunShare: null };
  return { sunHours: sum(seconds) / HOUR, sunShare: light >= HOUR / 2 ? Math.min(1, sum(seconds) / light) : null };
}

/** Everything the verdict needs to know about a ride of `length` hours. */
export function describeWindow(series, start, { length = 3, live = null } = {}) {
  const { hours, days } = series;
  const rows = hours.slice(start, start + length);
  // Precipitation at hour T is the sum of the hour before T.
  const wetRows = hours.slice(start + 1, start + 1 + length);
  if (rows.length < length || wetRows.length < length) return null;

  const from = rows[0].t;
  const until = from + length * HOUR;
  const day = days.find((d) => from < d.sunset && from >= d.sunrise - 12 * HOUR);
  const temps = values(rows, 'temp');
  const codes = [...values(rows, 'code'), ...values(wetRows, 'code')];
  const past = (h) => sum(hours.slice(Math.max(0, start + 1 - h), start + 1).map((r) => r.rain));

  const w = {
    from,
    until,
    temp: sum(temps) / temps.length,
    tempMin: min(temps),
    rain: sum(wetRows.map((r) => r.rain)),
    rainPeak: max(wetRows.map((r) => r.rain)),
    prob: max(values(wetRows, 'prob')),
    codes,
    gust: max(values(rows, 'gust')),
    vis: min(values(rows, 'vis')),
    film: rows[0].film,
    // Saturated winter soil stays soft even when little rain fell lately.
    mud: rows[0].mud + Math.max(0, (rows[0].soil ?? 0) - 0.33) * 60,
    soil: rows[0].soil,
    snow: max(values(rows, 'snow')) ?? 0,
    ground: min(values(rows, 'ground')),
    ground6: rows[0].ground6,
    ...sunshine(wetRows, day, from, until),
    rain24: past(24),
    rain72: past(72),
    rain168: past(168),
    dark: !day || from < day.sunrise,
    daylightLeft: day && from >= day.sunrise ? (day.sunset - from) / HOUR : 0,
    sunrise: day?.sunrise ?? null,
    sunset: day?.sunset ?? null,
  };

  const joint = agree(rows, wetRows);
  if (joint) {
    w.rain = joint.rain;
    w.rainPeak = joint.rainPeak;
    w.codes = joint.codes;
    const share = joint.wetShare * 100;
    w.prob = Math.round((w.prob == null ? share : (w.prob + share) / 2) / 5) * 5;
  }

  if (w.codes.some((c) => c === 45 || c === 48)) w.vis = Math.min(w.vis ?? 800, 800);

  if (live) {
    if (live.gust != null) w.gust = Math.max(w.gust ?? 0, live.gust);
    if (live.vis != null) w.vis = live.vis;
    if (live.rain10 > 0) {
      w.rainPeak = Math.max(w.rainPeak, live.rain10 * 3);
      w.rain = Math.max(w.rain, w.rainPeak);
    }
  }
  return w;
}
